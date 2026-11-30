/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * Parity of the pure rules with the shared conversation core over the core's own conformance corpus (P6, lot H2a): every corpus case a
 * rule covers is replayed through the rule alone (`off`) and through the rule answered by the core (`on`), and both must equal what
 * the corpus says. What a rule does not cover, and every difference by design, is listed here by name (and in the module README):
 * a new difference fails the spec, and so does a listed one that disappeared.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import type { CoreRulesMode } from '../conversation/coreRules';
import { InteractionError } from '../errors/InteractionError';
import { installRealCoreRules } from '../testing/coreRulesHarness';
import { readDeliveryCorpus, readProjectionCorpus, stringsOf, vccCorpusDir, type DeliveryCase, type ProjectionCase } from '../testing/vccCorpus';
import type { InteractionQuestion, UserNotice } from '../types/interactionTypes';
import { maskKnownSecrets } from '../utils/maskKnownSecrets';
import { planDelivery, type PlanEntry, type PlanInput } from './deliveryPlan';
import { backoffMs, chunkForTelegram } from './telegramUpdate';
import { BODY_MAX, TITLE_MAX, fillParams, safeText } from './text';
import { answerableKinds, validateNotice, validateQuestion } from './validation';

const corpusDir = vccCorpusDir();
if (!corpusDir) console.warn('[coreParity] no vx-conversation-core corpus found (set VCC_CORPUS_DIR): the corpus replays are skipped');
const withCorpus = corpusDir ? describe : describe.skip;

let mode: CoreRulesMode = 'off';
let uninstall: () => void = () => undefined;
beforeAll(async () => {
  uninstall = await installRealCoreRules(() => mode);
});
afterAll(() => uninstall());

/** `compute` under the rule's own code (`off`, the core installed but not asked) and under the core's answer (`on`). */
function bothWays<T>(compute: () => T): { legacy: T; core: T } {
  mode = 'off';
  const legacy = compute();
  mode = 'on';
  try {
    return { legacy, core: compute() };
  } finally {
    mode = 'off';
  }
}

/** What a rule answered: its value, or the code and field of its refusal. */
function settle<T>(compute: () => T): { value: T } | { refused: string } {
  try {
    return { value: compute() };
  } catch (error) {
    return { refused: error instanceof InteractionError ? `${error.code}:${String(error.details?.field ?? '')}` : String(error) };
  }
}

const delivery: DeliveryCase[] = corpusDir ? readDeliveryCorpus(corpusDir) : [];
const projection: ProjectionCase[] = corpusDir ? readProjectionCorpus(corpusDir) : [];

// ---------------------------------------------------------------------------------------------------------------------
// Delivery plan and retry ladder (corpus/delivery)
// ---------------------------------------------------------------------------------------------------------------------

type CorePlanRequest = {
  category: PlanInput['category'];
  priority?: PlanInput['priority'];
  enabledKinds: string[];
  channels: Array<{ kind: string; enabled: boolean; adminDisabled: boolean; position: number; ready: boolean; notReadyCode?: string }>;
  prefs: { criticalBypass: boolean; quietHours?: { start: string; end: string }; routing?: PlanInput['prefs']['routing'] };
  localMinute?: number;
  excludeKinds?: string[];
  quota?: unknown;
};

const DAY_START = Date.UTC(2026, 0, 1);

/** The corpus request as the module's own input: the zone is UTC and `now` is the corpus' minute of the day. */
function planInputOf(request: CorePlanRequest): PlanInput {
  return {
    category: request.category,
    priority: request.priority ?? 'normal',
    enabledKinds: request.enabledKinds,
    channels: request.channels.map((channel) => ({ ...channel, notReadyCode: channel.notReadyCode ?? null })),
    prefs: { quietHoursStart: request.prefs.quietHours?.start ?? null, quietHoursEnd: request.prefs.quietHours?.end ?? null, timezone: 'UTC', criticalBypass: request.prefs.criticalBypass, routing: request.prefs.routing ?? null },
    now: new Date(DAY_START + (request.localMinute ?? 0) * 60_000),
    excludeKinds: request.excludeKinds,
  };
}

const coreEntries = (entries: PlanEntry[]): unknown[] => entries.map((entry) => (entry.send ? { kind: entry.kind, type: 'send' } : { kind: entry.kind, type: 'skip', code: entry.code }));
const sortedKeys = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_key, item: unknown) => (item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item)));

/**
 * Corpus calls the delivery plan of the module does not take as such, with the reason: the hourly caps are counted by the service
 * (`InteractionDeliveryService.overCap`), not by `planDelivery`; the quiet window needs a minute that the module derives from `now`
 * and a zone; a malformed input is REFUSED by the core where the module's rule ignores it (a window with a bad bound has no effect).
 */
const DELIVERY_NOT_COVERED = {
  quota: ['plan-caps-after-quiet', 'plan-caps-app', 'plan-caps-ceiling-normal', 'plan-caps-critical-ceiling', 'plan-caps-critical', 'plan-caps-no-limit', 'plan-caps-skipped-stay', 'plan-caps-user-sequence', 'plan-caps-user', 'plan-caps-zero-limit'],
  noMinute: ['plan-quiet-no-minute'],
  refusedByCoreOnly: ['plan-invalid-code', 'plan-invalid-local-minute', 'plan-invalid-quiet-hours', 'plan-invalid-shape', 'plan-null-refused'],
};

withCorpus('delivery plan over corpus/delivery', () => {
  const calls = delivery.filter((c) => c.name.startsWith('plan-')).flatMap((c) => c.calls.map((call, index) => ({ name: c.calls.length > 1 ? `${c.name}#${index}` : c.name, base: c.name, call })));
  const skipped = new Set(Object.values(DELIVERY_NOT_COVERED).flat());
  const covered = calls.filter(({ base }) => !skipped.has(base));

  it('replays the cases the rule covers: the rule alone and the core answer both equal the corpus', () => {
    expect(covered.length).toBeGreaterThanOrEqual(30);
    const failures: string[] = [];
    for (const { name, call } of covered) {
      const input = planInputOf(call.request as unknown as CorePlanRequest);
      const { legacy, core } = bothWays(() => coreEntries(planDelivery(input)));
      if (JSON.stringify(sortedKeys(legacy)) !== JSON.stringify(sortedKeys(call.expected.entries))) failures.push(`${name}: rule alone differs from the corpus`);
      if (JSON.stringify(sortedKeys(core)) !== JSON.stringify(sortedKeys(call.expected.entries))) failures.push(`${name}: core answer differs from the corpus`);
    }
    expect(failures).toEqual([]);
  });

  it('lists the cases it does not cover, and they exist in the corpus (a renamed case fails here)', () => {
    const names = new Set(delivery.map((c) => c.name));
    for (const name of skipped) expect(names.has(name)).toBe(true);
  });

  it('a request the core refuses (malformed window or code) keeps the rule\'s own answer in `on`', () => {
    for (const name of DELIVERY_NOT_COVERED.refusedByCoreOnly.filter((n) => n !== 'plan-invalid-shape' && n !== 'plan-null-refused')) {
      const { call } = calls.find((c) => c.base === name)!;
      const input = planInputOf(call.request as unknown as CorePlanRequest);
      const { legacy, core } = bothWays(() => planDelivery(input));
      expect(core).toEqual(legacy);
    }
  });
});

withCorpus('retry ladder over corpus/delivery', () => {
  const retries = delivery.filter((c) => c.name.startsWith('retry-')).flatMap((c) => c.calls);
  /** `planRetry` calls whose answer is a wait the module's `backoffMs` also gives: transient, no `retryAfterMs`, a decision to retry. */
  const ladder = retries.filter(({ request, expected }) => request.failure === 'transient' && request.retryAfterMs === undefined && request.maxAttempts === undefined && (expected.decision as { type: string } | undefined)?.type === 'retry');

  it('backoffMs equals the corpus wait on every ladder step, alone and answered by the core', () => {
    expect(ladder.length).toBeGreaterThanOrEqual(4);
    for (const { request, expected } of ladder) {
      const attempts = request.attempts as number;
      const { legacy, core } = bothWays(() => backoffMs(attempts));
      expect(legacy).toBe((expected.decision as { afterMs: number }).afterMs);
      expect(core).toBe(legacy);
    }
  });

  it('beyond the ladder, the module keeps its own cap (15 minutes) and has no give-up: the core\'s `giveUp` is the ticket service\'s `DISPATCH_MAX_ATTEMPTS`, not a poll rule', () => {
    for (const failures of [5, 6, 12, 20, 21, 1_000]) {
      const { legacy, core } = bothWays(() => backoffMs(failures));
      expect(core).toBe(legacy);
      expect(legacy).toBeLessThanOrEqual(15 * 60_000);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Masking, text, validation, cutting (corpus/projection)
// ---------------------------------------------------------------------------------------------------------------------

withCorpus('masking over corpus/projection', () => {
  it('maskKnownSecrets and the core masker give the same text on every string of every case input', () => {
    const texts = [...new Set(projection.flatMap((c) => stringsOf(c.input)))];
    expect(texts.length).toBeGreaterThan(100);
    const different: string[] = [];
    for (const text of texts) {
      const { legacy, core } = bothWays(() => safeText(text, 1_000_000));
      if (legacy !== core) different.push(text.slice(0, 40));
      expect(maskKnownSecrets(text)).toBeDefined();
    }
    expect(different).toEqual([]);
  });

  it('text-secrets: the masked text of the corpus (plain surface) is what safeText gives', () => {
    const secrets = projection.find((c) => c.name === 'text-secrets')!;
    const [part] = (secrets.input.message as { parts: Array<{ text: string }> }).parts;
    expect(secrets.expected.webhook.chunks).toEqual([safeText(part.text, 1_000_000)]);
    expect(bothWays(() => safeText(part.text, 1_000_000)).core).toBe(secrets.expected.webhook.chunks[0]);
  });
});

type CoreText = { raw: string } | { key: string; params?: Record<string, string | number> };
type CoreNotice = { noticeType: string; source: string; category: UserNotice['category']; priority?: UserNotice['priority']; title: CoreText; body?: CoreText; url?: string; dedupKey?: string; data?: UserNotice['data'] };
type CoreQuestion = { kind: string; source: string; correlationId: string; category: InteractionQuestion['category']; summary: { title: CoreText; body?: CoreText; fields: Array<{ label: CoreText; value: string }>; url?: string }; actions: InteractionQuestion['actions']; expiresAt: number; answerableFrom?: string[]; freshProof?: boolean };

const noticeOf = (n: CoreNotice): UserNotice => ({ type: n.noticeType, source: n.source, category: n.category, priority: n.priority, title: n.title, body: n.body, url: n.url, dedupKey: n.dedupKey, data: n.data });
const questionOf = (q: CoreQuestion): InteractionQuestion => ({ kind: q.kind, source: q.source, correlationId: q.correlationId, category: q.category, summary: { ...q.summary, fields: q.summary.fields.length > 0 ? q.summary.fields : undefined }, actions: q.actions, expiresAt: new Date(q.expiresAt), answerableFrom: q.answerableFrom, freshProof: q.freshProof });

withCorpus('validation over the notices and questions of corpus/projection', () => {
  const notices = projection.filter((c) => c.input.type === 'notice');
  const questions = projection.filter((c) => c.input.type === 'question');

  it('validateNotice: the rule alone and the core answer are the same CleanNotice for every notice of the corpus', () => {
    expect(notices.length).toBeGreaterThanOrEqual(4);
    for (const { name, input } of notices) {
      const notice = noticeOf(input.notice as CoreNotice);
      const { legacy, core } = bothWays(() => validateNotice(notice));
      expect({ name, result: core }).toEqual({ name, result: legacy });
    }
  });

  it('validateQuestion: the rule alone and the core answer are the same CleanQuestion for every question of the corpus', () => {
    expect(questions.length).toBeGreaterThanOrEqual(15);
    const refused: string[] = [];
    for (const { name, input } of questions) {
      const question = questionOf(input.question as CoreQuestion);
      const now = new Date(question.expiresAt.getTime() - 60_000);
      const { legacy, core } = bothWays(() => settle(() => validateQuestion(question, { now, maxTtlSeconds: 7 * 86_400 })));
      expect({ name, result: core }).toEqual({ name, result: legacy });
      if ('refused' in legacy) refused.push(name);
    }
    // Refused by both, with the same code and field: two actions whose labels twin after the cut (the id of the second is the one in fault).
    expect(refused).toEqual(['question-twin-labels']);
  });

  it('answerableKinds: the kinds a question names that the channel list can carry, with and without a fresh proof', () => {
    const channels = [
      { kind: 'inapp', reply: true, proof: 'in_app' as const },
      { kind: 'telegram', reply: true, proof: 'link' as const },
      { kind: 'browser', reply: false, proof: 'link' as const },
      { kind: 'hubchat', reply: true, proof: 'in_app' as const },
    ];
    for (const { name, input } of questions) {
      const question = input.question as CoreQuestion;
      const { legacy, core } = bothWays(() => answerableKinds(question.answerableFrom ?? null, channels, question.freshProof === true));
      expect({ name, kinds: core }).toEqual({ name, kinds: legacy });
    }
  });
});

/** The text of a corpus title or body as the module renders it (`renderText`: translation, parameters, clean, mask, cut). */
function renderedByModule(text: CoreText, translations: Record<string, string> | undefined, max: number): string {
  const template = 'raw' in text ? text.raw : (translations?.[text.key] ?? text.key);
  return safeText('raw' in text ? template : fillParams(template, text.params), max);
}

/** Cases where the core's text differs from the module's `renderText` on the title and the body, by design: the reason is the value. */
const TEXT_DIFFERENCES: Record<string, string> = {
  'notice-multiline': 'the projection collapses a run of blank lines to one (the module keeps them)',
};

withCorpus('title and body text over the notices and questions of corpus/projection', () => {
  it('the plain surface starts with the title, a blank line and the body the module renders; the differences are the listed ones', () => {
    const different: Record<string, string> = {};
    const cases = projection.filter((c) => c.input.type === 'notice' || c.input.type === 'question');
    for (const { name, input, translations, expected } of cases) {
      const summary = input.type === 'notice' ? (input.notice as CoreNotice) : (input.question as CoreQuestion).summary;
      const title = renderedByModule(summary.title, translations, TITLE_MAX);
      const body = summary.body ? renderedByModule(summary.body, translations, BODY_MAX) : null;
      const start = body === null ? title : `${title}\n\n${body}`;
      if (!expected.webhook.chunks[0].startsWith(start)) different[name] = 'differs';
    }
    expect(Object.keys(different).sort()).toEqual(Object.keys(TEXT_DIFFERENCES).sort());
  });
});

withCorpus('cutting over the text cases of corpus/projection', () => {
  const textCases = projection.filter((c) => c.input.type === 'message' && (c.input.message as { parts: Array<{ type: string }> }).parts.every((part) => part.type === 'text'));
  const surfaces: Array<{ profile: string; max: number; chunks: number }> = [
    { profile: 'signal', max: 2000, chunks: 3 },
    { profile: 'whatsapp', max: 4096, chunks: 3 },
  ];

  it('the rule alone and the core answer both equal what the corpus plans for a plain surface with a limit', () => {
    expect(textCases.length).toBeGreaterThanOrEqual(14);
    for (const { name, expected } of textCases) {
      for (const { profile, max, chunks } of surfaces) {
        const plain = expected.webhook.chunks.join('');
        const { legacy, core } = bothWays(() => chunkForTelegram(plain, max, chunks));
        expect({ name, profile, chunks: legacy }).toEqual({ name, profile, chunks: expected[profile].chunks });
        expect({ name, profile, chunks: core }).toEqual({ name, profile, chunks: expected[profile].chunks });
      }
    }
  });

  it('by design the layout differs where the corpus has no case: blank lines collapsed, a long line cut at a space, the words kept', () => {
    const words = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ');
    const long = bothWays(() => chunkForTelegram(words, 100, 3));
    expect(long.legacy).not.toEqual(long.core);
    expect(long.core.every((chunk) => chunk.length <= 100 && !chunk.startsWith(' '))).toBe(true);
    expect(long.core.slice(0, 2).every((chunk) => /\d$/.test(chunk))).toBe(true);
    const blank = bothWays(() => chunkForTelegram('a\n\n\n\nb', 100, 3));
    expect(blank).toEqual({ legacy: ['a\n\n\n\nb'], core: ['a\n\nb'] });
  });
});

/**
 * Where the delivery plan differs by design: a channel kind is ordered bytewise by the core (`_` after the digits), the module's
 * `localeCompare` puts `_` before them. Real kinds are `^[a-z][a-z0-9_]{1,15}$`, so only a `_` against a digit at the same place differs.
 */
describe('delivery plan order of the non-built-in kinds (by design)', () => {
  it('differs only for an underscore against a digit', () => {
    const channel = (kind: string) => ({ kind, enabled: true, adminDisabled: false, position: 0, ready: true, notReadyCode: null });
    const order = (kinds: string[]) => bothWays(() => planDelivery({ category: 'info', priority: 'normal', enabledKinds: kinds, channels: kinds.map(channel), prefs: { quietHoursStart: null, quietHoursEnd: null, timezone: 'UTC', criticalBypass: true, routing: null }, now: new Date() }).map((entry) => entry.kind));
    expect(order(['agenthub_msg', 'zz', 'ab', 'alpha'])).toEqual({ legacy: ['ab', 'agenthub_msg', 'alpha', 'zz'], core: ['ab', 'agenthub_msg', 'alpha', 'zz'] });
    const underscore = order(['a_b', 'a1']);
    expect(underscore.legacy).toEqual(['a_b', 'a1']);
    expect(underscore.core).toEqual(['a1', 'a_b']);
  });
});

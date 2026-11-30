/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The core side of each pure rule that has a counterpart in the vendored core's `util` (P6, lot H2a): the VP value goes in
// as the core's request, the core's answer comes back as the VP value. Used by the wrappers in `pure/*` (`applyCoreRule`).
// Only types are imported from the rest of the module: this file never loads the core.

import { InteractionError } from '../errors/InteractionError';
import type { PlanChannel, PlanEntry, PlanInput } from '../pure/deliveryPlan';
import type { AnswerChannel, CleanNotice, CleanQuestion } from '../pure/validation';
import type { InteractionProof, InteractionQuestion, InteractionText, UserNotice } from '../types/interactionTypes';
import type { CoreDifference, CoreUtil } from './coreRules';

type Request<F extends string> = Extract<Parameters<CoreUtil>[0], { fn: F }>;
type Response<F extends string> = Extract<ReturnType<CoreUtil>, { fn: F }>;

/** The core's own types (`Text`, `Notice`, `Question`…), through the façade's request and response unions. */
type CoreText = Request<'validateNotice'>['notice']['title'];
type CoreNotice = Request<'validateNotice'>['notice'];
type CoreQuestion = Request<'validateQuestion'>['question'];

/** The window the delivery plan applies: both bounds `HH:MM` and the recipient's minute of the day, resolved by the host. */
export interface QuietWindow {
  start: string;
  end: string;
  minute: number;
}

const without = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined && item !== null)) as T;

// ---------------------------------------------------------------------------------------------------------------------
// Delivery plan (`util planDelivery`)
// ---------------------------------------------------------------------------------------------------------------------

function coreChannel(channel: PlanChannel): Request<'planDelivery'>['channels'][number] {
  return without({
    kind: channel.kind,
    enabled: channel.enabled,
    adminDisabled: channel.adminDisabled,
    position: channel.position,
    ready: channel.ready,
    notReadyCode: channel.notReadyCode ?? undefined,
  });
}

function coreRouting(routing: PlanInput['prefs']['routing']): Request<'planDelivery'>['prefs']['routing'] | undefined {
  if (!routing) return undefined;
  const kept = Object.entries(routing).filter(([, kinds]) => Array.isArray(kinds));
  return kept.length === 0 ? undefined : (Object.fromEntries(kept.map(([category, kinds]) => [category, [...(kinds as string[])]])) as Request<'planDelivery'>['prefs']['routing']);
}

/** The delivery plan from the core. The quiet window is resolved by the host (the core has no time-zone table): `quiet` or none. */
export function planDeliveryViaCore(util: CoreUtil, input: PlanInput, quiet: QuietWindow | null): PlanEntry[] {
  const request: Request<'planDelivery'> = without({
    fn: 'planDelivery' as const,
    category: input.category,
    priority: input.priority,
    enabledKinds: [...input.enabledKinds],
    channels: input.channels.map(coreChannel),
    prefs: without({ criticalBypass: input.prefs.criticalBypass, quietHours: quiet ? { start: quiet.start, end: quiet.end } : undefined, routing: coreRouting(input.prefs.routing) }),
    localMinute: quiet?.minute,
    excludeKinds: input.excludeKinds ? [...input.excludeKinds] : undefined,
  });
  const { entries } = util(request) as Response<'planDelivery'>;
  return entries.map((entry) => (entry.type === 'send' ? { kind: entry.kind, send: true, code: null } : { kind: entry.kind, send: false, code: entry.code }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Answerable kinds (`util answerableKinds`)
// ---------------------------------------------------------------------------------------------------------------------

const PROOF_OF: Record<InteractionProof, 'inApp' | 'link' | 'code'> = { in_app: 'inApp', link: 'link', code: 'code' };

export function answerableKindsViaCore(util: CoreUtil, requested: string[] | null, channels: readonly AnswerChannel[], freshProof: boolean): string[] {
  const request: Request<'answerableKinds'> = without({
    fn: 'answerableKinds' as const,
    requested: requested ? [...requested] : undefined,
    channels: channels.map((channel) => ({ kind: channel.kind, reply: channel.reply, proof: PROOF_OF[channel.proof] ?? 'none' })),
    freshProof,
  });
  const { kinds } = util(request) as Response<'answerableKinds'>;
  // The core answers an EMPTY list when no requested kind can answer (it never puts `inapp` where it was not asked for: the host
  // refuses or asks again, projection.md §12). The module's own policy (invariant 1: the in-app channel always replies) is kept.
  return kinds.length > 0 ? kinds : ['inapp'];
}

// ---------------------------------------------------------------------------------------------------------------------
// Retry back-off (`util planRetry`)
// ---------------------------------------------------------------------------------------------------------------------

/** Past this many attempts `planRetry` would give up: far beyond the 20 at which the back-off stops growing. */
const NEVER_GIVE_UP_ATTEMPTS = 1_000;

/** The wait after `failures` failed polls in a row, from the core's retry ladder (5 s × 2^(n-1), 15 minutes at most). */
export function backoffViaCore(util: CoreUtil, failures: number): number {
  const attempts = Math.max(1, Math.min(failures, 20));
  const { decision } = util({ fn: 'planRetry', attempts, failure: 'transient', maxAttempts: NEVER_GIVE_UP_ATTEMPTS }) as Response<'planRetry'>;
  if (decision.type !== 'retry') throw new Error('the core gave up a transient poll failure');
  return decision.afterMs;
}

// ---------------------------------------------------------------------------------------------------------------------
// Masking (`util maskSecrets`)
// ---------------------------------------------------------------------------------------------------------------------

export function maskViaCore(util: CoreUtil, text: string): string {
  return (util({ fn: 'maskSecrets', text }) as Response<'maskSecrets'>).text;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cutting a text into messages (`util project` on a plain, limited surface)
// ---------------------------------------------------------------------------------------------------------------------

/** The smallest `maxLen` the core accepts for a profile. */
export const CORE_MIN_CHUNK_LEN = 32;

function chunkRequest(text: string, max: number, maxChunks: number): Request<'project'> {
  return {
    fn: 'project',
    input: {
      type: 'message',
      message: { id: 'chunk', conversationId: 'chunk', author: 'chunk', at: 0, parts: [{ type: 'text', format: 'plain', text }], priority: 'normal', provenance: { channel: 'inapp', trust: 'owner' }, refs: [] },
    },
    profile: {
      type: 'inline',
      profile: {
        id: 'chunk',
        buttons: { type: 'none' },
        edit: false,
        delete: false,
        streaming: { type: 'none' },
        markup: 'plain',
        maxLen: max,
        maxChunks,
        attachments: { type: 'none' },
        voice: 'none',
        threads: false,
        reactions: false,
        typing: false,
        readReceipts: false,
        richCards: false,
        proof: 'none',
      },
    },
    lang: 'en',
  };
}

/** `chunkForTelegram` from the core's projection: plain text cut at `max` UTF-16 units into at most `maxChunks` messages. */
export function chunkViaCore(util: CoreUtil, text: string, max: number, maxChunks: number): string[] {
  return (util(chunkRequest(text, max, maxChunks)) as Response<'project'>).plan.chunks;
}

const squash = (chunks: string[]): string => chunks.join('').replace(/\s+/g, '');
const cutShort = (chunks: string[]): boolean => chunks.length > 0 && chunks[chunks.length - 1].endsWith('…');

/**
 * Two cuts of the same text. Equal = no difference. A difference in LAYOUT only is expected by design and traced `info`: the core
 * collapses a run of blank lines, cuts a long line at a space of its second half (the legacy cutter mid-word), and when the text
 * is cut short both end with `…` at their own place. Anything else (a character kept or dropped, a secret masked by one only)
 * is a `result_differs`.
 */
export function chunkDifference(legacy: string[], core: string[]): CoreDifference | null {
  const index = legacy.length === core.length ? legacy.findIndex((chunk, i) => chunk !== core[i]) : Math.min(legacy.length, core.length);
  if (index === -1) return null;
  const [a, b] = [squash(legacy).replace(/…$/, ''), squash(core).replace(/…$/, '')];
  const layoutOnly = a === b || (cutShort(legacy) && cutShort(core) && (a.startsWith(b) || b.startsWith(a)));
  return { diff: layoutOnly ? 'chunk_layout' : 'result_differs', at: `chunks.${index}` };
}

// ---------------------------------------------------------------------------------------------------------------------
// Validation of a notice and of a question (`util validateNotice`, `util validateQuestion`)
// ---------------------------------------------------------------------------------------------------------------------

/** The VP `field` a core refusal path points at (`/notice/noticeType` → `type`, `/question/summary/fields/0/value` → `summary.fields`). */
export function fieldOfPath(path: string | undefined, kind: 'notice' | 'question'): string {
  const [, first, second] = (path ?? '').split('/').filter(Boolean);
  if (first === undefined) return kind;
  if (kind === 'notice') return first === 'noticeType' ? 'type' : first;
  if (first !== 'summary') return first;
  return second === undefined ? 'summary' : `summary.${second}`;
}

/** A core refusal (`INVALID_REQUEST` at a JSON pointer) as the module's own refusal, with the VP field name. */
function refusal(code: 'INVALID_NOTICE' | 'INVALID_QUESTION', kind: 'notice' | 'question', thrown: unknown): never {
  const path = thrown && typeof thrown === 'object' && 'path' in thrown ? String((thrown as { path: unknown }).path ?? '') : undefined;
  if (thrown && typeof thrown === 'object' && (thrown as { code?: unknown }).code === 'INVALID_REQUEST') throw new InteractionError(code, { field: fieldOfPath(path, kind) });
  throw thrown;
}

const coreText = (text: InteractionText | null | undefined): CoreText | undefined => (text === undefined || text === null ? undefined : (text as CoreText));

function coreNotice(notice: UserNotice): CoreNotice {
  return without({
    noticeType: notice.type,
    source: notice.source,
    category: notice.category,
    priority: notice.priority,
    title: coreText(notice.title),
    body: coreText(notice.body),
    url: notice.url,
    dedupKey: notice.dedupKey,
    data: notice.data,
  }) as CoreNotice;
}

/** `validateNotice` from the core: the same `CleanNotice` (absent optional fields as `null`, `priority` defaulted to `normal`). */
export function validateNoticeViaCore(util: CoreUtil, notice: UserNotice): CleanNotice {
  if (typeof notice !== 'object' || notice === null || Array.isArray(notice)) throw new InteractionError('INVALID_NOTICE', { field: 'notice' });
  let clean: CoreNotice;
  try {
    clean = (util({ fn: 'validateNotice', notice: coreNotice(notice) }) as Response<'validateNotice'>).notice;
  } catch (thrown) {
    return refusal('INVALID_NOTICE', 'notice', thrown);
  }
  return {
    type: clean.noticeType,
    source: clean.source,
    category: clean.category,
    priority: clean.priority ?? 'normal',
    title: clean.title as InteractionText,
    body: (clean.body as InteractionText | undefined) ?? null,
    url: clean.url ?? null,
    dedupKey: clean.dedupKey ?? null,
    data: (clean.data as CleanNotice['data'] | undefined) ?? null,
  };
}

function coreQuestion(question: InteractionQuestion): CoreQuestion {
  const { summary } = question;
  return without({
    kind: question.kind,
    source: question.source,
    correlationId: question.correlationId,
    category: question.category,
    summary: summary && typeof summary === 'object' ? without({ title: coreText(summary.title), body: coreText(summary.body), fields: summary.fields ?? [], url: summary.url }) : summary,
    actions: question.actions,
    expiresAt: question.expiresAt instanceof Date ? question.expiresAt.getTime() : Number.NaN,
    answerableFrom: question.answerableFrom,
    freshProof: question.freshProof,
  }) as CoreQuestion;
}

function cleanQuestion(clean: CoreQuestion, input: InteractionQuestion): CleanQuestion {
  const { title, body, fields, url } = clean.summary;
  return {
    kind: clean.kind,
    source: clean.source,
    correlationId: clean.correlationId,
    category: clean.category as CleanQuestion['category'],
    summary: {
      title: title as InteractionText,
      ...(body ? { body: body as InteractionText } : {}),
      ...(input.summary.fields !== undefined && input.summary.fields !== null ? { fields: fields.map((field) => ({ label: field.label as InteractionText, value: field.value })) } : {}),
      ...(url ? { url } : {}),
    },
    actions: clean.actions.map((action) => ({ id: action.id, label: action.label as InteractionText, style: action.style as CleanQuestion['actions'][number]['style'] })),
    expiresAt: new Date(clean.expiresAt),
    answerableFrom: clean.answerableFrom ?? null,
    freshProof: clean.freshProof === true,
  };
}

/** `validateQuestion` from the core: the same `CleanQuestion` (`expiresAt` a `Date`, `answerableFrom` `null` when absent). */
export function validateQuestionViaCore(util: CoreUtil, question: InteractionQuestion, options: { now: Date; maxTtlSeconds: number }): CleanQuestion {
  if (typeof question !== 'object' || question === null || Array.isArray(question)) throw new InteractionError('INVALID_QUESTION', { field: 'question' });
  let clean: CoreQuestion;
  try {
    clean = (util({ fn: 'validateQuestion', question: coreQuestion(question), now: options.now.getTime(), maxTtlMs: options.maxTtlSeconds * 1000 }) as Response<'validateQuestion'>).question;
  } catch (thrown) {
    return refusal('INVALID_QUESTION', 'question', thrown);
  }
  return cleanQuestion(clean, question);
}

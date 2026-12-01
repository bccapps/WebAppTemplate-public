/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The generic hook behind « tell the person her link was refused »: once per link per 24 hours in memory, ids and a code only, a failing host never breaks the caller.
import { describe, expect, it } from '@jest/globals';
import type { ConversationLog } from '../ports';
import { ConversationLinkRefusals, REFUSAL_LINKS_MAX, REFUSAL_NOTICE_WINDOW_MS, REFUSAL_RETRY_MS } from './ConversationLinkRefusals';
import { ConversationLinkListeners, type LinkRefusedEvent } from './linkListeners';

const event = (over: Partial<LinkRefusedEvent> = {}): LinkRefusedEvent => ({ userId: 7, channel: 'matrix', linkId: 'link-1', code: 'PEER_MISMATCH', ...over });

function rig(hook?: (event: LinkRefusedEvent) => void | Promise<void>) {
  const listeners = new ConversationLinkListeners();
  const seen: LinkRefusedEvent[] = [];
  listeners.register({ onLinkRefused: async (e) => (seen.push(e), hook?.(e)) });
  const traces: string[] = [];
  const log: ConversationLog = { trace: (check, outcome, fields) => void traces.push(`${check} ${outcome} ${JSON.stringify(fields)}`) };
  const refusals = new ConversationLinkRefusals(listeners, log);
  const clock = { now: 1_000_000 };
  refusals.clock = () => clock.now;
  return { refusals, seen, traces, clock, listeners };
}

describe('ConversationLinkRefusals', () => {
  it('asks the host ONCE per link per 24 hours: a flood of refused sends is one request, the next day another; another link is its own', async () => {
    const { refusals, seen, clock } = rig();
    expect(await refusals.report(event())).toBe('requested');
    for (let at = 0; at < 500; at += 1) expect(await refusals.report(event())).toBe('deduped');
    expect(await refusals.report(event({ linkId: 'link-2' }))).toBe('requested');
    expect(seen.map((e) => e.linkId)).toEqual(['link-1', 'link-2']);
    clock.now += REFUSAL_NOTICE_WINDOW_MS - 1;
    expect(await refusals.report(event())).toBe('deduped');
    clock.now += 1;
    expect(await refusals.report(event())).toBe('requested');
    expect(seen).toHaveLength(3);
  });

  it('hands the host opaque ids and the code only, and traces the code only (never an id)', async () => {
    const { refusals, seen, traces } = rig();
    await refusals.report(event({ channel: 'signal', code: 'PEER_UNVERIFIED' }));
    expect(seen).toEqual([{ userId: 7, channel: 'signal', linkId: 'link-1', code: 'PEER_UNVERIFIED' }]);
    expect(traces).toEqual(['conversation.channel.signal.peer info {"code":"NOTICE_REQUESTED","refusal":"PEER_UNVERIFIED"}']);
    expect(traces.join('')).not.toContain('link-1');
  });

  it('a host hook that throws (or rejects) is swallowed and traced as a violation by its code; the link is asked again after the retry delay only, never at once', async () => {
    let fail = true;
    const { refusals, seen, traces, clock } = rig(() => {
      if (fail) throw new Error('boom: @alice:matrix.test');
    });
    expect(await refusals.report(event())).toBe('failed');
    expect(traces).toEqual(['conversation.channel.matrix.peer violation {"code":"NOTICE_FAILED","refusal":"PEER_MISMATCH"}']);
    expect(traces.join('')).not.toContain('boom');
    expect(await refusals.report(event())).toBe('deduped');
    clock.now += REFUSAL_RETRY_MS;
    fail = false;
    expect(await refusals.report(event())).toBe('requested');
    expect(seen).toHaveLength(2);
    expect(await refusals.report(event())).toBe('deduped');
  });

  it('another listener still hears it when the first one throws; nothing is asked when no host handles it or the code is not a refusal of the link', async () => {
    const { refusals, listeners, traces } = rig();
    const later: LinkRefusedEvent[] = [];
    listeners.register({ onLinkRefused: (e) => void later.push(e) });
    listeners.register({ onLinkRefused: () => { throw new Error('first'); } });
    expect(await refusals.report(event())).toBe('failed');
    expect(later).toHaveLength(1);
    expect(traces).toHaveLength(1);
    expect(await refusals.report(event({ linkId: 'x', code: 'NO_LINK' as never }))).toBe('ignored');
    const bare = new ConversationLinkRefusals(new ConversationLinkListeners(), { trace: () => undefined });
    expect(await bare.report(event())).toBe('ignored');
    const attempts = new ConversationLinkListeners();
    attempts.register({ onUnlinked: () => undefined });
    expect(attempts.handles('onLinkRefused')).toBe(false);
    expect(attempts.handles('onUnlinked')).toBe(true);
  });

  it('remembers a bounded number of links (the oldest are forgotten first): a flood of distinct links cannot grow the memory', async () => {
    const { refusals, seen } = rig();
    for (let at = 0; at < REFUSAL_LINKS_MAX + 5; at += 1) await refusals.report(event({ linkId: `l${at}` }));
    expect(((refusals as unknown as { quietUntil: Map<string, number> }).quietUntil).size).toBe(REFUSAL_LINKS_MAX);
    expect(await refusals.report(event({ linkId: `l${REFUSAL_LINKS_MAX + 4}` }))).toBe('deduped');
    expect(await refusals.report(event({ linkId: 'l0' }))).toBe('requested');
    expect(seen.length).toBe(REFUSAL_LINKS_MAX + 6);
  });
});

/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// WhatsApp's 24-hour window as the host keeps it (lot C9.5): a person is keyed by her KEYED reference (never the phone number), the time only moves forward, the
// connector's `window` option reads it synchronously and refuses a free message to a person whose window it knows closed BEFORE any call; the handshake budget.
import { beforeAll, describe, expect, it } from '@jest/globals';
import { maskKnownSecrets } from '../core/connectors/core/cjs';
import { OUTSIDE_WINDOW, WINDOW_MS, WhatsAppConnector } from '../core/connectors/whatsapp/cjs';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { WA_NUMBER_ID, WA_OTHER, WA_PERSON, WA_SECRETS, waLeaksNumber } from '../testing/whatsappWebhooks.testkit';
import { HandshakeBudget } from './handshakeBudget';
import { WhatsAppWindows, WINDOWS_REMEMBERED_MAX, windowOpen } from './whatsappWindows';

const T0 = 1_800_000_000_000;

describe('WhatsAppWindows', () => {
  beforeAll(() => useTestKeyEnv());

  it('remembers the last message of each person per business number, moving only forward, and holds no phone number', () => {
    const windows = new WhatsAppWindows(new ConversationKeyService());
    expect(windows.lastInboundAt(WA_NUMBER_ID, WA_PERSON)).toBeUndefined();
    windows.note(WA_NUMBER_ID, WA_PERSON, T0);
    windows.note(WA_NUMBER_ID, WA_PERSON, T0 - 5_000);
    windows.note(WA_NUMBER_ID, WA_PERSON, Number.NaN);
    expect(windows.lastInboundAt(WA_NUMBER_ID, WA_PERSON)).toBe(T0);
    windows.note(WA_NUMBER_ID, WA_PERSON, T0 + 1_000);
    expect(windows.lastInboundAt(WA_NUMBER_ID, WA_PERSON)).toBe(T0 + 1_000);
    expect(windows.lastInboundAt(WA_NUMBER_ID, WA_OTHER)).toBeUndefined();
    expect(windows.lastInboundAt('100000000000002', WA_PERSON)).toBeUndefined();
    // The keys of the map are keyed references: no digit of the number anywhere in what the object holds.
    const held = JSON.stringify([...(windows as unknown as { lastAt: Map<string, number> }).lastAt.keys()]);
    expect(waLeaksNumber(held)).toBe(false);
  });

  it('is bounded: the oldest people are dropped past the cap', () => {
    const windows = new WhatsAppWindows(new ConversationKeyService());
    for (let i = 0; i < WINDOWS_REMEMBERED_MAX + 5; i += 1) windows.note(WA_NUMBER_ID, `1555${String(i).padStart(10, '0')}`, T0);
    expect((windows as unknown as { lastAt: Map<string, number> }).lastAt.size).toBe(WINDOWS_REMEMBERED_MAX);
    expect(windows.lastInboundAt(WA_NUMBER_ID, `1555${String(0).padStart(10, '0')}`)).toBeUndefined();
    expect(windows.lastInboundAt(WA_NUMBER_ID, `1555${String(WINDOWS_REMEMBERED_MAX + 4).padStart(10, '0')}`)).toBe(T0);
  });

  it('windowOpen: strictly under 24 hours; unknown, null and non-finite are closed', () => {
    expect(windowOpen(T0 - WINDOW_MS + 1, T0)).toBe(true);
    expect(windowOpen(T0 - WINDOW_MS, T0)).toBe(false);
    expect(windowOpen(T0 - WINDOW_MS - 1, T0)).toBe(false);
    for (const unknown of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) expect(windowOpen(unknown, T0)).toBe(false);
  });

  it('the connector reads it through `portFor`: a closed window is refused BEFORE any call (OUTSIDE_WINDOW, permanent), an open or unknown one sends', async () => {
    const windows = new WhatsAppWindows(new ConversationKeyService());
    const calls: string[] = [];
    const http = { request: async (request: { url: string }) => (calls.push(request.url), { status: 200, body: JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.HBgLMTU1NTAwMDAwMDEVAgASGBRGQUtFbXNnMDE' }] }), headers: {} }) };
    const clock = { now: T0 };
    const connector = new WhatsAppConnector({ ...WA_SECRETS, phoneNumberId: WA_NUMBER_ID, apiVersion: 'v99.0', http, window: windows.portFor(WA_NUMBER_ID), redactor: maskKnownSecrets, clock: () => clock.now });
    const send = (key: string) => connector.execute({ target: { address: WA_PERSON }, key, plan: { markup: 'plain', chunks: ['Hello'], buttons: [], fallbackReplies: [], attachments: [] }, buttons: [] });
    windows.note(WA_NUMBER_ID, WA_PERSON, T0 - WINDOW_MS - 1);
    const closed = await send('k1');
    expect(closed.result).toMatchObject({ status: 'failed', failure: 'permanent', code: OUTSIDE_WINDOW });
    expect(calls).toEqual([]);
    windows.note(WA_NUMBER_ID, WA_PERSON, T0 - 60_000);
    expect((await send('k2')).result).toMatchObject({ status: 'sent' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe(`https://graph.facebook.com/v99.0/${WA_NUMBER_ID}/messages`);
    // A person the host never heard of: the window is unknown, the connector sends (Meta decides).
    const stranger = await connector.execute({ target: { address: WA_OTHER }, key: 'k3', plan: { markup: 'plain', chunks: ['Hello'], buttons: [], fallbackReplies: [], attachments: [] }, buttons: [] });
    expect(stranger.result).toMatchObject({ status: 'sent' });
  });
});

describe('HandshakeBudget', () => {
  it('lets `perMinute` calls through per key and minute, then refuses; a new minute (or a clock gone backwards) starts again; keys are independent', () => {
    const budget = new HandshakeBudget(2);
    expect([budget.allow('a', 0), budget.allow('a', 1), budget.allow('a', 2), budget.allow('a', 59_999)]).toEqual([true, true, false, false]);
    expect(budget.allow('b', 3)).toBe(true);
    expect(budget.allow('a', 60_000)).toBe(true);
    expect(budget.allow('a', 60_001)).toBe(true);
    expect(budget.allow('a', 60_002)).toBe(false);
    expect(budget.allow('a', 10)).toBe(true);
  });
});

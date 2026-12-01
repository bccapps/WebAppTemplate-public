/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The webhook instances (lots C9.1, C9.2): every secret read BY REFERENCE for its exact purpose and owner, a refused secret leaves no connector, a changed
// spec (a new reference) rebuilds it, a removed one unregisters it; nothing secret in a status or a trace.
import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { createHmac, randomBytes } from 'node:crypto';
import type { Connector } from '../core/connectors/core/cjs';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import type { ConversationSecrets } from '../host/ConversationSecrets';
import { NotifyKeys } from '../notify/NotifyKeys';
import { ConversationSecretError, type ConversationLog, type ConversationSecretKind } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { InboundInstances } from './InboundInstances';
import { INBOUND_DEFAULTS, resolveInboundOptions, type InboundInstanceSpec } from './inboundOptions';

const TOKEN = ['xoxb', 'FAKE', 'instances', 'EXAMPLE'].join('-');
const SIGNING = randomBytes(16).toString('hex');
const RELAY = randomBytes(32).toString('hex');

function build(specs: InboundInstanceSpec[], values: Record<string, { owner: number | null; kind: ConversationSecretKind; value: string }>, domain: string | null = 'hub.example') {
  const asked: Array<[string, number | null, string]> = [];
  const secrets = {
    reveal: async (ref: string, owner: number | null, kind: ConversationSecretKind) => {
      asked.push([ref, owner, kind]);
      const stored = values[ref];
      if (stored === undefined || stored.owner !== owner || stored.kind !== kind) throw new ConversationSecretError('NOT_FOUND');
      return stored.value;
    },
  } as unknown as ConversationSecrets;
  const registered: Connector[] = [];
  const unregistered: string[] = [];
  const connectors = {
    register: (connector: Connector) => void registered.push(connector),
    unregister: (channel: string, instance: string) => (unregistered.push(`${channel}:${instance}`), true),
  } as unknown as ConversationConnectors;
  const traces: string[] = [];
  const log: ConversationLog = { trace: (check, outcome, fields) => void traces.push(JSON.stringify({ check, outcome, fields })) };
  const list = { current: specs };
  const instances = new InboundInstances(secrets, connectors, new NotifyKeys(), resolveInboundOptions({}, domain ?? undefined), { request: async () => ({ status: 200, body: '{}', headers: {} }) }, log, { list: async () => list.current });
  return { instances, asked, registered, unregistered, traces, list };
}

const slackSpec = (botRef = 'tok-1'): InboundInstanceSpec => ({ channel: 'slack', instance: 'T01', appId: 'A01', botToken: { ref: botRef, ownerUserId: null }, signingSecret: { ref: 'sig-1', ownerUserId: null }, label: 'Work' });
const emailSpec: InboundInstanceSpec = { channel: 'email', instance: 'mail', inboundKey: { ref: 'key-1', ownerUserId: null }, address: 'reply@hub.example' };
const VALUES = {
  'tok-1': { owner: null, kind: 'slack.botToken' as const, value: TOKEN },
  'tok-2': { owner: null, kind: 'slack.botToken' as const, value: TOKEN.replace('instances', 'rotated') },
  'sig-1': { owner: null, kind: 'slack.signingSecret' as const, value: SIGNING },
  'key-1': { owner: null, kind: 'email.inboundKey' as const, value: RELAY },
};

describe('InboundInstances', () => {
  beforeAll(() => useTestKeyEnv());

  it('reads each secret by reference for its exact purpose and owner, runs the instances, registers a Slack workspace in the registry', async () => {
    const { instances, asked, registered, traces } = build([slackSpec(), emailSpec], VALUES);
    await instances.start();
    expect(asked).toEqual([
      ['tok-1', null, 'slack.botToken'],
      ['sig-1', null, 'slack.signingSecret'],
      ['key-1', null, 'email.inboundKey'],
    ]);
    expect(instances.status()).toEqual([
      { channel: 'slack', instance: 'T01', state: 'ready', code: null },
      { channel: 'email', instance: 'mail', state: 'ready', code: null },
    ]);
    expect(registered.map((connector) => `${connector.channel}:${connector.instance}`)).toEqual(['slack:T01']);
    expect(instances.get('email', 'mail')?.address).toBe('reply@hub.example');
    const leaks = JSON.stringify(traces) + JSON.stringify(instances.status()) + JSON.stringify(instances.list('slack'));
    for (const secret of [TOKEN, SIGNING, RELAY]) expect(leaks).not.toContain(secret);
  });

  it('a secret of another purpose or owner leaves no connector behind (its status says why)', async () => {
    const { instances, registered } = build([slackSpec(), emailSpec], { ...VALUES, 'sig-1': { owner: 7, kind: 'slack.signingSecret', value: SIGNING }, 'key-1': { owner: null, kind: 'slack.botToken', value: RELAY } });
    await instances.start();
    expect(instances.get('slack', 'T01')).toBeUndefined();
    expect(instances.get('email', 'mail')).toBeUndefined();
    expect(registered).toHaveLength(0);
    expect(instances.status()).toEqual([
      { channel: 'slack', instance: 'T01', state: 'error', code: 'NOT_FOUND' },
      { channel: 'email', instance: 'mail', state: 'error', code: 'NOT_FOUND' },
    ]);
  });

  it('refuses a malformed spec (a relay key under 32 bytes, no Message-ID domain), never naming the value', async () => {
    const short = build([emailSpec], { 'key-1': { owner: null, kind: 'email.inboundKey', value: 'short' } });
    await short.instances.start();
    expect(short.instances.status()).toEqual([{ channel: 'email', instance: 'mail', state: 'error', code: 'BAD_CONFIG' }]);
    const noDomain = build([emailSpec], VALUES, null);
    await noDomain.instances.start();
    expect(noDomain.instances.status()).toEqual([{ channel: 'email', instance: 'mail', state: 'error', code: 'NO_MESSAGE_ID_DOMAIN' }]);
  });

  it('the connectors it builds verify with the secret read by reference and refuse a validly signed call outside the 5-minute replay window', async () => {
    const { instances } = build([slackSpec(), emailSpec], VALUES);
    await instances.start();
    const body = '{"type":"event_callback"}';
    const now = Math.floor(Date.now() / 1000);
    const slack = instances.get('slack', 'T01')!.connector;
    const slackCall = (ts: number, secret = SIGNING) => ({ method: 'POST', rawBody: Buffer.from(body), headers: { 'x-slack-request-timestamp': String(ts), 'x-slack-signature': `v0=${createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex')}` } });
    expect(slack.verifyWebhook(slackCall(now))).toEqual({ ok: true });
    expect(slack.verifyWebhook(slackCall(now - 400))).toEqual({ ok: false, code: 'STALE_TIMESTAMP' });
    expect(slack.verifyWebhook(slackCall(now, randomBytes(16).toString('hex')))).toEqual({ ok: false, code: 'BAD_SIGNATURE' });
    const email = instances.get('email', 'mail')!.connector;
    const mailCall = (ts: number, key = RELAY) => ({ method: 'POST', rawBody: Buffer.from(body), headers: { 'x-vx-mail-timestamp': String(ts), 'x-vx-mail-signature': `sha256=${createHmac('sha256', key).update(`${ts}.${body}`).digest('hex')}` } });
    expect(email.verifyWebhook(mailCall(now))).toEqual({ ok: true });
    expect(email.verifyWebhook(mailCall(now - 400))).toEqual({ ok: false, code: 'STALE_TIMESTAMP' });
    expect(email.verifyWebhook(mailCall(now, randomBytes(32).toString('hex')))).toEqual({ ok: false, code: 'BAD_SIGNATURE' });
  });

  it('rebuilds a workspace whose secret reference changed, and unregisters one the list no longer names', async () => {
    const { instances, registered, unregistered, list } = build([slackSpec()], VALUES);
    await instances.start();
    const first = instances.get('slack', 'T01')?.connector;
    list.current = [slackSpec('tok-2')];
    await instances.sync();
    expect(instances.get('slack', 'T01')?.connector).not.toBe(first);
    expect(unregistered).toEqual(['slack:T01']);
    expect(registered).toHaveLength(2);
    await instances.sync();
    expect(registered).toHaveLength(2);
    list.current = [];
    await instances.sync();
    expect(instances.get('slack', 'T01')).toBeUndefined();
    expect(unregistered).toEqual(['slack:T01', 'slack:T01']);
  });

  describe('the periodic re-read', () => {
    afterEach(() => jest.useRealTimers());

    it('re-reads the list every reconcileMs on EVERY process, background or not (a webhook may reach any API process), and stops at shutdown', async () => {
      jest.useFakeTimers();
      const { instances, list } = build([], VALUES);
      await instances.start();
      expect(instances.get('slack', 'T01')).toBeUndefined();
      list.current = [slackSpec()];
      await jest.advanceTimersByTimeAsync(INBOUND_DEFAULTS.reconcileMs);
      expect(instances.get('slack', 'T01')).toBeDefined();
      instances.onApplicationShutdown();
      list.current = [];
      await jest.advanceTimersByTimeAsync(INBOUND_DEFAULTS.reconcileMs * 2);
      expect(instances.get('slack', 'T01')).toBeDefined();
    });
  });
});

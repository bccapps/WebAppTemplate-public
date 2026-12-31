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
import type { LocaleService } from '../../common/services/LocaleService';
import type { Connector, FilePort, HttpClient } from '../core/connectors/core/cjs';
import { DiscordConnector } from '../core/connectors/discord/cjs';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import type { ConversationSecrets } from '../host/ConversationSecrets';
import { NotifyKeys } from '../notify/NotifyKeys';
import { ConversationSecretError, type ConversationLog, type ConversationSecretKind } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { DISCORD_APP, DISCORD_DM, DISCORD_USER, FakeDiscordRest, fakeDiscordToken } from '../testing/discordGateway.testkit';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { InboundInstances, serves } from './InboundInstances';
import { WhatsAppWindows } from './whatsappWindows';
import { CONVERSATION_INBOUND_FILES, INBOUND_DEFAULTS, resolveInboundOptions, type InboundInstanceSpec } from './inboundOptions';
import { conversationInboundProviders } from './inboundProviders';
import { WA_NUMBER_ID, WA_SECRETS, waHandshakeQuery, waNotification, waSignedHeaders, waText } from '../testing/whatsappWebhooks.testkit';

const TOKEN = ['xoxb', 'FAKE', 'instances', 'EXAMPLE'].join('-');
const SIGNING = randomBytes(16).toString('hex');
const RELAY = randomBytes(32).toString('hex');

function build(specs: InboundInstanceSpec[], values: Record<string, { owner: number | null; kind: ConversationSecretKind; value: string }>, domain: string | null = 'hub.example', discord: { rest?: HttpClient; files?: FilePort } = {}) {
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
  const http = { request: async () => ({ status: 200, body: '{}', headers: {} }) };
  const locales = { translate: async (key: string, lang: string) => `${lang}:${key}` } as unknown as LocaleService;
  const instances = new InboundInstances(secrets, connectors, new NotifyKeys(), resolveInboundOptions({}, domain ?? undefined), http, discord.rest ?? http, http, log, { list: async () => list.current }, new WhatsAppWindows(new ConversationKeyService()), locales, null, null, undefined, null, discord.files);
  return { instances, asked, registered, unregistered, traces, list };
}

const slackSpec = (botRef = 'tok-1'): InboundInstanceSpec => ({ channel: 'slack', instance: 'T01', appId: 'A01', botToken: { ref: botRef, ownerUserId: null }, signingSecret: { ref: 'sig-1', ownerUserId: null }, label: 'Work' });
const emailSpec: InboundInstanceSpec = { channel: 'email', instance: 'mail', inboundKey: { ref: 'key-1', ownerUserId: null }, address: 'reply@hub.example' };
const DISCORD_TOKEN = fakeDiscordToken();
const discordSpec = (botRef = 'dt-1'): InboundInstanceSpec => ({ channel: 'discord', instance: DISCORD_APP, botToken: { ref: botRef, ownerUserId: null }, label: 'Hub bot' });
const DISCORD_VALUES = {
  'dt-1': { owner: null, kind: 'discord.botToken' as const, value: DISCORD_TOKEN },
};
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

  it('Discord: the bot token by reference for its exact purpose, registered for deliveries, no webhook accepted', async () => {
    const { instances, asked, registered, traces } = build([discordSpec()], DISCORD_VALUES);
    await instances.start();
    expect(asked).toEqual([['dt-1', null, 'discord.botToken']]);
    expect(instances.status()).toEqual([{ channel: 'discord', instance: DISCORD_APP, state: 'ready', code: null }]);
    expect(registered.map((connector) => `${connector.channel}:${connector.instance}`)).toEqual([`discord:${DISCORD_APP}`]);
    // Another application's id, or another channel's, is never this instance.
    expect(instances.get('discord', '100000000000000099')).toBeUndefined();
    expect(instances.get('slack', DISCORD_APP)).toBeUndefined();
    const running = instances.get('discord', DISCORD_APP)!;
    expect(running.label).toBe('Hub bot');
    // No public key is given: a call over HTTP is refused. The registered connector only sends, it holds no line.
    expect(running.connector.verifyWebhook({ method: 'POST', rawBody: Buffer.from('{}'), headers: {} })).toEqual({ ok: false, code: 'BAD_SIGNATURE' });
    await expect(running.connector.poll!()).rejects.toThrow('GATEWAY_OFF');
    const leaks = JSON.stringify(traces) + JSON.stringify(instances.status()) + JSON.stringify(instances.list('discord'));
    expect(leaks).not.toContain(DISCORD_TOKEN);
  });

  it('Discord: a bot that is somebody\'s own: its token read as THEIR secret, and it serves them alone; the operator\'s serves whoever links', async () => {
    const own: InboundInstanceSpec = { channel: 'discord', instance: DISCORD_APP, botToken: { ref: 'dt-7', ownerUserId: 7 }, ownerUserId: 7 };
    const { instances, asked, list } = build([own], { ...DISCORD_VALUES, 'dt-7': { owner: 7, kind: 'discord.botToken', value: DISCORD_TOKEN } });
    await instances.sync();
    expect(asked).toEqual([['dt-7', 7, 'discord.botToken']]);
    const served = () => [7, 8].map((userId) => serves(instances.get('discord', DISCORD_APP), userId));
    expect(served()).toEqual([true, false]);
    list.current = [discordSpec()];
    await instances.sync();
    expect(served()).toEqual([true, true]);
    list.current = [];
    await instances.sync();
    expect(served()).toEqual([false, false]);
  });

  it('a pass asked for while one runs is followed by one more, shared by all who ask: what each is told was read after they asked', async () => {
    const { instances, list } = build([discordSpec()], DISCORD_VALUES);
    const { source } = instances as unknown as { source: { list: () => Promise<InboundInstanceSpec[]> } };
    let reads = 0;
    let open = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    source.list = async () => {
      reads += 1;
      const read = list.current;
      if (reads === 1) await gate;
      return read;
    };
    const first = instances.sync();
    list.current = [];
    const [second, third] = [instances.sync(), instances.sync()];
    open();
    await first;
    expect(instances.list('discord')).toHaveLength(1);
    await Promise.all([second, third]);
    expect([instances.list('discord'), reads]).toEqual([[], 2]);
  });

  it('Discord: the polling connector is built apart, its token read by reference again; a refused one or an unknown application gives a code', async () => {
    const values: Parameters<typeof build>[1] = { ...DISCORD_VALUES };
    const { instances, asked, registered } = build([discordSpec()], values);
    await instances.start();
    const line = await instances.discordPollConnector(DISCORD_APP, null);
    expect(line.ok).toBe(true);
    if (line.ok === false) return;
    expect(line.connector).toBeInstanceOf(DiscordConnector);
    expect(line.connector).not.toBe(registered[0]);
    expect(asked).toEqual([['dt-1', null, 'discord.botToken'], ['dt-1', null, 'discord.botToken']]);
    line.close();
    expect(await instances.discordPollConnector('100000000000000099', null)).toEqual({ ok: false, code: 'NOT_RUNNING' });
    delete values['dt-1'];
    expect(await instances.discordPollConnector(DISCORD_APP, null)).toEqual({ ok: false, code: 'NOT_FOUND' });
  });

  it('Discord: a token stored for another purpose, or malformed, leaves no connector (NOT_FOUND, BAD_CONFIG); a removed application is unregistered', async () => {
    const wrongKind = build([discordSpec()], { 'dt-1': { owner: null, kind: 'slack.botToken', value: DISCORD_TOKEN } });
    await wrongKind.instances.start();
    expect(wrongKind.instances.status()).toEqual([{ channel: 'discord', instance: DISCORD_APP, state: 'error', code: 'NOT_FOUND' }]);
    expect(wrongKind.registered).toHaveLength(0);
    const malformed = build([discordSpec()], { 'dt-1': { owner: null, kind: 'discord.botToken', value: 'not-a-token' } });
    await malformed.instances.start();
    expect(malformed.instances.status()).toEqual([{ channel: 'discord', instance: DISCORD_APP, state: 'error', code: 'BAD_CONFIG' }]);
    expect(JSON.stringify(malformed.traces)).not.toContain('not-a-token');
    const removed = build([discordSpec()], DISCORD_VALUES);
    await removed.instances.start();
    removed.list.current = [];
    await removed.instances.sync();
    expect(removed.unregistered).toEqual([`discord:${DISCORD_APP}`]);
    // An application id that is not a snowflake is never even built.
    const odd = build([{ ...discordSpec(), instance: 'T01' } as InboundInstanceSpec], DISCORD_VALUES);
    await odd.instances.start();
    expect(odd.instances.status()).toEqual([]);
  });

  it('Discord: a delivery\'s attachment is read from the app\'s file port; without one the text goes alone', async () => {
    const send = async (files?: FilePort) => {
      const rest = new FakeDiscordRest();
      const { instances, registered } = build([discordSpec()], DISCORD_VALUES, 'hub.example', { rest, files });
      await instances.start();
      const plan = { markup: 'plain' as const, chunks: ['here'], buttons: [], fallbackReplies: [], attachments: [{ ref: 'file-1', mime: 'text/plain', name: 'a.txt', size: 2 }] };
      const { result } = await registered[0].execute({ target: { address: `user:${DISCORD_USER}` }, key: 'k', plan, buttons: [] });
      return { result, posts: rest.callsTo(`/channels/${DISCORD_DM}/messages`).length };
    };
    const read: string[] = [];
    expect(await send({ read: async (ref) => (read.push(ref), { bytes: new Uint8Array([1, 2]) }) })).toEqual({ result: { status: 'sent' }, posts: 2 });
    expect(read).toEqual(['file-1']);
    expect(await send()).toEqual({ result: { status: 'sent', code: 'ATTACHMENTS_SKIPPED' }, posts: 1 });
  });

  it('`inbound.files` is the class behind the file port token; absent, the token holds null', () => {
    class AppFiles implements FilePort {
      async read() {
        return undefined;
      }
    }
    const wired = (files?: typeof AppFiles) => conversationInboundProviders({ files }).filter((provider) => 'provide' in provider && provider.provide === CONVERSATION_INBOUND_FILES);
    expect(wired(AppFiles)).toEqual([{ provide: CONVERSATION_INBOUND_FILES, useExisting: AppFiles }]);
    expect(conversationInboundProviders({ files: AppFiles })).toContain(AppFiles);
    expect(wired()).toEqual([{ provide: CONVERSATION_INBOUND_FILES, useValue: null }]);
  });

  const waSpec = (over: Record<string, unknown> = {}): InboundInstanceSpec =>
    ({ channel: 'whatsapp', instance: WA_NUMBER_ID, accessToken: { ref: 'wa-at', ownerUserId: null }, appSecret: { ref: 'wa-as', ownerUserId: null }, verifyToken: { ref: 'wa-vt', ownerUserId: null }, address: '+15550000099', label: 'Hub', ...over }) as InboundInstanceSpec;
  const WA_VALUES = {
    'wa-at': { owner: null, kind: 'whatsapp.accessToken' as const, value: WA_SECRETS.accessToken },
    'wa-as': { owner: null, kind: 'whatsapp.appSecret' as const, value: WA_SECRETS.appSecret },
    'wa-vt': { owner: null, kind: 'whatsapp.verifyToken' as const, value: WA_SECRETS.verifyToken },
  };

  it('WhatsApp (lot C9.5): reads the three secrets by reference for their exact purposes, registers the number for deliveries, shows its public number, leaks nothing', async () => {
    const { instances, asked, registered, traces } = build([waSpec()], WA_VALUES);
    await instances.start();
    expect(asked).toEqual([
      ['wa-at', null, 'whatsapp.accessToken'],
      ['wa-as', null, 'whatsapp.appSecret'],
      ['wa-vt', null, 'whatsapp.verifyToken'],
    ]);
    expect(instances.status()).toEqual([{ channel: 'whatsapp', instance: WA_NUMBER_ID, state: 'ready', code: null }]);
    expect(registered.map((connector) => `${connector.channel}:${connector.instance}`)).toEqual([`whatsapp:${WA_NUMBER_ID}`]);
    expect(instances.get('whatsapp', WA_NUMBER_ID)).toMatchObject({ label: 'Hub', address: '+15550000099' });
    const leaks = JSON.stringify(traces) + JSON.stringify(instances.status()) + JSON.stringify(instances.list('whatsapp'));
    for (const secret of Object.values(WA_SECRETS)) expect(leaks).not.toContain(secret);
  });

  it('WhatsApp: the connector it builds verifies with the app secret and the verify token read by reference, and no other', async () => {
    const { instances } = build([waSpec()], WA_VALUES);
    await instances.start();
    const { connector } = instances.get('whatsapp', WA_NUMBER_ID)!;
    const body = JSON.stringify(waNotification([waText(1, 'hi')]));
    const call = (headers: Record<string, string>) => ({ method: 'POST', rawBody: Buffer.from(body), headers });
    expect(connector.verifyWebhook(call(waSignedHeaders(body)))).toEqual({ ok: true });
    expect(connector.verifyWebhook(call(waSignedHeaders(body, WA_SECRETS.verifyToken)))).toEqual({ ok: false, code: 'BAD_SIGNATURE' });
    const handshake = (token: string) => ({ method: 'GET', rawBody: new Uint8Array(0), headers: {}, query: waHandshakeQuery(token) });
    expect(connector.verifyWebhook(handshake(WA_SECRETS.verifyToken))).toEqual({ ok: true });
    expect(connector.verifyWebhook(handshake(WA_SECRETS.appSecret))).toEqual({ ok: false, code: 'BAD_SIGNATURE' });
  });

  it('WhatsApp: a secret stored for another purpose or owner, a malformed one, or a verify token equal to the app secret leaves no connector; a changed reference rebuilds it', async () => {
    const wrongKind = build([waSpec()], { ...WA_VALUES, 'wa-as': { owner: null, kind: 'slack.signingSecret', value: WA_SECRETS.appSecret } });
    await wrongKind.instances.start();
    expect(wrongKind.instances.status()).toEqual([{ channel: 'whatsapp', instance: WA_NUMBER_ID, state: 'error', code: 'NOT_FOUND' }]);
    expect(wrongKind.registered).toHaveLength(0);
    const wrongOwner = build([waSpec()], { ...WA_VALUES, 'wa-vt': { owner: 7, kind: 'whatsapp.verifyToken', value: WA_SECRETS.verifyToken } });
    await wrongOwner.instances.start();
    expect(wrongOwner.instances.status()[0]).toMatchObject({ state: 'error', code: 'NOT_FOUND' });
    const bad = build([waSpec()], { ...WA_VALUES, 'wa-at': { owner: null, kind: 'whatsapp.accessToken', value: 'has blanks in it' } });
    await bad.instances.start();
    expect(bad.instances.status()[0]).toMatchObject({ state: 'error', code: 'BAD_CONFIG' });
    expect(JSON.stringify(bad.traces)).not.toContain('has blanks');
    const same = build([waSpec()], { ...WA_VALUES, 'wa-vt': { owner: null, kind: 'whatsapp.verifyToken', value: WA_SECRETS.appSecret } });
    await same.instances.start();
    expect(same.instances.status()[0]).toMatchObject({ state: 'error', code: 'BAD_CONFIG' });
    const version = build([waSpec({ apiVersion: 'latest' })], WA_VALUES);
    await version.instances.start();
    expect(version.instances.status()[0]).toMatchObject({ state: 'error', code: 'BAD_CONFIG' });
    const rebuilt = build([waSpec()], { ...WA_VALUES, 'wa-at2': { owner: null, kind: 'whatsapp.accessToken', value: WA_SECRETS.accessToken.replace('access', 'rotate') } });
    await rebuilt.instances.start();
    const first = rebuilt.instances.get('whatsapp', WA_NUMBER_ID)?.connector;
    rebuilt.list.current = [waSpec({ accessToken: { ref: 'wa-at2', ownerUserId: null } })];
    await rebuilt.instances.sync();
    expect(rebuilt.instances.get('whatsapp', WA_NUMBER_ID)?.connector).not.toBe(first);
    expect(rebuilt.unregistered).toEqual([`whatsapp:${WA_NUMBER_ID}`]);
    // A phone number id that is not digits is never built.
    const odd = build([waSpec({ instance: '+15550000099' })], WA_VALUES);
    await odd.instances.start();
    expect(odd.instances.status()).toEqual([]);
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

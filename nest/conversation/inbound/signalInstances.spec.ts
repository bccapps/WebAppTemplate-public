/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The Signal instances (lot C9.6, EXPERIMENTAL): NO connector unless BOTH keys are turned — the host's `allowExperimental` (server configuration) and the spec's
// explicit acknowledgement —, the daemon's socket is the HOST's (never anything of the spec's, TCP never accepted), the number and the ACI are read by reference for
// their exact purpose, nothing of the account is shown or traced, the line to the daemon is closed with the instance. A fake daemon in the process stands for signal-cli.
import { beforeAll, describe, expect, it } from '@jest/globals';
import type { LocaleService } from '../../common/services/LocaleService';
import type { Connector } from '../core/connectors/core/cjs';
import { SignalConnector } from '../core/connectors/signal/cjs';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import type { ConversationSecrets } from '../host/ConversationSecrets';
import { NotifyKeys } from '../notify/NotifyKeys';
import { ConversationSecretError, type ConversationLog, type ConversationSecretKind } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { FakeSignalDaemon, SIGNAL_ACCOUNT, SIGNAL_ALICE, SIGNAL_BOT_UUID, SIGNAL_INSTANCE, signalLeaks } from '../testing/signalDaemon.testkit';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationConnectors as RealConversationConnectors } from '../host/ConversationConnectors';
import type { ConversationDeliveryHost } from '../host/ConversationDeliveryHost';
import { InboundInstances, signalEndpointOf } from './InboundInstances';
import { WhatsAppWindows } from './whatsappWindows';
import { isInstanceOf } from './inboundConstants';
import { resolveInboundOptions, type InboundInstanceSpec, type SignalHostConfig, type SignalInstanceSpec } from './inboundOptions';

const SOCKET = 'unix:/run/vx-signal/socket';
const VALUES = {
  'acct-1': { owner: null, kind: 'signal.account' as const, value: SIGNAL_ACCOUNT },
  'self-1': { owner: null, kind: 'signal.selfUuid' as const, value: SIGNAL_BOT_UUID },
};
const spec = (over: Record<string, unknown> = {}): SignalInstanceSpec => ({ channel: 'signal', instance: SIGNAL_INSTANCE, account: { ref: 'acct-1', ownerUserId: null }, selfUuid: { ref: 'self-1', ownerUserId: null }, acknowledgeUnofficialRisk: true, label: 'Signal du hub', ...over }) as SignalInstanceSpec;

interface Rig {
  instances: InboundInstances;
  daemon: FakeSignalDaemon;
  host: { current: SignalHostConfig; fails: boolean };
  list: { current: InboundInstanceSpec[] };
  registered: Connector[];
  unregistered: string[];
  asked: Array<[string, number | null, string]>;
  traces: string[];
}

function build(specs: InboundInstanceSpec[], hostConfig: Partial<SignalHostConfig> = {}, values: Record<string, { owner: number | null; kind: ConversationSecretKind; value: string }> = VALUES, wired = true): Rig {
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
  const host = { current: { allowExperimental: true, endpoint: SOCKET, sendSpacingMs: 250, ...hostConfig } as SignalHostConfig, fails: false };
  const daemon = new FakeSignalDaemon();
  const http = { request: async () => ({ status: 200, body: '{}', headers: {} }) };
  const locales = { translate: async (key: string, lang: string) => `${lang}:${key}` } as unknown as LocaleService;
  const source = wired
    ? {
        read: async () => {
          if (host.fails) throw new Error('config unreadable');
          return host.current;
        },
      }
    : null;
  const instances = new InboundInstances(secrets, connectors, new NotifyKeys(), resolveInboundOptions({}), http, http, http, log, { list: async () => list.current }, new WhatsAppWindows(new ConversationKeyService()), locales, source, daemon);
  return { instances, daemon, host, list, registered, unregistered, asked, traces };
}

describe('InboundInstances — Signal (lot C9.6, experimental)', () => {
  beforeAll(() => useTestKeyEnv());

  it('both keys turned: the connector is built on the HOST\'s socket, the number and the ACI read by reference for their exact purpose, the account registered, nothing shown or traced', async () => {
    const rig = build([spec()], { trustedOwnerUid: 1234, trustedGid: 5678 });
    await rig.instances.start();
    expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'ready', code: null }]);
    expect(rig.asked).toEqual([
      ['acct-1', null, 'signal.account'],
      ['self-1', null, 'signal.selfUuid'],
    ]);
    expect(rig.daemon.endpoints).toEqual([SOCKET]);
    expect(rig.daemon.trusts).toEqual([{ trustedOwnerUid: 1234, trustedGid: 5678 }]);
    expect(rig.registered).toHaveLength(1);
    expect(rig.registered[0]).toBeInstanceOf(SignalConnector);
    expect(`${rig.registered[0].channel}:${rig.registered[0].instance}`).toBe(`signal:${SIGNAL_INSTANCE}`);
    const running = rig.instances.get('signal', SIGNAL_INSTANCE);
    expect(running).toMatchObject({ label: 'Signal du hub', address: null });
    expect(rig.instances.selfUuidOf(SIGNAL_INSTANCE)).toBe(SIGNAL_BOT_UUID);
    const shown = JSON.stringify(rig.instances.status()) + JSON.stringify(rig.instances.list('signal')) + JSON.stringify(rig.traces) + String(rig.registered[0].instance);
    expect(signalLeaks(shown, SIGNAL_ACCOUNT)).toBe(false);
    expect(signalLeaks(shown, SIGNAL_BOT_UUID)).toBe(false);
  });

  it('the host key off, or the app wired none: no connector, nothing read, nothing opened, nothing registered (`EXPERIMENTAL_NOT_ALLOWED`)', async () => {
    for (const allowExperimental of [false, undefined, 'true' as unknown as boolean, 1 as unknown as boolean]) {
      const rig = build([spec()], { allowExperimental });
      await rig.instances.start();
      expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'EXPERIMENTAL_NOT_ALLOWED' }]);
      expect(rig.asked).toEqual([]);
      expect(rig.daemon.connections).toHaveLength(0);
      expect(rig.registered).toHaveLength(0);
    }
    const none = build([spec()], {}, VALUES, false);
    await none.instances.start();
    expect(none.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'EXPERIMENTAL_NOT_ALLOWED' }]);
    const throwing = build([spec()]);
    throwing.host.fails = true;
    await throwing.instances.start();
    expect(throwing.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'EXPERIMENTAL_NOT_ALLOWED' }]);
    expect(throwing.daemon.connections).toHaveLength(0);
  });

  it('the operator key off (no acknowledgement, or anything but exactly true): no connector, nothing read, nothing opened (`RISK_NOT_ACKNOWLEDGED`)', async () => {
    for (const acknowledgeUnofficialRisk of [false, undefined, null, 'true', 1, 'yes']) {
      const rig = build([spec({ acknowledgeUnofficialRisk })]);
      await rig.instances.start();
      expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'RISK_NOT_ACKNOWLEDGED' }]);
      expect(rig.asked).toEqual([]);
      expect(rig.daemon.connections).toHaveLength(0);
      expect(rig.registered).toHaveLength(0);
    }
  });

  it('the registry itself refuses a Signal connector when the app wired no host source (the framework key), whatever the instance list says', async () => {
    // The connector registry is only told `allowExperimental: [\'signal\']` when the app gave `inbound.signal` (`ConversationConnectors`): built here without a source.
    const { ConnectorRegistry } = await import('../core/connectors/core/cjs');
    const registry = new ConnectorRegistry({ host: {} as never, buttons: {} as never });
    const connector = new SignalConnector({ acceptUnofficialRisk: true, transport: new FakeSignalDaemon().connect(SOCKET, {}), account: SIGNAL_ACCOUNT, selfUuid: SIGNAL_BOT_UUID, instance: SIGNAL_INSTANCE });
    expect(() => registry.register(connector)).toThrow(/experimental/i);
    const allowed = new ConnectorRegistry({ host: {} as never, buttons: {} as never, allowExperimental: ['signal'] });
    expect(() => allowed.register(connector)).not.toThrow();
  });

  it('the module\'s own connector registry accepts a Signal connector only when the app wired a host source (the framework key): none, and it refuses', () => {
    const log: ConversationLog = { trace: () => undefined };
    const connector = new SignalConnector({ acceptUnofficialRisk: true, transport: new FakeSignalDaemon().connect(SOCKET, {}), account: SIGNAL_ACCOUNT, selfUuid: SIGNAL_BOT_UUID, instance: SIGNAL_INSTANCE });
    const without = new RealConversationConnectors({} as ConversationDeliveryHost, new ConversationKeyService(), log);
    expect(() => without.register(connector)).toThrow(/experimental/i);
    const withSource = new RealConversationConnectors({} as ConversationDeliveryHost, new ConversationKeyService(), log, { read: async () => ({ allowExperimental: true, endpoint: SOCKET }) });
    expect(() => withSource.register(connector)).not.toThrow();
    expect(() => new RealConversationConnectors({} as ConversationDeliveryHost, new ConversationKeyService(), log, null).register(connector)).toThrow(/experimental/i);
  });

  it('the socket is the HOST\'s: a spec that names a socket, a path, a trust option or an address anywhere changes nothing (the daemon is reached on the host\'s endpoint only)', async () => {
    const hostile = spec({ endpoint: 'unix:/tmp/evil', socket: '/tmp/evil', socketPath: 'unix:/tmp/evil', path: '/tmp/evil', trustedOwnerUid: 0, trustedGid: 0, allowTcpLoopback: true, tcp: '127.0.0.1:7583', host: 'evil.example' });
    const rig = build([hostile]);
    await rig.instances.start();
    expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'ready', code: null }]);
    expect(rig.daemon.endpoints).toEqual([SOCKET]);
    expect(rig.daemon.trusts).toEqual([{}]);
    const pollBuilt = await rig.instances.signalPollConnector(SIGNAL_INSTANCE);
    expect(pollBuilt.ok).toBe(true);
    expect(rig.daemon.endpoints).toEqual([SOCKET, SOCKET]);
    expect(rig.daemon.trusts).toEqual([{}, {}]);
  });

  it('the endpoint is judged by the connector\'s own `parseSignalEndpoint`: none, TCP (even loopback), a name, a relative path, a long path, junk: refused, never echoed, nothing opened', async () => {
    const bad = ['tcp:127.0.0.1:7583', 'tcp:[::1]:7583', 'http://127.0.0.1:8080', 'unix:relative/socket', 'unix:/run/../etc/socket', `unix:/${'a'.repeat(120)}`, 'localhost:7583', '/run/vx-signal/socket', ' unix:/run/s'];
    for (const endpoint of bad) {
      const rig = build([spec()], { endpoint });
      await rig.instances.start();
      expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'BAD_ENDPOINT' }]);
      expect(rig.daemon.connections).toHaveLength(0);
      expect(rig.registered).toHaveLength(0);
      expect(rig.traces.join('')).not.toContain('127.0.0.1');
    }
    for (const endpoint of [null, '']) {
      const rig = build([spec()], { endpoint });
      await rig.instances.start();
      expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'NO_ENDPOINT' }]);
    }
    expect(() => signalEndpointOf('tcp:127.0.0.1:7583')).toThrow('BAD_ENDPOINT');
    expect(signalEndpointOf(SOCKET)).toBe(SOCKET);
  });

  it('a trust option that is not a whole number of 0 or more is refused (`BAD_ENDPOINT`): rights that cannot be read are no socket', async () => {
    for (const over of [{ trustedOwnerUid: -1 }, { trustedGid: 1.5 }, { trustedOwnerUid: '0' as unknown as number }]) {
      const rig = build([spec()], over);
      await rig.instances.start();
      expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'BAD_ENDPOINT' }]);
      expect(rig.daemon.connections).toHaveLength(0);
    }
  });

  it('a number, an ACI or a label the connector refuses is `BAD_CONFIG` (never named), the line opened for the attempt is closed again', async () => {
    const cases: Array<[string, Record<string, { owner: null; kind: ConversationSecretKind; value: string }>, Record<string, unknown>]> = [
      ['a number that is not E.164', { ...VALUES, 'acct-1': { owner: null, kind: 'signal.account', value: '0612345678' } }, {}],
      ['an ACI that is not a UUID', { ...VALUES, 'self-1': { owner: null, kind: 'signal.selfUuid', value: 'not-a-uuid' } }, {}],
      ['a label that is a phone number', VALUES, { instance: '33.612.345.678' }],
    ];
    for (const [, values, over] of cases) {
      const rig = build([spec(over)], {}, values);
      await rig.instances.start();
      const status = rig.instances.status();
      // A label that is not a label never reaches the connector (the list drops it: not a Signal instance name).
      if (status.length === 0) continue;
      expect(status).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'BAD_CONFIG' }]);
      expect(rig.daemon.connections.every((connection) => connection.closed)).toBe(true);
      expect(rig.registered).toHaveLength(0);
      expect(signalLeaks(rig.traces.join(''), SIGNAL_ACCOUNT)).toBe(false);
    }
    expect(isInstanceOf('signal', '33.612.345.678')).toBe(false);
    expect(isInstanceOf('signal', '123456')).toBe(true);
    expect(isInstanceOf('signal', SIGNAL_INSTANCE)).toBe(true);
    expect(isInstanceOf('signal', 'a b')).toBe(false);
    // A send spacing under the connector's floor is refused too.
    const fast = build([spec()], { sendSpacingMs: 10 });
    await fast.instances.start();
    expect(fast.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'BAD_CONFIG' }]);
    expect(fast.daemon.connections.every((connection) => connection.closed)).toBe(true);
  });

  it('a secret of another purpose or owner leaves no connector behind (`NOT_FOUND`), opens no line', async () => {
    const rig = build([spec()], {}, { ...VALUES, 'acct-1': { owner: 7, kind: 'signal.account', value: SIGNAL_ACCOUNT }, 'self-1': { owner: null, kind: 'signal.account', value: SIGNAL_BOT_UUID } });
    await rig.instances.start();
    expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'NOT_FOUND' }]);
    expect(rig.daemon.connections).toHaveLength(0);
    expect(rig.registered).toHaveLength(0);
  });

  it('a poll connector is built on its OWN line to the daemon, both keys judged again: a key turned off since stops it', async () => {
    const rig = build([spec()]);
    await rig.instances.start();
    const polled = await rig.instances.signalPollConnector(SIGNAL_INSTANCE);
    if (polled.ok === false) throw new Error('not built');
    expect(polled.connector).toBeInstanceOf(SignalConnector);
    expect(polled.connector).not.toBe(rig.registered[0]);
    expect(rig.daemon.connections).toHaveLength(2);
    polled.close();
    expect(rig.daemon.connections.map((connection) => connection.closed)).toEqual([false, true]);
    rig.host.current = { ...rig.host.current, allowExperimental: false };
    expect(await rig.instances.signalPollConnector(SIGNAL_INSTANCE)).toEqual({ ok: false, code: 'EXPERIMENTAL_NOT_ALLOWED' });
    rig.host.current = { ...rig.host.current, allowExperimental: true, endpoint: 'tcp:127.0.0.1:1' };
    expect(await rig.instances.signalPollConnector(SIGNAL_INSTANCE)).toEqual({ ok: false, code: 'BAD_ENDPOINT' });
    expect(await rig.instances.signalPollConnector('other')).toEqual({ ok: false, code: 'NOT_RUNNING' });
  });

  it('the daemon\'s receive mode (server configuration): `manual` by default (SEND line `receives: false`, POLL line `receives: true`, the poll line subscribed to the configured account on a multi-account daemon); `on-connection` stays selectable (every line receives); an unknown word (`on-start` included) is `BAD_RECEIVE_MODE`, a fixed code that never echoes it, and nothing is opened', async () => {
    const byDefault = build([spec()]);
    await byDefault.instances.start();
    const polled = await byDefault.instances.signalPollConnector(SIGNAL_INSTANCE);
    expect(polled.ok).toBe(true);
    expect(byDefault.daemon.connections.map((connection) => [connection.options.receiveMode, connection.options.receives, connection.options.subscribeAccount])).toEqual([['manual', false, undefined], ['manual', true, SIGNAL_ACCOUNT]]);
    const connected = build([spec()], { receiveMode: 'on-connection' });
    await connected.instances.start();
    expect((await connected.instances.signalPollConnector(SIGNAL_INSTANCE)).ok).toBe(true);
    expect(connected.daemon.connections.map((connection) => connection.options.receiveMode)).toEqual(['on-connection', 'on-connection']);
    expect(connected.daemon.connections.every((connection) => connection.receives && connection.options.subscribeAccount === undefined)).toBe(true);
    const single = build([spec()], { accountMode: 'single' });
    await single.instances.start();
    expect((await single.instances.signalPollConnector(SIGNAL_INSTANCE)).ok).toBe(true);
    expect(single.daemon.connections.map((connection) => connection.options.subscribeAccount)).toEqual([undefined, undefined]);
    const manual = build([spec()], { receiveMode: 'manual' });
    await manual.instances.start();
    expect((await manual.instances.signalPollConnector(SIGNAL_INSTANCE)).ok).toBe(true);
    expect(manual.daemon.connections.map((connection) => [connection.options.receiveMode, connection.options.receives])).toEqual([['manual', false], ['manual', true]]);
    for (const receiveMode of ['Manual', 'auto', 'manual ', 'on_connection', 'on-start']) {
      const refused = build([spec()], { receiveMode });
      await refused.instances.start();
      expect(refused.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'BAD_RECEIVE_MODE' }]);
      expect(refused.daemon.connections).toHaveLength(0);
      expect(refused.registered).toHaveLength(0);
      expect(await refused.instances.signalPollConnector(SIGNAL_INSTANCE)).toEqual({ ok: false, code: 'NOT_RUNNING' });
      expect(refused.traces.join()).not.toContain(receiveMode.trim());
    }
  });

  it('the daemon\'s account mode: `multi` by default (a notification must name the account), `single` (the configured number is the daemon\'s account); an unknown word is `BAD_ACCOUNT_MODE`, never echoed, nothing opened', async () => {
    for (const accountMode of [undefined, null, 'multi', 'single']) {
      const rig = build([spec()], { accountMode });
      await rig.instances.start();
      expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'ready', code: null }]);
    }
    for (const accountMode of ['Multi', 'both', 'single ']) {
      const refused = build([spec()], { accountMode });
      await refused.instances.start();
      expect(refused.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'BAD_ACCOUNT_MODE' }]);
      expect(refused.daemon.connections).toHaveLength(0);
      expect(refused.traces.join()).not.toContain(accountMode.trim());
    }
  });

  it('a key turned off while it runs: the next reading removes the instance (unregistered, its line closed, its ACI forgotten); turned on again it is rebuilt', async () => {
    const rig = build([spec()]);
    await rig.instances.start();
    expect(rig.instances.get('signal', SIGNAL_INSTANCE)).toBeDefined();
    rig.host.current = { ...rig.host.current, allowExperimental: false };
    await rig.instances.sync();
    expect(rig.instances.get('signal', SIGNAL_INSTANCE)).toBeUndefined();
    expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'EXPERIMENTAL_NOT_ALLOWED' }]);
    expect(rig.unregistered).toEqual([`signal:${SIGNAL_INSTANCE}`]);
    expect(rig.daemon.connections[0].closed).toBe(true);
    expect(rig.instances.selfUuidOf(SIGNAL_INSTANCE)).toBeNull();
    rig.host.current = { ...rig.host.current, allowExperimental: true };
    await rig.instances.sync();
    expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'ready', code: null }]);
    // The acknowledgement withdrawn: the same.
    rig.list.current = [spec({ acknowledgeUnofficialRisk: false })];
    await rig.instances.sync();
    expect(rig.instances.status()).toEqual([{ channel: 'signal', instance: SIGNAL_INSTANCE, state: 'error', code: 'RISK_NOT_ACKNOWLEDGED' }]);
    expect(rig.daemon.open()).toHaveLength(0);
  });

  it('a line closed with its instance stays closed (RB3 M1): a delivery still queued in the old connector reaches no daemon and reopens no line', async () => {
    const rig = build([spec()]);
    await rig.instances.start();
    const old = rig.registered[0];
    rig.host.current = { ...rig.host.current, allowExperimental: false };
    await rig.instances.sync();
    expect(rig.daemon.open()).toHaveLength(0);
    const outcome = await old.execute({ target: { address: SIGNAL_ALICE.uuid }, key: 'late', plan: { markup: 'plain', chunks: ['too late'], buttons: [], fallbackReplies: [], attachments: [] }, buttons: [] });
    expect(outcome.result).toMatchObject({ status: 'failed' });
    expect(rig.daemon.sends).toHaveLength(0);
    expect(rig.daemon.open()).toHaveLength(0);
    expect(rig.daemon.connections[0].reconnects).toBe(0);
    // The polling line closed by its fleet is final as well.
    rig.host.current = { ...rig.host.current, allowExperimental: true };
    await rig.instances.sync();
    const polled = await rig.instances.signalPollConnector(SIGNAL_INSTANCE);
    if (polled.ok === false) throw new Error('not built');
    polled.close();
    await expect(polled.connector.poll()).rejects.toThrow('DAEMON_UNREACHABLE');
    expect(rig.daemon.connections.at(-1)?.reconnects).toBe(0);
    expect(rig.daemon.connections.at(-1)?.closed).toBe(true);
  });

  it('removed from the list: unregistered, the line closed; replaced by a rotated secret reference: rebuilt on a new line, the old one closed', async () => {
    const rig = build([spec()], {}, { ...VALUES, 'acct-2': { owner: null, kind: 'signal.account', value: SIGNAL_ACCOUNT } });
    await rig.instances.start();
    rig.list.current = [spec({ account: { ref: 'acct-2', ownerUserId: null } })];
    await rig.instances.sync();
    expect(rig.registered).toHaveLength(2);
    expect(rig.daemon.connections.map((connection) => connection.closed)).toEqual([true, false]);
    rig.list.current = [];
    await rig.instances.sync();
    expect(rig.instances.status()).toEqual([]);
    expect(rig.daemon.open()).toHaveLength(0);
  });

  it('a failing host source reads as « not allowed »: never an exception out of the list reading', async () => {
    const rig = build([spec(), slack()]);
    rig.host.fails = true;
    await expect(rig.instances.sync()).resolves.toBeUndefined();
  });
});

function slack(): InboundInstanceSpec {
  return { channel: 'slack', instance: 'T01', botToken: { ref: 'x', ownerUserId: null }, signingSecret: { ref: 'y', ownerUserId: null } };
}

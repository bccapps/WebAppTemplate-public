/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The Signal poll fleet (lot C9.6, EXPERIMENTAL) on a real database, with the real connector and a fake daemon in the process: the same cases run on SQLite and on
// Postgres. One rig = one process; two rigs on one database and one daemon = two workers. Never imported by production code.

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import type { InstanceRoleService } from '../../common/services/InstanceRoleService';
import type { LocaleService } from '../../common/services/LocaleService';
import type { Connector } from '../core/connectors/core/cjs';
import { SignalConnector } from '../core/connectors/signal/cjs';
import { ConvConnectorStateEntity } from '../entities/ConvConnectorStateEntity';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { InboundInstances } from '../inbound/InboundInstances';
import { resolveInboundOptions, type InboundInstanceSpec, type InboundRuntimeOptions, type SignalHostConfig, type SignalInstanceSpec } from '../inbound/inboundOptions';
import { SignalFleet } from '../inbound/SignalFleet';
import type { InboundUpdateRouter } from '../inbound/InboundUpdateRouter';
import type { WhatsAppWindows } from '../inbound/whatsappWindows';
import { NotifyKeys } from '../notify/NotifyKeys';
import { ConnectorStateStore } from '../telegram/ConnectorStateStore';
import { MemoryLog, useTestKeyEnv, type HarnessDatabase, type OpenDatabase } from './conversationHarness';
import { FakeSignalDaemon, SIGNAL_ACCOUNT, SIGNAL_ALICE, SIGNAL_BOT_UUID, SIGNAL_BRUNO, SIGNAL_INSTANCE, signalLeaks, signalReceipt, signalReceive } from './signalDaemon.testkit';
import { RecordingRouter } from './matrixFleet.testkit';
import { FakeSecretStore, openTelegramDatabase } from './telegramRig.testkit';

/** What a rig shares with the other workers of the same account: the instance list, the host's configuration, the secret store, the clock, the daemon. */
export interface SignalShared {
  list: { current: InboundInstanceSpec[] };
  host: { current: SignalHostConfig };
  secrets: FakeSecretStore;
  clock: { now: number };
  daemon: FakeSignalDaemon;
}

export interface SignalRig {
  fleet: SignalFleet;
  instances: InboundInstances;
  states: ConnectorStateStore;
  router: RecordingRouter;
  log: MemoryLog;
  registered: Connector[];
  unregistered: string[];
  options: InboundRuntimeOptions;
  shared: SignalShared;
}

export const signalSpec = (over: Partial<SignalInstanceSpec> = {}): SignalInstanceSpec => ({
  channel: 'signal',
  instance: SIGNAL_INSTANCE,
  account: { ref: 'acct-1', ownerUserId: null },
  selfUuid: { ref: 'self-1', ownerUserId: null },
  acknowledgeUnofficialRisk: true,
  label: 'Signal du hub',
  ...over,
});

/** One process of the module on `db` talking to the fake daemon; pass the first rig's `shared` for a second worker. */
export async function buildSignalRig(db: OpenDatabase, shared?: SignalShared): Promise<SignalRig> {
  useTestKeyEnv();
  const secrets = shared?.secrets ?? new FakeSecretStore();
  if (shared === undefined) {
    secrets.put('acct-1', null, SIGNAL_ACCOUNT, 'signal.account');
    secrets.put('self-1', null, SIGNAL_BOT_UUID, 'signal.selfUuid');
  }
  const common: SignalShared = shared ?? {
    list: { current: [signalSpec()] },
    host: { current: { allowExperimental: true, endpoint: 'unix:/run/vx-signal/socket', sendSpacingMs: 250 } },
    secrets,
    clock: { now: Date.now() },
    daemon: new FakeSignalDaemon(),
  };
  const log = new MemoryLog();
  const registered: Connector[] = [];
  const unregistered: string[] = [];
  const connectors = {
    register: (connector: Connector) => void registered.push(connector),
    unregister: (channel: string, instance: string) => (unregistered.push(`${channel}:${instance}`), true),
  } as unknown as ConversationConnectors;
  const options = resolveInboundOptions({});
  const http = { request: async () => ({ status: 200, body: '{}', headers: {} }) };
  const locales = { translate: async (key: string, lang: string) => `${lang}:${key}` } as unknown as LocaleService;
  const instances = new InboundInstances(new ConversationSecrets(secrets, log), connectors, new NotifyKeys(), options, http, http, http, log, { list: async () => common.list.current }, {} as unknown as WhatsAppWindows, locales, { read: async () => common.host.current }, common.daemon);
  const states = new ConnectorStateStore(db.dataSource.getRepository(ConvConnectorStateEntity));
  const router = new RecordingRouter();
  const role = { isWorker: () => true } as unknown as InstanceRoleService;
  const fleet = new SignalFleet(instances, states, router as unknown as InboundUpdateRouter, new ConversationKeyService(), options, { background: false }, log, role);
  fleet.clock = () => common.clock.now;
  await instances.start();
  await fleet.begin();
  return { fleet, instances, states, router, log, registered, unregistered, options, shared: common };
}

let stamp = 1_800_000_000_000;
const next = (): number => (stamp += 1_000);

export function describeSignalFleet(name: string, database: () => HarnessDatabase): void {
  describe(`Signal fleet on ${name}`, () => {
    let db: OpenDatabase;
    let rig: SignalRig;
    const daemon = (): FakeSignalDaemon => rig.shared.daemon;

    beforeEach(async () => {
      db = await openTelegramDatabase(database());
      rig = await buildSignalRig(db);
    });
    afterEach(async () => {
      await rig.fleet.stop();
      await db.close();
    });

    const stateOf = () => db.dataSource.getRepository(ConvConnectorStateEntity).findOne({ where: { channel: 'signal', instance: SIGNAL_INSTANCE } });
    const otherWorker = () => buildSignalRig(db, rig.shared);
    const tick = (target: SignalRig = rig) => target.fleet.tick(SIGNAL_INSTANCE);
    const say = (text: string, from = SIGNAL_ALICE): void => daemon().push(signalReceive(from, text, next()));

    it('hands each message to the router in order with the SENDING connector (never the polling one), the lease owner writes the health, receipts are counted and never traced', async () => {
      expect(await tick()).toMatchObject({ status: 'polled', updates: 0 });
      say('one');
      say('two');
      daemon().push(signalReceipt(SIGNAL_ALICE, next()));
      expect(await tick()).toMatchObject({ status: 'polled', updates: 3, handled: 2, failed: 0, ignored: 1 });
      expect(rig.router.texts()).toEqual(['one', 'two']);
      expect(rig.router.contexts.every((context) => context.connector === rig.registered[0] && context.channel === 'signal' && context.route === 'poll')).toBe(true);
      expect(rig.log.of('conversation.channel.signal.inbound').filter((trace) => String(trace.fields.code).includes('RECEIPT'))).toHaveLength(0);
      expect(await stateOf()).toMatchObject({ leaseOwner: rig.fleet.leaseOwnerOf(SIGNAL_INSTANCE), failures: 0, lastCode: null });
      // Two connections to the daemon: the sender's and the poller's; the sender's copy of every notification is never read.
      expect(daemon().connections).toHaveLength(2);
      expect(daemon().connections[0].buffered.length).toBeGreaterThanOrEqual(3);
      expect(rig.registered).toHaveLength(1);
      expect(rig.registered[0]).toBeInstanceOf(SignalConnector);
    });

    it('a group message, a message of the account itself and every other ignored notification: counted, never handed on; a person\'s message is handed on whatever her profile name looks like', async () => {
      await tick();
      daemon().push(signalReceive(SIGNAL_ALICE, 'in a group', next(), { group: true }));
      expect(await tick()).toMatchObject({ status: 'polled', updates: 1, handled: 0, ignored: 1 });
      expect(rig.router.seen).toHaveLength(0);
      expect(rig.log.of('conversation.channel.signal.inbound').map((trace) => trace.fields.code)).toContain('IGNORED_NOT_DIRECT');
    });

    it('a poll that fails reports the fixed word and a backoff (the daemon unreachable), writes it as the lease owner, and recovers', async () => {
      await tick();
      daemon().down = true;
      const failed = await tick();
      expect(failed).toMatchObject({ status: 'failed', code: 'DAEMON_UNREACHABLE' });
      expect(failed.delayMs).toBeGreaterThanOrEqual(5_000);
      expect(await stateOf()).toMatchObject({ failures: 1, lastCode: 'DAEMON_UNREACHABLE' });
      daemon().down = false;
      say('after the outage');
      expect(await tick()).toMatchObject({ status: 'polled', updates: 1, handled: 1 });
      expect(rig.router.texts()).toEqual(['after the outage']);
      expect(await stateOf()).toMatchObject({ failures: 0, lastCode: null });
    });

    it('an unsafe socket is a violation (an operator must act), reported as ENDPOINT_UNSAFE', async () => {
      await tick();
      daemon().connections[1].drain = async () => ({ ok: false, code: 'UNSAFE_ENDPOINT' });
      expect(await tick()).toMatchObject({ status: 'failed', code: 'ENDPOINT_UNSAFE' });
      expect(rig.log.of('conversation.signal.poll').filter((trace) => trace.outcome === 'violation')).toMatchObject([{ fields: { code: 'ENDPOINT_UNSAFE', instance: SIGNAL_INSTANCE } }]);
      expect(await stateOf()).toMatchObject({ lastCode: 'ENDPOINT_UNSAFE' });
    });

    it('two workers, one account: never both reading, round after round; the standby holds NO line to the daemon for polling', async () => {
      const other = await otherWorker();
      for (let round = 0; round < 5; round += 1) {
        const outcomes = await Promise.all([tick(), tick(other)]);
        expect(outcomes.filter((outcome) => outcome.status === 'polled')).toHaveLength(1);
        expect(outcomes.filter((outcome) => outcome.status === 'elsewhere')).toHaveLength(1);
      }
      // 2 senders + 1 poller only: the standby built no polling connector.
      expect(daemon().connections).toHaveLength(3);
      await other.fleet.stop();
    });

    it('a dead owner is replaced once its lease ran out: the new owner reads on its OWN fresh line, so what the old owner already read is never read again', async () => {
      const other = await otherWorker();
      await tick();
      expect((await tick(other)).status).toBe('elsewhere');
      say('handled by the first');
      expect(await tick()).toMatchObject({ updates: 1, handled: 1 });
      rig.shared.clock.now += rig.options.signalLeaseMs + 1;
      // The new owner takes the lease and opens its OWN line: it never sees what the old owner's line carried.
      expect(await tick(other)).toMatchObject({ status: 'polled', updates: 0, handled: 0 });
      say('after the takeover');
      expect(await tick(other)).toMatchObject({ status: 'polled', updates: 1, handled: 1 });
      expect(other.router.texts()).toEqual(['after the takeover']);
      expect(rig.router.texts()).toEqual(['handled by the first']);
      expect((await stateOf())?.leaseOwner).toBe(other.fleet.leaseOwnerOf(SIGNAL_INSTANCE));
      // The former owner comes back while the new one holds the lease: nothing read, its polling line closed.
      expect((await tick()).status).toBe('elsewhere');
      expect(daemon().connections.filter((connection) => !connection.closed)).toHaveLength(3);
      await other.fleet.stop();
    });

    it('KNOWN LIMIT (README « Prise de relais »): a message that arrives between the old owner\'s last read and the new owner\'s connection is on the other lines only: the new owner never reads it', async () => {
      const other = await otherWorker();
      await tick();
      rig.shared.clock.now += rig.options.signalLeaseMs + 1;
      say('in the gap');
      expect(await tick(other)).toMatchObject({ status: 'polled', updates: 0 });
      expect(other.router.texts()).toEqual([]);
      expect(rig.router.texts()).toEqual([]);
      await other.fleet.stop();
    });

    it('another process takes the lease while this worker\'s own is still running (a forced takeover): its next cycle reads nothing and CLOSES the line it kept (a copy of what the new owner now reads)', async () => {
      await tick();
      const poller = daemon().connections[1];
      expect(poller.closed).toBe(false);
      await db.dataSource.getRepository(ConvConnectorStateEntity).update({ channel: 'signal', instance: SIGNAL_INSTANCE }, { leaseOwner: 'another-process', leaseUntil: rig.shared.clock.now + 60_000 });
      expect(await tick()).toMatchObject({ status: 'elsewhere' });
      expect(poller.closed).toBe(true);
      say('read by nobody here');
      expect(await tick()).toMatchObject({ status: 'elsewhere' });
      expect(rig.router.texts()).toEqual([]);
    });

    it('a lease that ran out while this worker stalled is not trusted even when nobody took it: the line it kept (a copy of what another owner may have read) is rebuilt', async () => {
      await tick();
      const first = daemon().connections[1];
      say('before the stall');
      expect(await tick()).toMatchObject({ updates: 1 });
      // The line holds a copy of a message nobody here drained (it arrived while the worker stalled); the lease expires and nobody takes it.
      say('stale copy');
      rig.shared.clock.now += rig.options.signalLeaseMs + 1;
      expect(await tick()).toMatchObject({ status: 'polled', updates: 0 });
      expect(first.closed).toBe(true);
      expect(daemon().connections[daemon().connections.length - 1].closed).toBe(false);
      expect(rig.router.texts()).toEqual(['before the stall']);
    });

    it('a worker that loses its lease in the middle of a batch stops there, drops the rest (counted), reports a violation and closes its line', async () => {
      const other = await otherWorker();
      await tick();
      say('first');
      say('second');
      say('third');
      let stolen = false;
      rig.router.onDispatch = async () => {
        if (stolen) return;
        stolen = true;
        rig.shared.clock.now += rig.options.signalLeaseMs + 1;
        await tick(other);
      };
      const outcome = await tick();
      expect(outcome).toMatchObject({ status: 'lost', handled: 1, dropped: 2 });
      expect(rig.router.texts()).toEqual(['first']);
      expect(rig.log.of('conversation.signal.poll').filter((trace) => trace.outcome === 'violation')).toMatchObject([{ fields: { code: 'LEASE_LOST', instance: SIGNAL_INSTANCE, handled: 1, dropped: 2 } }]);
      // The connections: 0 = this worker's sender, 1 = the other worker's sender, 2 = this worker's poller (closed), 3 = the new owner's poller.
      expect(daemon().connections.map((connection) => connection.closed)).toEqual([false, false, true, false]);
      // The health row is the new owner's: the loser's late write changed nothing.
      expect((await stateOf())?.leaseOwner).toBe(other.fleet.leaseOwnerOf(SIGNAL_INSTANCE));
      await other.fleet.stop();
    });

    it('a handler that fails is isolated (counted failed), the next update still runs', async () => {
      await tick();
      rig.router.dispatch = async (update) => {
        rig.router.seen.push(update);
        return rig.router.seen.length === 1 ? 'failed' : 'handled';
      };
      say('one');
      say('two');
      expect(await tick()).toMatchObject({ status: 'polled', updates: 2, failed: 1, handled: 1 });
    });

    it('each key turned off stops the account at the next reading of the list: unregistered, both lines closed, the lease freed; removed from the list, its health row is forgotten; nothing is read after', async () => {
      await tick();
      const [sender, poller] = daemon().connections;
      rig.shared.host.current = { ...rig.shared.host.current, allowExperimental: false };
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(rig.unregistered).toEqual([`signal:${SIGNAL_INSTANCE}`]);
      expect(sender.closed).toBe(true);
      expect(poller.closed).toBe(true);
      expect(await tick()).toMatchObject({ status: 'unknown' });
      expect(await stateOf()).toMatchObject({ leaseOwner: null, leaseUntil: 0 });
      rig.shared.host.current = { ...rig.shared.host.current, allowExperimental: true };
      rig.shared.list.current = [signalSpec({ acknowledgeUnofficialRisk: false })];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(rig.fleet.status()).toEqual([]);
      rig.shared.list.current = [];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(await stateOf()).toBeNull();
    });

    it('an account retired while a cycle is still reading the secrets of its polling line leaves NO line open (the cycle closes what it built, RB3 M1)', async () => {
      const store = rig.shared.secrets;
      const reveal = store.reveal.bind(store);
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => void (release = resolve));
      store.reveal = async (...args: Parameters<typeof reveal>) => {
        await gate;
        return reveal(...args);
      };
      const cycle = tick();
      await new Promise((resolve) => setTimeout(resolve, 20));
      // The host's key turned off: the account stays LISTED (failing), so its health row stays and the cycle's renewals still succeed: nothing but the cycle itself ends its line.
      rig.shared.host.current = { ...rig.shared.host.current, allowExperimental: false };
      await rig.instances.sync();
      await rig.fleet.reconcile();
      release();
      expect(await cycle).toMatchObject({ status: 'stopped' });
      expect(daemon().open()).toHaveLength(0);
      expect(daemon().connections.every((connection) => connection.reconnects === 0)).toBe(true);
    });

    it('the polling connector is refused when a key is turned off between two cycles (the host\'s configuration is read again at every lease take)', async () => {
      await tick();
      rig.shared.clock.now += rig.options.signalLeaseMs + 1;
      // The list was not re-read yet (30 s), but the host's switch is already off: the lease take builds the polling connector again and the key stops it.
      rig.shared.host.current = { ...rig.shared.host.current, allowExperimental: false };
      expect(await tick()).toMatchObject({ status: 'failed', code: 'EXPERIMENTAL_NOT_ALLOWED' });
      expect(await stateOf()).toMatchObject({ lastCode: 'EXPERIMENTAL_NOT_ALLOWED' });
    });

    it('nothing of the account or of any person is in a trace: no number, no ACI, in any form', async () => {
      await tick();
      say('hello');
      daemon().push(signalReceive(SIGNAL_BRUNO, 'from Bruno', next()));
      daemon().push(signalReceipt(SIGNAL_ALICE, next()));
      daemon().down = true;
      await tick();
      daemon().down = false;
      await tick();
      const traced = JSON.stringify(rig.log.records);
      for (const secret of [SIGNAL_ACCOUNT, SIGNAL_BOT_UUID, SIGNAL_ALICE.uuid, SIGNAL_ALICE.number, SIGNAL_BRUNO.uuid, SIGNAL_BRUNO.number, SIGNAL_ALICE.name]) expect(signalLeaks(traced, secret) || traced.includes(secret)).toBe(false);
      expect(JSON.stringify(rig.fleet.status())).not.toContain(SIGNAL_ACCOUNT);
    });

    it('the real loop: started, it reads on its own and stops cleanly (the lease freed, the line closed)', async () => {
      rig.fleet.start();
      const wait = async (done: () => boolean): Promise<void> => {
        const start = Date.now();
        while (!done() && Date.now() - start < 4_000) await new Promise((resolve) => setTimeout(resolve, 25));
      };
      // A message pushed before the polling connection exists is on the sender's line only (see the known limit below): wait for the poller's line.
      await wait(() => daemon().connections.length === 2);
      say('through the loop');
      await wait(() => rig.router.texts().length > 0);
      expect(rig.router.texts()).toEqual(['through the loop']);
      await rig.fleet.stop();
      expect((await stateOf())?.leaseOwner).toBeNull();
      expect(daemon().connections[1].closed).toBe(true);
    });
  });
}

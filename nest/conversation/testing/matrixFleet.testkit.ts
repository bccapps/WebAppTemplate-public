/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The Matrix poll fleet (lot C9.4) on a real database, with the real connector and a fake homeserver on the loopback address: the same cases run on SQLite and
// on Postgres. One rig = one process; two rigs on one database and one homeserver = two workers. `allowPrivate: true` is the TEST SEAM (a loopback address
// and plain http are refused by every production default). Never imported by production code.

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import type { InstanceRoleService } from '../../common/services/InstanceRoleService';
import type { LocaleService } from '../../common/services/LocaleService';
import type { Connector, DeliveryResult, IngestedUpdate } from '../core/connectors/core/cjs';
import type { ConversationLinkService } from '../links/ConversationLinkService';
import type { ConversationDirectory } from '../ports';
import { DEFAULT_PARTICIPANT_RULE } from '../tickets/ticketPorts';
import { ConvConnectorStateEntity } from '../entities/ConvConnectorStateEntity';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { InboundInstances } from '../inbound/InboundInstances';
import type { WhatsAppWindows } from '../inbound/whatsappWindows';
import { resolveInboundOptions, type InboundInstanceSpec, type InboundRuntimeOptions, type MatrixInstanceSpec } from '../inbound/inboundOptions';
import { MATRIX_PRESS_RULE } from '../inbound/inboundConstants';
import { ConversationChannelDeliveries } from '../inbound/ConversationChannelDeliveries';
import { MatrixFleet, STALE_AFTER_BAD_REQUESTS, STALE_MIN_AGE_MS } from '../inbound/MatrixFleet';
import type { InboundUpdateContext, InboundUpdateRouter, InboundVerdict } from '../inbound/InboundUpdateRouter';
import { NotifyKeys } from '../notify/NotifyKeys';
import { ConnectorStateStore } from '../telegram/ConnectorStateStore';
import { MemoryLog, useTestKeyEnv, type HarnessDatabase, type OpenDatabase } from './conversationHarness';
import { FakeMatrixHomeserver, MATRIX_ALICE, MATRIX_BOT, MATRIX_ROOM } from './matrixHomeserver.testkit';
import { FakeSecretStore, openTelegramDatabase } from './telegramRig.testkit';

export const MATRIX_INSTANCE = MATRIX_BOT.slice(1);
const OTHER_ROOM = '!room2def:matrix.test';

/** What a rig shares with the other workers of the same account: the instance list, the secret store, the clock. */
export interface MatrixShared {
  list: { current: InboundInstanceSpec[] };
  secrets: FakeSecretStore;
  clock: { now: number };
}

/** An app handler's router: records what it was handed (and says `handled`), `onDispatch` runs inside each dispatch. */
export class RecordingRouter {
  readonly seen: IngestedUpdate[] = [];
  readonly contexts: InboundUpdateContext[] = [];
  onDispatch: ((update: IngestedUpdate) => Promise<void>) | null = null;

  contextFor(channel: string, connector: Connector, route: string, now: number): InboundUpdateContext {
    return { channel, instance: connector.instance, connector, route, now } as unknown as InboundUpdateContext;
  }

  async dispatch(update: IngestedUpdate, context: InboundUpdateContext): Promise<InboundVerdict> {
    this.seen.push(update);
    this.contexts.push(context);
    await this.onDispatch?.(update);
    return 'handled';
  }

  texts(): string[] {
    return this.seen.flatMap((update) => (update.type === 'inbound' && update.inbound.input.type === 'text' ? [update.inbound.input.text] : []));
  }
}

export interface MatrixRig {
  fleet: MatrixFleet;
  instances: InboundInstances;
  states: ConnectorStateStore;
  router: RecordingRouter;
  log: MemoryLog;
  registered: Connector[];
  unregistered: string[];
  options: InboundRuntimeOptions;
  shared: MatrixShared;
}

export const matrixSpec = (homeserver: FakeMatrixHomeserver, overrides: Partial<MatrixInstanceSpec> = {}): MatrixInstanceSpec => ({
  channel: 'matrix',
  instance: MATRIX_INSTANCE,
  homeserver: homeserver.url,
  accessToken: { ref: 'tok-1', ownerUserId: null },
  allowedServers: ['matrix.test'],
  allowPrivate: true,
  label: 'Hub bot',
  lang: 'fr',
  ...overrides,
});

/** One process of the module on `db` talking to `homeserver`; pass the first rig's `shared` for a second worker. */
export async function buildMatrixRig(db: OpenDatabase, homeserver: FakeMatrixHomeserver, shared?: MatrixShared): Promise<MatrixRig> {
  useTestKeyEnv();
  const secrets = shared?.secrets ?? new FakeSecretStore();
  if (shared === undefined) secrets.put('tok-1', null, homeserver.token, 'matrix.accessToken');
  const common: MatrixShared = shared ?? { list: { current: [matrixSpec(homeserver)] }, secrets, clock: { now: Date.now() } };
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
  const instances = new InboundInstances(new ConversationSecrets(secrets, log), connectors, new NotifyKeys(), options, http, http, http, log, { list: async () => common.list.current }, {} as unknown as WhatsAppWindows, locales);
  const states = new ConnectorStateStore(db.dataSource.getRepository(ConvConnectorStateEntity));
  const router = new RecordingRouter();
  const role = { isWorker: () => true } as unknown as InstanceRoleService;
  const fleet = new MatrixFleet(instances, states, router as unknown as InboundUpdateRouter, new ConversationKeyService(), options, { background: false }, log, role);
  fleet.clock = () => common.clock.now;
  await instances.start();
  await fleet.begin();
  return { fleet, instances, states, router, log, registered, unregistered, options, shared: common };
}

/** Deliveries to person 7 on the rig's account, with her direct room as her link; `sent` records every request that reached the registry. */
function deliveriesOf(rig: MatrixRig): { deliveries: ConversationChannelDeliveries; sent: string[] } {
  const sent: string[] = [];
  const connectors = { registry: { deliver: async (request: { key: string }): Promise<DeliveryResult> => (sent.push(request.key), { status: 'sent' }) } } as unknown as ConversationConnectors;
  // Her link as the module writes it: the room, her Matrix user id as the label, the keyed reference of that id (the delivery verifies the one against the other).
  const keys = new ConversationKeyService();
  const link = { instance: MATRIX_INSTANCE, address: MATRIX_ROOM, label: MATRIX_ALICE, senderRef: keys.refHasher().ref('matrix', MATRIX_ALICE) };
  const links = { linksOf: async () => [link] } as unknown as ConversationLinkService;
  const directory: ConversationDirectory = { isActive: async () => true, isAdmin: async () => false };
  const deliveries = new ConversationChannelDeliveries(rig.instances, links, connectors, directory, { participants: DEFAULT_PARTICIPANT_RULE }, rig.log, keys, rig.fleet);
  return { deliveries, sent };
}

export function describeMatrixFleet(name: string, database: () => HarnessDatabase): void {
  describe(`Matrix fleet on ${name}`, () => {
    let db: OpenDatabase;
    let homeserver: FakeMatrixHomeserver;
    let rig: MatrixRig;

    beforeEach(async () => {
      db = await openTelegramDatabase(database());
      homeserver = await FakeMatrixHomeserver.start();
      homeserver.directRoom(MATRIX_ROOM, MATRIX_ALICE);
      rig = await buildMatrixRig(db, homeserver);
    });
    afterEach(async () => {
      await rig.fleet.stop();
      await homeserver.stop();
      await db.close();
    });

    const stateOf = () => db.dataSource.getRepository(ConvConnectorStateEntity).findOne({ where: { channel: 'matrix', instance: MATRIX_INSTANCE } });
    const otherWorker = () => buildMatrixRig(db, homeserver, rig.shared);
    const tick = (target: MatrixRig = rig) => target.fleet.tick(MATRIX_INSTANCE);

    it('primes without history, then hands each message to the router in order with the sending connector; the resume token is stored at the start of the next poll', async () => {
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'before the bot looked');
      expect(await tick()).toMatchObject({ status: 'polled', updates: 0 });
      expect(homeserver.syncs).toEqual([null]);
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'one');
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'two');
      expect(await tick()).toMatchObject({ status: 'polled', updates: 2, handled: 2, failed: 0 });
      expect(rig.router.texts()).toEqual(['one', 'two']);
      // The context's connector is the REGISTERED one (what answers go through), never the polling one.
      expect(rig.router.contexts.every((context) => context.connector === rig.registered[0] && context.channel === 'matrix' && context.route === 'sync')).toBe(true);
      // Batch one was handed on when poll two began: the stored token is the one poll two resumed from, not the one after batch two (unhandled when it started).
      expect(await rig.states.tokenOf('matrix', MATRIX_INSTANCE)).toBe('s1');
      expect(await tick()).toMatchObject({ status: 'polled', updates: 0 });
      expect(await rig.states.tokenOf('matrix', MATRIX_INSTANCE)).toBe(`s${homeserver.position}`);
      expect(homeserver.syncs).toEqual([null, 's1', `s${homeserver.position}`]);
      expect(await stateOf()).toMatchObject({ leaseOwner: rig.fleet.leaseOwnerOf(MATRIX_INSTANCE), failures: 0, lastCode: null });
    });

    it('the bot\'s own messages come back in /sync: counted ignored, never traced one by one, never handed to the router', async () => {
      await tick();
      const [connector] = rig.registered;
      await connector.execute({ target: { address: MATRIX_ROOM }, key: 'own-1', plan: { markup: 'plain', chunks: ['from the hub'], buttons: [], fallbackReplies: [], attachments: [] }, buttons: [] });
      expect(homeserver.sentTo(MATRIX_ROOM)).toHaveLength(1);
      expect(await tick()).toMatchObject({ status: 'polled', updates: 1, handled: 0, ignored: 1 });
      expect(rig.router.seen).toHaveLength(0);
      expect(rig.log.of('conversation.channel.matrix.inbound').filter((trace) => String(trace.fields.code).includes('OWN_EVENT'))).toHaveLength(0);
    });

    it('a poll error never loses the token: the same batch comes back, the failure is reported by its code with a backoff', async () => {
      await tick();
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'kept');
      homeserver.failSyncWith = 500;
      const failed = await tick();
      expect(failed).toMatchObject({ status: 'failed', code: 'HOMESERVER_UNAVAILABLE' });
      expect(failed.delayMs).toBeGreaterThanOrEqual(5_000);
      expect(await stateOf()).toMatchObject({ failures: 1, lastCode: 'HOMESERVER_UNAVAILABLE' });
      expect(await rig.states.tokenOf('matrix', MATRIX_INSTANCE)).toBe('s0');
      expect(await tick()).toMatchObject({ status: 'polled', updates: 1, handled: 1 });
      expect(rig.router.texts()).toEqual(['kept']);
      expect(await stateOf()).toMatchObject({ failures: 0, lastCode: null });
    });

    it('two workers, one account: never both polling, round after round', async () => {
      const other = await otherWorker();
      for (let round = 0; round < 5; round += 1) {
        const outcomes = await Promise.all([tick(), tick(other)]);
        expect(outcomes.filter((outcome) => outcome.status === 'polled')).toHaveLength(1);
        expect(outcomes.filter((outcome) => outcome.status === 'elsewhere')).toHaveLength(1);
      }
      expect(homeserver.maxConcurrentSyncs).toBe(1);
      await other.fleet.stop();
    });

    it('a dead owner is replaced once its lease ran out; the new owner resumes from the TOKEN the old one stored (built when it took the lease, not before), and replays nothing handed on', async () => {
      const other = await otherWorker();
      await tick();
      // The standby built nothing yet and polls nothing while the owner lives.
      expect((await tick(other)).status).toBe('elsewhere');
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'handled by the first');
      await tick();
      await tick();
      const stored = await rig.states.tokenOf('matrix', MATRIX_INSTANCE);
      expect(stored).toBe(`s${homeserver.position}`);
      rig.shared.clock.now += rig.options.matrixLeaseMs + 1;
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'after the takeover');
      const takeover = await tick(other);
      expect(takeover).toMatchObject({ status: 'polled', updates: 1, handled: 1 });
      expect(homeserver.syncs.at(-1)).toBe(stored);
      expect(other.router.texts()).toEqual(['after the takeover']);
      expect((await stateOf())?.leaseOwner).toBe(other.fleet.leaseOwnerOf(MATRIX_INSTANCE));
      expect((await tick()).status).toBe('elsewhere');
      await other.fleet.stop();
    });

    it('a worker that loses its lease in the middle of a batch stops there, drops the rest and reports a violation (the new owner reads the batch again from the stored token)', async () => {
      const other = await otherWorker();
      await tick();
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'first');
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'second');
      let stolen = false;
      rig.router.onDispatch = async () => {
        if (stolen) return;
        stolen = true;
        rig.shared.clock.now += rig.options.matrixLeaseMs + 1;
        await tick(other);
      };
      const outcome = await tick();
      expect(outcome).toMatchObject({ status: 'lost', handled: 1 });
      expect(rig.router.texts()).toEqual(['first']);
      expect(other.router.texts()).toEqual(['first', 'second']);
      expect(rig.log.of('conversation.matrix.poll').filter((trace) => trace.outcome === 'violation')).toMatchObject([{ fields: { code: 'LEASE_LOST', instance: MATRIX_INSTANCE } }]);
      await other.fleet.stop();
    });

    it('a refused token is a violation and says TOKEN_INVALID; a token of ANOTHER account is refused before any /sync (the bot would read its own messages as a stranger\'s)', async () => {
      homeserver.whoami = '@someone-else:matrix.test';
      expect(await tick()).toMatchObject({ status: 'failed', code: 'ACCOUNT_MISMATCH' });
      expect(homeserver.syncs).toHaveLength(0);
      expect(await stateOf()).toMatchObject({ failures: 1, lastCode: 'ACCOUNT_MISMATCH' });
      homeserver.whoami = null;
      homeserver.refuseToken = true;
      expect(await tick()).toMatchObject({ status: 'failed', code: 'TOKEN_INVALID' });
      expect(homeserver.syncs).toHaveLength(0);
      expect(rig.log.of('conversation.matrix.poll').filter((trace) => trace.outcome === 'violation').map((trace) => trace.fields.code)).toEqual(['ACCOUNT_MISMATCH', 'TOKEN_INVALID']);
      homeserver.refuseToken = false;
      expect(await tick()).toMatchObject({ status: 'polled' });
      homeserver.refuseToken = true;
      expect(await tick()).toMatchObject({ status: 'failed', code: 'TOKEN_INVALID' });
      expect(homeserver.syncs).toHaveLength(1);
    });

    it('an account removed from the list stops (its lease freed, its token forgotten, its sender unregistered); one that only FAILS now keeps its token', async () => {
      await tick();
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'x');
      await tick();
      await tick();
      expect(await rig.states.tokenOf('matrix', MATRIX_INSTANCE)).not.toBeNull();
      // A changed spec whose secret the store refuses is still LISTED (status error): the loop stops, the token stays.
      rig.shared.list.current = [matrixSpec(homeserver, { accessToken: { ref: 'missing', ownerUserId: null } })];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(await rig.fleet.tick(MATRIX_INSTANCE)).toMatchObject({ status: 'unknown' });
      expect(await rig.states.tokenOf('matrix', MATRIX_INSTANCE)).not.toBeNull();
      expect((await stateOf())?.leaseOwner).toBeNull();
      // Gone from the list: forgotten.
      rig.shared.list.current = [];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(await stateOf()).toBeNull();
      expect(rig.unregistered).toContain(`matrix:${MATRIX_INSTANCE}`);
    });

    it('a replaced instance (a new token reference) starts a new loop: the old one stops at its next step and never polls again', async () => {
      await tick();
      const before = rig.fleet.leaseOwnerOf(MATRIX_INSTANCE);
      rig.shared.secrets.put('tok-2', null, homeserver.token, 'matrix.accessToken');
      rig.shared.list.current = [matrixSpec(homeserver, { accessToken: { ref: 'tok-2', ownerUserId: null } })];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      const after = rig.fleet.leaseOwnerOf(MATRIX_INSTANCE);
      expect(after).toBeDefined();
      expect(after).not.toBe(before);
      expect(await tick()).toMatchObject({ status: 'polled' });
      expect((await stateOf())?.leaseOwner).toBe(after);
    });

    it('the instance list is followed without a restart: an account added later starts, one added by another process\'s change appears at the next reading', async () => {
      rig.shared.list.current = [];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(rig.fleet.status()).toEqual([]);
      rig.shared.list.current = [matrixSpec(homeserver)];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(rig.fleet.status()).toMatchObject([{ instance: MATRIX_INSTANCE, owned: false, failures: 0 }]);
      expect(await tick()).toMatchObject({ status: 'polled' });
    });

    /** A rig whose account has handled a message and whose homeserver forgets every token from now on: each poll answers `400`. */
    const forgetful = async (): Promise<void> => {
      await tick();
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'a');
      await tick();
      await tick();
      expect(await rig.states.tokenOf('matrix', MATRIX_INSTANCE)).not.toBeNull();
      homeserver.forgetBefore = 10_000;
    };
    const badRequest = async () => expect(await tick()).toMatchObject({ status: 'failed', code: 'HTTP_400' });
    const hasToken = async () => (await rig.states.tokenOf('matrix', MATRIX_INSTANCE)) !== null;
    const resets = () => rig.log.of('conversation.matrix.poll').filter((trace) => trace.fields.code === 'SINCE_RESET');

    it('a token the homeserver forgot (400 again and again over the time floor) is dropped: the poll primes again, no history', async () => {
      await forgetful();
      await badRequest();
      rig.shared.clock.now += STALE_MIN_AGE_MS / 2;
      await badRequest();
      expect(await hasToken()).toBe(true);
      rig.shared.clock.now += STALE_MIN_AGE_MS / 2;
      await badRequest();
      expect(await hasToken()).toBe(false);
      expect(resets()).toMatchObject([{ fields: { instance: MATRIX_INSTANCE, failures: 3 } }]);
      homeserver.forgetBefore = 0;
      expect(await tick()).toMatchObject({ status: 'polled', updates: 0 });
      expect(homeserver.syncs.at(-1)).toBeNull();
    });

    it('three 400 in a row but within the time floor drop nothing (a proxy\'s maintenance page); the same run past the floor does', async () => {
      await forgetful();
      for (let attempt = 0; attempt < STALE_AFTER_BAD_REQUESTS + 2; attempt += 1) await badRequest();
      expect(await hasToken()).toBe(true);
      expect(resets()).toHaveLength(0);
      rig.shared.clock.now += STALE_MIN_AGE_MS;
      await badRequest();
      expect(await hasToken()).toBe(false);
      expect(resets()).toHaveLength(1);
    });

    it('a few 400 spread over more than the time floor drop nothing either: it takes the count AND the time', async () => {
      await forgetful();
      await badRequest();
      rig.shared.clock.now += STALE_MIN_AGE_MS * 2;
      await badRequest();
      expect(STALE_AFTER_BAD_REQUESTS).toBeGreaterThan(2);
      expect(await hasToken()).toBe(true);
      expect(resets()).toHaveLength(0);
    });

    it('a mixed failure sequence never counts: a timeout or a 5xx among the 400 ends the run, the next run starts its own clock', async () => {
      await forgetful();
      await badRequest();
      await badRequest();
      homeserver.failSyncWith = 502;
      expect(await tick()).toMatchObject({ status: 'failed', code: 'HOMESERVER_UNAVAILABLE' });
      rig.shared.clock.now += STALE_MIN_AGE_MS + 1;
      // The old run (two 400 long before) is over: this 400 is the first of a new one, and three of them in a row within the floor drop nothing.
      for (let attempt = 0; attempt < STALE_AFTER_BAD_REQUESTS; attempt += 1) await badRequest();
      expect(await hasToken()).toBe(true);
      expect(resets()).toHaveLength(0);
    });

    it('a success in between ends the run of 400 as well', async () => {
      await forgetful();
      await badRequest();
      await badRequest();
      homeserver.forgetBefore = 0;
      expect(await tick()).toMatchObject({ status: 'polled' });
      homeserver.forgetBefore = 10_000;
      rig.shared.clock.now += STALE_MIN_AGE_MS + 1;
      for (let attempt = 0; attempt < STALE_AFTER_BAD_REQUESTS; attempt += 1) await badRequest();
      expect(await hasToken()).toBe(true);
      expect(resets()).toHaveLength(0);
    });

    it('a poller kept across a failed stretch resumes from the token ANOTHER worker stored in between (its lease ran out, it takes it again): no replay of that worker\'s batches', async () => {
      const other = await otherWorker();
      await tick();
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'one');
      await tick();
      homeserver.failSyncWith = 502;
      expect(await tick()).toMatchObject({ status: 'failed' });
      // The lease runs out during the failing stretch (the backoff is longer than it): the standby takes the account, handles a batch and moves the token on.
      rig.shared.clock.now += rig.options.matrixLeaseMs + 1;
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'two');
      expect(await tick(other)).toMatchObject({ status: 'polled', handled: 1 });
      expect(await tick(other)).toMatchObject({ status: 'polled', updates: 0 });
      const moved = await rig.states.tokenOf('matrix', MATRIX_INSTANCE);
      expect(moved).toBe(`s${homeserver.position}`);
      // Its lease runs out in turn: the first worker takes the account again with the poller it kept, which would resume from before « two ».
      rig.shared.clock.now += rig.options.matrixLeaseMs + 1;
      expect(await tick()).toMatchObject({ status: 'polled', updates: 0 });
      expect(homeserver.syncs.at(-1)).toBe(moved);
      expect(rig.router.texts()).toEqual(['one']);
      expect(other.router.texts()).toEqual(['two']);
      await other.fleet.stop();
    });

    it('a send through an account whose last poll said « another account » or « token refused » is refused (a failure with its code, nothing reaches the connector) until a poll succeeds', async () => {
      const { deliveries, sent } = deliveriesOf(rig);
      expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'before', text: 'hi' })).toMatchObject({ status: 'sent', instance: MATRIX_INSTANCE });
      homeserver.whoami = '@someone-else:matrix.test';
      await tick();
      expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'wrong', text: 'hi' })).toEqual({ status: 'failed', failure: 'unauthorized', code: 'ACCOUNT_MISMATCH', instance: MATRIX_INSTANCE });
      expect(rig.log.of('conversation.channel.matrix.delivered').at(-1)).toMatchObject({ outcome: 'info', fields: { status: 'failed', code: 'ACCOUNT_MISMATCH', instance: MATRIX_INSTANCE } });
      homeserver.whoami = null;
      homeserver.refuseToken = true;
      await tick();
      expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'refused', text: 'hi' })).toMatchObject({ status: 'failed', code: 'TOKEN_INVALID' });
      // Corrected: the next successful poll clears the health, the send goes out again (and with the same key: the refusals reserved nothing).
      homeserver.refuseToken = false;
      await tick();
      expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'wrong', text: 'hi' })).toMatchObject({ status: 'sent' });
      expect(sent).toEqual(['before', 'wrong']);
    });

    it('a token REPLACED by another account\'s is caught when the instance is rebuilt (the sender checks its account, nothing is registered), and a corrected one lifts the old mismatch before any poll', async () => {
      const { deliveries, sent } = deliveriesOf(rig);
      homeserver.whoami = '@someone-else:matrix.test';
      await tick();
      expect(await rig.fleet.sendRefusal(MATRIX_INSTANCE)).toBe('ACCOUNT_MISMATCH');
      const registered = rig.registered.length;
      rig.shared.secrets.put('tok-2', null, homeserver.token, 'matrix.accessToken');
      rig.shared.list.current = [matrixSpec(homeserver, { accessToken: { ref: 'tok-2', ownerUserId: null } })];
      await rig.instances.sync();
      expect(rig.instances.status()).toEqual([{ channel: 'matrix', instance: MATRIX_INSTANCE, state: 'error', code: 'ACCOUNT_MISMATCH' }]);
      expect(rig.registered).toHaveLength(registered);
      expect(rig.log.of('conversation.channel.matrix.refused').at(-1)).toMatchObject({ fields: { code: 'INSTANCE_ACCOUNT_MISMATCH', instance: MATRIX_INSTANCE } });
      // The right account on a third reference: verified at the rebuild, the mismatch recorded by the poller before it belongs to the previous token.
      homeserver.whoami = null;
      rig.shared.secrets.put('tok-3', null, homeserver.token, 'matrix.accessToken');
      rig.shared.list.current = [matrixSpec(homeserver, { accessToken: { ref: 'tok-3', ownerUserId: null } })];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(rig.instances.get('matrix', MATRIX_INSTANCE)?.verifiedAt).toBeGreaterThan(0);
      // The account stayed listed all along the rebuild: its stored health (the previous token's) is still there, and it is the verification that lifts it.
      expect((await stateOf())?.lastCode).toBe('ACCOUNT_MISMATCH');
      expect(await rig.fleet.sendRefusal(MATRIX_INSTANCE)).toBeNull();
      expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'fixed', text: 'hi' })).toMatchObject({ status: 'sent' });
      expect(sent).toEqual(['fixed']);
      // A mismatch the poller finds AFTER that verification is a new fact.
      homeserver.whoami = '@someone-else:matrix.test';
      rig.shared.clock.now += 60_000;
      await tick();
      expect(await rig.fleet.sendRefusal(MATRIX_INSTANCE)).toBe('ACCOUNT_MISMATCH');
    });

    it('the first build of an instance and a rebuild on the SAME token reference make no call to the homeserver for the sender (the poller\'s health guards them)', async () => {
      expect(homeserver.whoamiCalls).toBe(0);
      rig.shared.list.current = [matrixSpec(homeserver, { label: 'Renamed' })];
      await rig.instances.sync();
      expect(rig.instances.get('matrix', MATRIX_INSTANCE)?.label).toBe('Renamed');
      expect(homeserver.whoamiCalls).toBe(0);
    });

    it('invitations: a direct room from an allowed server is joined, a room from another server is refused with the host\'s sentence as reason; only the owner of the lease cleans up', async () => {
      await tick();
      homeserver.invite('!welcome:matrix.test', MATRIX_ALICE);
      homeserver.invite('!intruder:evil.test', '@eve:evil.test');
      homeserver.invite('!group:matrix.test', MATRIX_ALICE, { direct: false });
      homeserver.invite('!crypto:matrix.test', MATRIX_ALICE, { encrypted: true });
      await tick();
      expect(homeserver.joined).toEqual(['!welcome:matrix.test']);
      expect(homeserver.left.map((left) => left.room).sort()).toEqual(['!crypto:matrix.test', '!group:matrix.test', '!intruder:evil.test']);
      const reasons = Object.fromEntries(homeserver.left.map((left) => [left.room, left.reason]));
      expect(reasons['!group:matrix.test']).toBe('fr:conversation_matrix_notDirect');
      expect(reasons['!crypto:matrix.test']).toBe('fr:conversation_matrix_encrypted');
    });

    it('a reply names the replied-to message by the connector\'s keyed reference of THAT room\'s event (what the delivery host stores for what it sent), and `!start <code>` is a command carrying the code', async () => {
      await tick();
      const [connector] = rig.registered;
      const sent = await connector.execute({ target: { address: MATRIX_ROOM }, key: 'r1', plan: { markup: 'plain', chunks: ['notified'], buttons: [], fallbackReplies: [], attachments: [] }, buttons: [] });
      const eventId = sent.sent?.[0] as string;
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'answer', { replyTo: eventId });
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, '!start CODE123');
      await tick();
      const keys = new ConversationKeyService();
      const answer = rig.router.seen.find((update) => update.type === 'inbound' && update.inbound.input.type === 'text');
      expect(answer).toMatchObject({ type: 'inbound', replyToRef: keys.refHasher().ref('matrix', MATRIX_PRESS_RULE.sentRawId(MATRIX_INSTANCE, MATRIX_ROOM, eventId)), reply: { address: MATRIX_ROOM } });
      const start = rig.router.seen.find((update) => update.type === 'inbound' && update.inbound.input.type === 'command');
      expect(start).toMatchObject({ inbound: { input: { type: 'command', name: 'start', args: ['CODE123'] } } });
    });

    it('a message from an account that is not the room\'s other member, in a room that grew, or in an encrypted room is never handed on', async () => {
      await tick();
      homeserver.rooms.set(OTHER_ROOM, { members: [MATRIX_BOT, MATRIX_ALICE, '@eve:matrix.test'], encrypted: false, joinRule: 'invite', history: 'shared' });
      homeserver.say(OTHER_ROOM, MATRIX_ALICE, 'in a group');
      homeserver.say(MATRIX_ROOM, '@eve:matrix.test', 'not the peer');
      const crypt = '!crypt:matrix.test';
      homeserver.directRoom(crypt, MATRIX_ALICE, true);
      homeserver.say(crypt, MATRIX_ALICE, 'secret');
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'fine');
      await tick();
      expect(rig.router.texts()).toEqual(['fine']);
    });

    it('a Matrix user id past the connector\'s 64-character label is handed on WITH her id as the label (restored from the poll\'s own event, matching the keyed reference); a short id keeps the connector\'s label; nothing is traced', async () => {
      await tick();
      const long = `@${'l'.repeat(120)}:matrix.test`;
      homeserver.directRoom(OTHER_ROOM, long);
      homeserver.say(OTHER_ROOM, long, 'from a long id');
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'from a short id');
      await tick();
      const keys = new ConversationKeyService();
      const labelled = (text: string) => rig.router.seen.find((update) => update.type === 'inbound' && update.inbound.input.type === 'text' && update.inbound.input.text === text);
      expect(labelled('from a long id')).toMatchObject({ senderLabel: long, inbound: { sender: { ref: keys.refHasher().ref('matrix', long) } } });
      expect(labelled('from a short id')).toMatchObject({ senderLabel: MATRIX_ALICE });
      expect(JSON.stringify(rig.log.records)).not.toContain('lllll');
    });

    it('nothing secret is traced, stored or reported: the access token appears in no log line, no state row, no status, and in no URL', async () => {
      await tick();
      homeserver.refuseToken = true;
      await tick();
      homeserver.refuseToken = false;
      await tick();
      const everything = JSON.stringify([rig.log.records, await stateOf(), rig.fleet.status(), rig.instances.status(), rig.instances.list('matrix').map((running) => ({ ...running, connector: running.connector.instance }))]);
      expect(everything).not.toContain(homeserver.token);
      expect(everything).not.toContain('FAKE');
      expect(homeserver.tokenLeaks).toEqual([]);
    });

    it('the real loop: started, it polls by itself and stops, freeing the lease', async () => {
      rig.fleet.start();
      await tick();
      homeserver.say(MATRIX_ROOM, MATRIX_ALICE, 'by the loop');
      const waitUntil = Date.now() + 8_000;
      while (rig.router.seen.length === 0 && Date.now() < waitUntil) await new Promise((resolve) => setTimeout(resolve, 50));
      expect(rig.router.texts()).toEqual(['by the loop']);
      await rig.fleet.stop();
      expect((await stateOf())?.leaseOwner).toBeNull();
    }, 15_000);

    it('the state store: the token is written by the lease owner only, kept to 512 visible characters, cleared by the owner only', async () => {
      const { states } = rig;
      await states.tryLease('matrix', 'm1:matrix.test', 'me', 1000, 5000);
      expect(await states.advanceToken('matrix', 'm1:matrix.test', 'intruder', 's5', 1000, 5000)).toBe(false);
      expect(await states.advanceToken('matrix', 'm1:matrix.test', 'me', 's5', 1000, 5000)).toBe(true);
      expect(await states.tokenOf('matrix', 'm1:matrix.test')).toBe('s5');
      for (const bad of ['', 'has blank', 'x'.repeat(513), 'é']) expect(await states.advanceToken('matrix', 'm1:matrix.test', 'me', bad, 1000, 5000)).toBe(false);
      expect(await states.clearToken('matrix', 'm1:matrix.test', 'intruder', 1000)).toBe(false);
      expect(await states.tokenOf('matrix', 'm1:matrix.test')).toBe('s5');
      expect(await states.clearToken('matrix', 'm1:matrix.test', 'me', 1000)).toBe(true);
      expect(await states.tokenOf('matrix', 'm1:matrix.test')).toBeNull();
      // A lease that ran out: the token can no longer be written by its old owner.
      expect(await states.advanceToken('matrix', 'm1:matrix.test', 'someone', 's6', 99_000, 5000)).toBe(false);
    });
  });
}

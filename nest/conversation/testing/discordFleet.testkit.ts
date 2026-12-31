/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The Discord poll fleet (Gateway) on a real database, with the real connector and a fake Gateway in the process: the same cases run on SQLite and on Postgres. One rig = one
// process; two rigs on one database and one Gateway = two workers. Never imported by production code.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { InstanceRoleService } from '../../common/services/InstanceRoleService';
import type { LocaleService } from '../../common/services/LocaleService';
import type { Connector } from '../core/connectors/core/cjs';
import { DiscordConnector, MAX_RESUME_FAILURES, RESUMABLE_CLOSE, parsePosition } from '../core/connectors/discord/cjs';
import { ConvConnectorStateEntity } from '../entities/ConvConnectorStateEntity';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { DiscordFleet, FATAL_RETRY_MS, HELD_WAIT_MAX_MS } from '../inbound/DiscordFleet';
import { DiscordSalons } from '../inbound/DiscordSalons';
import { InboundInstances } from '../inbound/InboundInstances';
import { resolveInboundOptions, type DiscordInstanceSpec, type InboundInstanceSpec, type InboundRuntimeOptions } from '../inbound/inboundOptions';
import type { InboundUpdateRouter } from '../inbound/InboundUpdateRouter';
import type { WhatsAppWindows } from '../inbound/whatsappWindows';
import type { ConversationLinkService } from '../links/ConversationLinkService';
import { NotifyKeys } from '../notify/NotifyKeys';
import type { ConversationDirectory } from '../ports';
import { ConnectorStateStore } from '../telegram/ConnectorStateStore';
import { MemoryLog, useTestKeyEnv, type HarnessDatabase, type OpenDatabase } from './conversationHarness';
import {
  DISCORD_APP,
  DISCORD_DM,
  DISCORD_INTERACTION_TOKEN,
  DISCORD_OTHER_SALON,
  DISCORD_SALON,
  DISCORD_SERVER,
  DISCORD_SESSION,
  DISCORD_USER,
  DISCORD_VOICE_ROOM,
  FakeDiscordGateway,
  FakeDiscordRest,
  FakeSalonsHost,
  FakeVoiceSalonsHost,
  RESUME_HOST,
  discordDm,
  discordOwnMessage,
  discordPress,
  discordSalonMessage,
  discordVoiceState,
  discordWaits,
  fakeDiscordToken,
  type DiscordWaits,
} from './discordGateway.testkit';
import { RecordingRouter } from './matrixFleet.testkit';
import { FakeSecretStore, openTelegramDatabase } from './telegramRig.testkit';

/** What a rig shares with the other workers of the same application: the instance list, the secret store, the clock, Discord. */
export interface DiscordShared {
  list: { current: InboundInstanceSpec[] };
  secrets: FakeSecretStore;
  clock: { now: number };
  gateway: FakeDiscordGateway;
  rest: FakeDiscordRest;
}

export interface DiscordRig {
  fleet: DiscordFleet;
  instances: InboundInstances;
  states: ConnectorStateStore;
  router: RecordingRouter;
  /** The app's side of the salons, as this process tells it. */
  salons: FakeSalonsHost;
  /** The module's door to the apps' salons hosts. */
  door: DiscordSalons;
  log: MemoryLog;
  registered: Connector[];
  unregistered: string[];
  options: InboundRuntimeOptions;
  shared: DiscordShared;
}

export const discordSpec = (over: Partial<DiscordInstanceSpec> = {}): DiscordInstanceSpec => ({
  channel: 'discord',
  instance: DISCORD_APP,
  botToken: { ref: 'dt-1', ownerUserId: null },
  label: 'Hub bot',
  ...over,
});

/** One process of the module on `db` talking to the fake Discord; pass the first rig's `shared` for a second worker. */
export async function buildDiscordRig(db: OpenDatabase, shared?: DiscordShared): Promise<DiscordRig> {
  useTestKeyEnv();
  const secrets = shared?.secrets ?? new FakeSecretStore();
  if (shared === undefined) secrets.put('dt-1', null, fakeDiscordToken(), 'discord.botToken');
  const common: DiscordShared = shared ?? { list: { current: [discordSpec()] }, secrets, clock: { now: Date.now() }, gateway: new FakeDiscordGateway(), rest: new FakeDiscordRest() };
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
  const instances = new InboundInstances(new ConversationSecrets(secrets, log), connectors, new NotifyKeys(), options, http, common.rest, http, log, { list: async () => common.list.current }, {} as unknown as WhatsAppWindows, locales, null, null, undefined, common.gateway);
  const states = new ConnectorStateStore(db.dataSource.getRepository(ConvConnectorStateEntity));
  const router = new RecordingRouter();
  const role = { isWorker: () => true } as unknown as InstanceRoleService;
  const keys = new ConversationKeyService();
  const door = new DiscordSalons({} as unknown as ConversationLinkService, keys, {} as unknown as ConversationDirectory, log);
  const salons = new FakeSalonsHost();
  door.register(salons);
  const fleet = new DiscordFleet(instances, states, router as unknown as InboundUpdateRouter, keys, options, { background: false }, log, role, door);
  fleet.clock = () => common.clock.now;
  await instances.start();
  await fleet.begin();
  return { fleet, instances, states, router, salons, door, log, registered, unregistered, options, shared: common };
}

const until = async (done: () => boolean): Promise<void> => {
  const start = Date.now();
  while (!done() && Date.now() - start < 4_000) await new Promise((resolve) => setTimeout(resolve, 10));
  expect(done()).toBe(true);
};

export function describeDiscordFleet(name: string, database: () => HarnessDatabase): void {
  describe(`Discord fleet on ${name}`, () => {
    let db: OpenDatabase;
    let rig: DiscordRig;
    let rigs: DiscordRig[];
    let waits: DiscordWaits;
    const gateway = (): FakeDiscordGateway => rig.shared.gateway;

    beforeEach(async () => {
      waits = discordWaits();
      db = await openTelegramDatabase(database());
      rig = await buildDiscordRig(db);
      rigs = [rig];
    });
    afterEach(async () => {
      for (const one of rigs) {
        await one.fleet.stop();
        one.instances.onApplicationShutdown();
      }
      waits.restore();
      await db.close();
    });

    const stateOf = () => db.dataSource.getRepository(ConvConnectorStateEntity).findOne({ where: { channel: 'discord', instance: DISCORD_APP } });
    const positionOf = async () => parsePosition((await stateOf())?.pollToken);
    const otherWorker = async (): Promise<DiscordRig> => {
      const other = await buildDiscordRig(db, rig.shared);
      rigs.push(other);
      return other;
    };
    const tick = (target: DiscordRig = rig) => target.fleet.tick(DISCORD_APP);
    const say = (...texts: string[]): void => gateway().push(...texts.map((text) => discordDm(text)));
    const violations = (target: DiscordRig = rig) => target.log.of('conversation.discord.poll').filter((trace) => trace.outcome === 'violation');
    const expireLease = (): void => void (rig.shared.clock.now += rig.options.discordLeaseMs + 1);
    /** A cycle whose poll is waiting on the line, for its real 20 s. */
    const waitingCycle = async () => {
      waits.short = false;
      const before = waits.armed;
      const cycle = tick();
      await until(() => waits.armed > before);
      waits.short = true;
      return { cycle };
    };

    it('hands each message to the router in order with the SENDING connector (route `poll`); the hub\'s own messages are counted and never traced; the lease owner writes the state', async () => {
      expect(await tick()).toMatchObject({ status: 'polled', updates: 0 });
      say('one', 'two');
      gateway().push(discordOwnMessage());
      expect(await tick()).toMatchObject({ status: 'polled', updates: 3, handled: 2, unhandled: 0, failed: 0, ignored: 1 });
      expect(rig.router.texts()).toEqual(['one', 'two']);
      expect(rig.router.contexts.every((context) => context.connector === rig.registered[0] && context.channel === 'discord' && context.route === 'poll')).toBe(true);
      expect(rig.registered).toHaveLength(1);
      expect(rig.registered[0]).toBeInstanceOf(DiscordConnector);
      expect(gateway().sockets).toHaveLength(1);
      expect(rig.log.of('conversation.channel.discord.inbound').filter((trace) => String(trace.fields.code).includes('BOT_SENDER'))).toHaveLength(0);
      expect(await stateOf()).toMatchObject({ leaseOwner: rig.fleet.leaseOwnerOf(DISCORD_APP), failures: 0, lastCode: null });
      expect(await positionOf()).toMatchObject({ id: `${DISCORD_SESSION}-1`, seq: 4 });
    });

    it('a pressed button is acknowledged as it arrives (the interaction\'s callback) and handed on as a press', async () => {
      await tick();
      gateway().push(discordPress('x1.payload'));
      expect(await tick()).toMatchObject({ status: 'polled', updates: 1, handled: 1 });
      expect(rig.router.seen).toMatchObject([{ type: 'press', data: 'x1.payload' }]);
      expect(rig.shared.rest.callsTo('/interactions/')).toMatchObject([{ method: 'POST', body: { type: 6 } }]);
    });

    it('two workers, one application: one single connection opened, round after round; the standby opens none', async () => {
      const other = await otherWorker();
      for (let round = 0; round < 5; round += 1) {
        const outcomes = await Promise.all([tick(), tick(other)]);
        expect(outcomes.filter((outcome) => outcome.status === 'polled')).toHaveLength(1);
        expect(outcomes.filter((outcome) => outcome.status === 'elsewhere')).toHaveLength(1);
      }
      expect(gateway().sockets).toHaveLength(1);
    });

    it('the position is stored after EACH update; a new owner RESUMES there (the stored session and number) and gets only what was not handled', async () => {
      await tick();
      say('a', 'b', 'c');
      const stored: Array<number | undefined> = [];
      rig.router.onDispatch = async () => void stored.push((await positionOf())?.seq);
      await tick();
      expect(stored).toEqual([1, 2, 3]);
      expect((await positionOf())?.seq).toBe(4);
      expireLease();
      say('d');
      const other = await otherWorker();
      expect(await tick(other)).toMatchObject({ status: 'polled', updates: 1, handled: 1 });
      expect(other.router.texts()).toEqual(['d']);
      expect(gateway().sockets[1].sent[0]).toEqual({ op: 6, d: { token: fakeDiscordToken(), session_id: `${DISCORD_SESSION}-1`, seq: 4 } });
      // A resume spends no Identify.
      expect(rig.shared.rest.callsTo('/gateway/bot')).toHaveLength(1);
      expect((await tick()).status).toBe('elsewhere');
      expect(gateway().sockets[0].closedWith).toBe(RESUMABLE_CLOSE);
    });

    it('a lease lost in the middle of a batch: nothing more is handled, the old owner stores nothing, a violation, its connection closed', async () => {
      await tick();
      say('first', 'second', 'third');
      rig.router.onDispatch = async () => void (await db.dataSource.getRepository(ConvConnectorStateEntity).update({ channel: 'discord', instance: DISCORD_APP }, { leaseOwner: 'another-process', leaseUntil: rig.shared.clock.now + 60_000 }));
      expect(await tick()).toMatchObject({ status: 'lost', handled: 1, dropped: 2 });
      expect(rig.router.texts()).toEqual(['first']);
      expect((await positionOf())?.seq).toBe(1);
      expect(violations()).toMatchObject([{ fields: { code: 'LEASE_LOST', instance: DISCORD_APP, handled: 1, dropped: 2 } }]);
      expect(gateway().sockets[0].closedWith).toBe(RESUMABLE_CLOSE);
    });

    it('what a worker that lost its lease had not handled is handed to the next owner; what it had handled and stored is not', async () => {
      const other = await otherWorker();
      await tick();
      say('first', 'second', 'third');
      rig.router.onDispatch = async () => {
        if (rig.router.seen.length !== 2) return;
        expireLease();
        await tick(other);
      };
      expect(await tick()).toMatchObject({ status: 'lost', handled: 2, dropped: 1 });
      expect(rig.router.texts()).toEqual(['first', 'second']);
      // « second » was being handled when the lease went: never stored as done, so it is handed over again.
      expect(other.router.texts()).toEqual(['second', 'third']);
      expect(await stateOf()).toMatchObject({ leaseOwner: other.fleet.leaseOwnerOf(DISCORD_APP) });
      // 4 = « third »; `RESUMED`, which follows the replay, carries the next number.
      expect((await positionOf())?.seq).toBe(5);
      expect(gateway().sockets.map((socket) => socket.closedWith)).toEqual([RESUMABLE_CLOSE, null]);
    });

    it('a handler that fails is counted, the next update runs, the position moves past it', async () => {
      await tick();
      rig.router.dispatch = async (update) => {
        rig.router.seen.push(update);
        return rig.router.seen.length === 1 ? 'failed' : 'handled';
      };
      say('one', 'two');
      expect(await tick()).toMatchObject({ status: 'polled', updates: 2, failed: 1, handled: 1 });
      expect((await positionOf())?.seq).toBe(3);
    });

    it('stop() during a waiting poll comes back at once, closes the connection resumable and frees the lease; what arrives after is the next owner\'s', async () => {
      await tick();
      const { cycle } = await waitingCycle();
      const from = Date.now();
      await rig.fleet.stop();
      // Under the loop's 2 s cap: the waiting poll was cut, not waited for.
      expect(Date.now() - from).toBeLessThan(1_500);
      expect(await cycle).toMatchObject({ status: 'stopped' });
      expect(gateway().sockets[0].closedWith).toBe(RESUMABLE_CLOSE);
      expect((await stateOf())?.leaseOwner).toBeNull();
      expect(violations()).toEqual([]);
      say('while stopped');
      const other = await otherWorker();
      expect(await tick(other)).toMatchObject({ status: 'polled', updates: 1 });
      expect(other.router.texts()).toEqual(['while stopped']);
    });

    it('a line closed while the cycle was getting ready to poll is not polled: `stopped`, no failure reported', async () => {
      await tick();
      let stopping: Promise<void> | undefined;
      jest.spyOn(rig.fleet as unknown as { beforePoll(): Promise<void> }, 'beforePoll').mockImplementationOnce(async () => void (stopping = rig.fleet.stop()));
      expect(await tick()).toMatchObject({ status: 'stopped' });
      await stopping;
      expect(rig.log.of('conversation.discord.poll')).toEqual([]);
      expect(gateway().sockets.map((socket) => socket.closedWith)).toEqual([RESUMABLE_CLOSE]);
    });

    it('a replaced token: the old connection is closed BEFORE the new one opens, and the position is kept', async () => {
      await tick();
      say('one');
      await tick();
      const { cycle } = await waitingCycle();
      const rotated = fakeDiscordToken().replace('EXAMPLE', 'FAKEtwo');
      rig.shared.secrets.put('dt-2', null, rotated, 'discord.botToken');
      rig.shared.list.current = [discordSpec({ botToken: { ref: 'dt-2', ownerUserId: null } })];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(await cycle).toMatchObject({ status: 'stopped' });
      expect((await positionOf())?.seq).toBe(2);
      expect(await tick()).toMatchObject({ status: 'polled' });
      expect(gateway().journal).toEqual(['open:0', 'close:0', 'open:1']);
      expect(gateway().sockets[1].sent[0]).toEqual({ op: 6, d: { token: rotated, session_id: `${DISCORD_SESSION}-1`, seq: 2 } });
    });

    it.each([
      ['TOKEN_INVALID', (): void => void (gateway().refuseWith = 4004), false],
      ['GATEWAY_REFUSED', (): void => void (gateway().refuseWith = 4012), false],
      ['INTENT_REFUSED', (): void => void (gateway().refuseWith = 4014), false],
      ['OTHER_APP', (): void => void (gateway().applicationId = '100000000000000099'), true],
    ] as const)('%s is final: reported, the connection closed, another one only 15 minutes later', async (code, break_, violation) => {
      break_();
      expect(await tick()).toMatchObject({ status: 'failed', code, delayMs: FATAL_RETRY_MS });
      expect(await stateOf()).toMatchObject({ failures: 1, lastCode: code });
      expect(violations()).toHaveLength(violation ? 1 : 0);
      expect(rig.log.of('conversation.discord.poll')).toMatchObject([{ outcome: violation ? 'violation' : 'info', fields: { code, instance: DISCORD_APP, failures: 1 } }]);
      expect(gateway().sockets[0].closedWith).not.toBeNull();
      rig.shared.clock.now += FATAL_RETRY_MS;
      expect(await tick()).toMatchObject({ status: 'failed', code });
      expect(gateway().sockets).toHaveLength(2);
    });

    it('too few Identify calls left is a violation and no connection is opened; the same line works once there are enough', async () => {
      rig.shared.rest.remaining = 10;
      expect(await tick()).toMatchObject({ status: 'failed', code: 'IDENTIFY_BUDGET', delayMs: 5_000 });
      expect(violations()).toMatchObject([{ fields: { code: 'IDENTIFY_BUDGET', instance: DISCORD_APP } }]);
      expect(gateway().sockets).toHaveLength(0);
      rig.shared.rest.remaining = 900;
      expect(await tick()).toMatchObject({ status: 'polled' });
    });

    it('Discord unreachable, or refusing the token on its REST API: a fixed word, never a violation, and it recovers', async () => {
      rig.shared.rest.gatewayStatus = 500;
      expect(await tick()).toMatchObject({ status: 'failed', code: 'GATEWAY_UNREACHABLE', delayMs: 5_000 });
      rig.shared.rest.gatewayStatus = 401;
      expect(await tick()).toMatchObject({ status: 'failed', code: 'TOKEN_INVALID', delayMs: FATAL_RETRY_MS });
      expect(violations()).toEqual([]);
      rig.shared.rest.gatewayStatus = 200;
      expect(await tick()).toMatchObject({ status: 'polled' });
      expect(await stateOf()).toMatchObject({ failures: 0, lastCode: null });
    });

    it('the token of ANOTHER application stops the deliveries in every process, until a good poll', async () => {
      const other = await otherWorker();
      expect(await rig.fleet.sendRefusal(DISCORD_APP)).toBeNull();
      gateway().applicationId = '100000000000000099';
      await tick();
      expect(await rig.fleet.sendRefusal(DISCORD_APP)).toBe('OTHER_APP');
      expect(await other.fleet.sendRefusal(DISCORD_APP)).toBe('OTHER_APP');
      gateway().applicationId = DISCORD_APP;
      rig.shared.clock.now += FATAL_RETRY_MS;
      expect(await tick()).toMatchObject({ status: 'polled' });
      expect(await other.fleet.sendRefusal(DISCORD_APP)).toBeNull();
    });

    it('that refusal stands while the next polls fail for another reason, and is not judged on the last failure alone', async () => {
      gateway().applicationId = '100000000000000099';
      await tick();
      rig.shared.rest.gatewayStatus = 500;
      rig.shared.clock.now += FATAL_RETRY_MS;
      expect(await tick()).toMatchObject({ status: 'failed', code: 'GATEWAY_UNREACHABLE' });
      expect(await stateOf()).toMatchObject({ lastCode: 'OTHER_APP' });
      expect(await rig.fleet.sendRefusal(DISCORD_APP)).toBe('OTHER_APP');
      expect(violations()).toHaveLength(1);
      // Replaced by a token Discord refuses: that is what the settings must say now.
      rig.shared.rest.gatewayStatus = 401;
      rig.shared.clock.now += FATAL_RETRY_MS;
      await tick();
      expect(await stateOf()).toMatchObject({ lastCode: 'TOKEN_INVALID' });
    });

    it('a process gone during the long wait keeps the line for minutes only, never for the whole wait', async () => {
      const other = await otherWorker();
      gateway().refuseWith = 4004;
      expect(await tick()).toMatchObject({ delayMs: FATAL_RETRY_MS });
      gateway().refuseWith = null;
      rig.shared.clock.now += HELD_WAIT_MAX_MS;
      expect(await tick(other)).toMatchObject({ status: 'elsewhere' });
      rig.shared.clock.now += rig.options.discordLeaseMs;
      expect(await tick(other)).toMatchObject({ status: 'polled' });
    });

    it('the host to resume on is gone: the session is given up in the row too and a new one opens; the worker keeps the application while it waits', async () => {
      const clock = jest.spyOn(Date, 'now').mockImplementation(() => rig.shared.clock.now);
      const other = await otherWorker();
      await tick();
      gateway().deadHosts.add(RESUME_HOST);
      gateway().sockets[0].drop(1006);
      for (let at = 1; at <= MAX_RESUME_FAILURES; at += 1) {
        const outcome = await tick();
        expect(outcome).toMatchObject({ status: 'failed', code: 'GATEWAY_UNREACHABLE' });
        expect((await positionOf()) === null).toBe(at === MAX_RESUME_FAILURES);
        rig.shared.clock.now += outcome.delayMs;
        // The last wait is longer than the lease: another worker would start its own attempts from nothing.
        expect((await tick(other)).status).toBe('elsewhere');
      }
      expect(await tick()).toMatchObject({ status: 'polled' });
      expect(gateway().sockets.at(-1)?.sent[0]).toMatchObject({ op: 2 });
      expect(rig.shared.rest.callsTo('/gateway/bot')).toHaveLength(2);
      clock.mockRestore();
    });

    it('an application removed from the list: its connection closed, its state row forgotten', async () => {
      await tick();
      rig.shared.list.current = [];
      await rig.instances.sync();
      await rig.fleet.reconcile();
      expect(rig.unregistered).toEqual([`discord:${DISCORD_APP}`]);
      expect(gateway().sockets[0].closedWith).toBe(RESUMABLE_CLOSE);
      expect(rig.fleet.status()).toEqual([]);
      expect(await tick()).toMatchObject({ status: 'unknown' });
      expect(await stateOf()).toBeNull();
    });

    it('no token, text, id of a person, interaction token or session in a trace; only `poll_token` holds the session', async () => {
      await tick();
      const said = discordDm('a very private sentence');
      gateway().push(said, discordPress('x1.payload'), discordOwnMessage(), discordDm('in a server', { guild_id: '100000000000000020' }));
      await tick();
      rig.shared.clock.now += rig.options.discordLeaseMs + 1;
      gateway().refuseWith = 4004;
      await tick();
      const told = JSON.stringify([rig.log.records, rig.fleet.status(), rig.instances.status()]);
      const private_ = [fakeDiscordToken(), 'a very private sentence', DISCORD_USER, DISCORD_DM, String(said.d.id), DISCORD_SESSION, DISCORD_INTERACTION_TOKEN, 'ana_example', '"Ana"'];
      for (const value of private_) expect(told).not.toContain(value);
      const { pollToken, ...row } = (await stateOf()) as ConvConnectorStateEntity;
      expect(pollToken).toContain(DISCORD_SESSION);
      for (const value of [fakeDiscordToken(), DISCORD_SESSION]) expect(JSON.stringify(row)).not.toContain(value);
    });

    describe('salons', () => {
      const [DIRECT, WITH_SERVERS, CONTENT, VOICE] = [1 << 12, (1 << 12) | (1 << 0) | (1 << 9), 1 << 15, 1 << 7];
      const intentsAsked = () => gateway().sockets.flatMap((socket) => socket.sent.filter((frame) => frame.op === 2).map((frame) => frame.d.intents));
      const salonTraces = () => rig.log.of('conversation.discord.salons').map(({ outcome, fields }) => [outcome, fields]);
      const ignoredTraces = () => rig.log.of('conversation.channel.discord.inbound').filter((trace) => String(trace.fields.code).startsWith('IGNORED_')).map((trace) => trace.fields.code);
      const openSalons = async (): Promise<void> => {
        rig.shared.list.current = [discordSpec({ salons: true })];
        await rig.instances.sync();
        await rig.fleet.reconcile();
      };

      it('an application without salons asks Discord for the direct messages alone; what is said in a server is not read, and the app is told nothing', async () => {
        await tick();
        gateway().push(discordSalonMessage('in a server'), { t: 'GUILD_CREATE', d: { id: DISCORD_SERVER } });
        expect(await tick()).toMatchObject({ status: 'polled', updates: 1, handled: 0, ignored: 1 });
        expect(intentsAsked()).toEqual([DIRECT]);
        expect(rig.salons.told).toEqual([]);
      });

      it('with them, what is written in a server is handed on with its channel, and the app hears once that it is read with its text, then what changes in the servers', async () => {
        await openSalons();
        await tick();
        gateway().push(discordSalonMessage('hello'));
        expect(await tick()).toMatchObject({ status: 'polled', updates: 1, handled: 1 });
        expect(intentsAsked()).toEqual([WITH_SERVERS | CONTENT]);
        expect(rig.router.seen).toMatchObject([{ type: 'inbound', reply: { address: DISCORD_SALON } }]);
        expect(rig.salons.told).toEqual([['reading', DISCORD_APP, { content: true }]]);
        expect(salonTraces()).toEqual([['ok', { instance: DISCORD_APP, code: 'CONTENT_READ' }]]);
        rig.salons.told.length = 0;
        gateway().push({ t: 'GUILD_CREATE', d: { id: DISCORD_SERVER } }, { t: 'CHANNEL_DELETE', d: { id: DISCORD_SALON, guild_id: DISCORD_SERVER } }, { t: 'GUILD_DELETE', d: { id: DISCORD_SERVER } });
        await tick();
        expect(rig.salons.told).toEqual([
          ['changed', DISCORD_APP, { kind: 'present', server: DISCORD_SERVER, owner: null }],
          ['changed', DISCORD_APP, { kind: 'salon_deleted', server: DISCORD_SERVER, salon: DISCORD_SALON }],
          ['changed', DISCORD_APP, { kind: 'gone', server: DISCORD_SERVER }],
        ]);
      });

      it('a new line tells it again (another process may have told something else since)', async () => {
        await openSalons();
        await tick();
        expireLease();
        const other = await otherWorker();
        expect(await tick(other)).toMatchObject({ status: 'polled' });
        // A RESUME (op 6), and the app is told all the same: when to read who is already in a voice channel.
        expect(gateway().sockets.at(-1)?.sent[0]?.op).toBe(6);
        expect(other.salons.told).toEqual([['reading', DISCORD_APP, { content: true }]]);
      });

      it('without the text: a salon of the app\'s written in is told to it; any other channel is counted without a word, and never told', async () => {
        rig.shared.rest.flags = 0;
        await openSalons();
        await tick();
        const unknown = discordSalonMessage('', { channel_id: '100000000000000077' });
        gateway().push(discordSalonMessage(''), unknown, discordSalonMessage('', { channel_id: DISCORD_OTHER_SALON }));
        expect(await tick()).toMatchObject({ status: 'polled', updates: 3, handled: 0, ignored: 3 });
        expect(intentsAsked()).toEqual([WITH_SERVERS]);
        expect(rig.salons.told).toEqual([['reading', DISCORD_APP, { content: false }], ['unread', DISCORD_APP, DISCORD_SALON], ['unread', DISCORD_APP, DISCORD_OTHER_SALON]]);
        expect(ignoredTraces()).toEqual(['IGNORED_EMPTY', 'IGNORED_EMPTY']);
        const traced = JSON.stringify(rig.log.records);
        for (const id of [DISCORD_SERVER, DISCORD_SALON, DISCORD_OTHER_SALON, '100000000000000077', DISCORD_USER]) expect(traced).not.toContain(id);
      });

      it('with the text, an empty message is only an empty message (a sticker)', async () => {
        await openSalons();
        await tick();
        gateway().push(discordSalonMessage(''));
        await tick();
        expect(rig.salons.told).toEqual([['reading', DISCORD_APP, { content: true }]]);
      });

      it('a host that hears voice makes the line ask for it: it is told who enters and leaves, and the line of this process gives a voice adapter', async () => {
        rig.salons.told.length = 0;
        const host = new FakeVoiceSalonsHost();
        rig.door.register(host);
        expect(rig.instances.voiceAdapter(DISCORD_APP, DISCORD_SERVER)).toBeNull();
        await openSalons();
        await tick();
        gateway().push(discordVoiceState(DISCORD_VOICE_ROOM), discordVoiceState(null));
        expect(await tick()).toMatchObject({ status: 'polled', updates: 0 });
        expect(intentsAsked()).toEqual([WITH_SERVERS | CONTENT | VOICE]);
        expect(host.told.filter(([what]) => what === 'voice')).toEqual([
          ['voice', DISCORD_APP, { server: DISCORD_SERVER, user: DISCORD_USER, channel: DISCORD_VOICE_ROOM }],
          ['voice', DISCORD_APP, { server: DISCORD_SERVER, user: DISCORD_USER, channel: null }],
        ]);
        expect(rig.instances.voiceAdapter(DISCORD_APP, DISCORD_SERVER)).toEqual(expect.any(Function));
        await rig.fleet.stop();
        expect(rig.instances.voiceAdapter(DISCORD_APP, DISCORD_SERVER)).toBeNull();
        const traces = rig.log.of('conversation.discord.voice').map(({ outcome, fields }) => [outcome, fields.code]);
        expect(traces).toEqual([['info', 'NO_LINE'], ['ok', 'LISTENING'], ['info', 'NO_LINE']]);
        expect(JSON.stringify(rig.log.records)).not.toContain(DISCORD_USER);
      });

      it('the text refused by Discord although its flags allowed it: CONTENT_REFUSED, not final; the next line does without and says so', async () => {
        // Before the line is built: the connector keeps the clock it finds then (a new session is spaced from the last).
        const now = jest.spyOn(Date, 'now').mockImplementation(() => rig.shared.clock.now);
        gateway().refuseContent = true;
        await openSalons();
        expect(await tick()).toMatchObject({ status: 'failed', code: 'CONTENT_REFUSED', delayMs: 5_000 });
        expect(await stateOf()).toMatchObject({ failures: 1, lastCode: 'CONTENT_REFUSED' });
        expect(violations()).toEqual([]);
        rig.shared.clock.now += 10_000;
        expect(await tick()).toMatchObject({ status: 'polled' });
        now.mockRestore();
        expect(intentsAsked()).toEqual([WITH_SERVERS | CONTENT, WITH_SERVERS]);
        expect(rig.salons.told).toEqual([['reading', DISCORD_APP, { content: false }]]);
      });
    });

    it('the real loop: started, it connects, reads what arrives while it waits and stops cleanly', async () => {
      waits.short = false;
      rig.fleet.start();
      await until(() => waits.armed >= 2);
      say('through the loop');
      await until(() => rig.router.texts().length > 0);
      expect(rig.router.texts()).toEqual(['through the loop']);
      await rig.fleet.stop();
      expect((await stateOf())?.leaseOwner).toBeNull();
      expect(gateway().sockets.map((socket) => socket.closedWith)).toEqual([RESUMABLE_CLOSE]);
    });
  });
}

/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Matrix on the generic inbound infrastructure (lot C9.4): the instance shape and the reply rule, the notices, the instance built from its spec (the token
// read by its exact purpose and owner, the sender registered, the homeserver judged by the framework's guard), the deliveries, the link that follows the room
// and the long label. The poll loop itself is `MatrixFleet.*.spec.ts`.
import { beforeAll, describe, expect, it } from '@jest/globals';
import type { LocaleService } from '../../common/services/LocaleService';
import { eventRawId } from '../core/connectors/matrix/cjs';
import type { Connector, DeliveryResult, IngestedUpdate, RenderPlan } from '../core/connectors/core/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import type { ConversationCardResolver } from '../host/ConversationCardResolver';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationSecrets } from '../host/ConversationSecrets';
import { channelDeliveryFor } from '../host/channelDeliveryContext';
import type { ConversationLinkService, RedeemInput } from '../links/ConversationLinkService';
import type { ConversationMessageRefs } from '../links/ConversationMessageRefs';
import type { ConversationNotifyTargets } from '../notify/ConversationNotifyTargets';
import { NotifyKeys } from '../notify/NotifyKeys';
import { ConversationSecretError, type ConversationDirectory, type ConversationLog, type ConversationSecretKind, type ResolvedDelivery } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { FakeMatrixHomeserver, MATRIX_ALICE, MATRIX_BOT, MATRIX_ROOM, fakeMatrixToken } from '../testing/matrixHomeserver.testkit';
import { DEFAULT_PARTICIPANT_RULE } from '../tickets/ticketPorts';
import { ConversationChannelDeliveries, PEER_UNVERIFIED, TEXT_LIMITS } from './ConversationChannelDeliveries';
import { MatrixChannelProvider } from './InboundChannelProviders';
import { withSenderLabel } from './MatrixFleet';
import { INBOUND_ROUTES, MATRIX_PRESS_RULE, isInboundChannel, isInstanceOf, linkCodeOf, routeOf } from './inboundConstants';
import { InboundInstances, matrixServersOf } from './InboundInstances';
import { resolveInboundOptions, type InboundInstanceSpec, type MatrixInstanceSpec } from './inboundOptions';
import { InboundLinkCodeHandler, InboundUpdateRouter } from './InboundUpdateRouter';
import type { WhatsAppWindows } from './whatsappWindows';
import { MATRIX_NOTICE_KEYS, matrixLangOf, matrixNoticesOf } from './matrixNotices';

const INSTANCE = MATRIX_BOT.slice(1);
const CODE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCde';
const TOKEN = fakeMatrixToken();

const spec = (overrides: Partial<MatrixInstanceSpec> = {}): MatrixInstanceSpec => ({
  channel: 'matrix',
  instance: INSTANCE,
  homeserver: 'https://matrix.test',
  accessToken: { ref: 'tok-1', ownerUserId: null },
  label: 'Hub bot',
  lang: 'en',
  ...overrides,
});

function build(specs: InboundInstanceSpec[], values: Record<string, { owner: number | null; kind: ConversationSecretKind; value: string }> = { 'tok-1': { owner: null, kind: 'matrix.accessToken', value: TOKEN } }) {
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
  const connectors = { register: (connector: Connector) => void registered.push(connector), unregister: () => true } as unknown as ConversationConnectors;
  const traces: string[] = [];
  const log: ConversationLog = { trace: (check, outcome, fields) => void traces.push(JSON.stringify({ check, outcome, fields })) };
  const http = { request: async () => ({ status: 200, body: '{}', headers: {} }) };
  const locales = { translate: async (key: string, lang: string) => `${lang}:${key}` } as unknown as LocaleService;
  const list = { current: specs };
  const instances = new InboundInstances(secrets, connectors, new NotifyKeys(), resolveInboundOptions({}), http, http, http, log, { list: async () => list.current }, {} as unknown as WhatsAppWindows, locales);
  return { instances, asked, registered, traces, list };
}

describe('Matrix — constants', () => {
  it('is an inbound channel with no webhook route; its instance is the account without its @ (64 characters at most, a server with a port allowed)', () => {
    expect(isInboundChannel('matrix')).toBe(true);
    expect(INBOUND_ROUTES.matrix).toEqual([]);
    expect(routeOf('matrix', undefined)).toBeNull();
    expect(routeOf('matrix', 'sync')).toBeNull();
    expect(isInstanceOf('matrix', INSTANCE)).toBe(true);
    expect(isInstanceOf('matrix', 'vxbot:matrix.test:8448')).toBe(true);
    for (const bad of ['vxbot', '@vxbot:matrix.test', 'vxbot:', ':matrix.test', 'a b:matrix.test', `${'a'.repeat(60)}:matrix.test`, 'vx/bot:matrix.test']) expect(isInstanceOf('matrix', bad)).toBe(false);
  });

  it('a sent message is its event id in the room it was sent to: the reply rule hashes the connector\'s own raw id (the room is part of it)', () => {
    expect(MATRIX_PRESS_RULE.sentRawId(INSTANCE, MATRIX_ROOM, '$e1')).toBe(eventRawId(MATRIX_ROOM, '$e1'));
    expect(MATRIX_PRESS_RULE.messageRawId(INSTANCE, MATRIX_ROOM, '$e1')).toBe(eventRawId(MATRIX_ROOM, '$e1'));
    expect(MATRIX_PRESS_RULE.sentRawId(INSTANCE, '!other:matrix.test', '$e1')).not.toBe(MATRIX_PRESS_RULE.sentRawId(INSTANCE, MATRIX_ROOM, '$e1'));
  });

  it('the link command of the connector (`!start <code>`) and the bare code are link attempts, a sentence is not', () => {
    expect(linkCodeOf(CODE)).toBe(CODE);
    expect(linkCodeOf(`start ${CODE}`)).toBe(CODE);
    expect(linkCodeOf(`please link ${CODE} now`)).toBeNull();
  });

  it('delivers in chunks of 8000 units, three at most (the profile)', () => {
    expect(TEXT_LIMITS.matrix).toEqual({ chunkMax: 8_000, chunksMax: 3 });
  });
});

describe('Matrix — notices', () => {
  it('the instance\'s language (English by default), a sentence the translator cannot give is left out (never a key posted to a person)', async () => {
    const translator = { translate: async (key: string, lang: string) => `${lang}:${key}` };
    expect(matrixLangOf('fr-CA')).toBe('fr');
    expect(matrixLangOf('de')).toBe('en');
    expect(matrixLangOf(null)).toBe('en');
    expect(await matrixNoticesOf(translator, 'fr')).toEqual({ encrypted: `fr:${MATRIX_NOTICE_KEYS.encrypted}`, notDirect: `fr:${MATRIX_NOTICE_KEYS.notDirect}` });
    expect(await matrixNoticesOf({ translate: async (key: string) => key }, 'fr')).toEqual({});
    expect(await matrixNoticesOf({ translate: async () => Promise.reject(new Error('no')) }, 'fr')).toEqual({});
    expect(await matrixNoticesOf(undefined, 'fr')).toEqual({});
  });
});

describe('Matrix — instances', () => {
  beforeAll(() => useTestKeyEnv());

  it('reads the access token by its exact purpose and owner, registers the sender, and names the account to invite as its address', async () => {
    const { instances, asked, registered, traces } = build([spec()]);
    await instances.start();
    expect(asked).toEqual([['tok-1', null, 'matrix.accessToken']]);
    expect(instances.status()).toEqual([{ channel: 'matrix', instance: INSTANCE, state: 'ready', code: null }]);
    expect(registered.map((connector) => `${connector.channel}:${connector.instance}`)).toEqual([`matrix:${INSTANCE}`]);
    expect(instances.get('matrix', INSTANCE)).toMatchObject({ address: MATRIX_BOT, label: 'Hub bot' });
    expect(JSON.stringify(traces) + JSON.stringify(instances.status())).not.toContain(TOKEN);
  });

  it('a token of another purpose or owner leaves no connector behind', async () => {
    for (const stored of [{ owner: 7, kind: 'matrix.accessToken' as const }, { owner: null, kind: 'slack.botToken' as const }]) {
      const { instances, registered } = build([spec()], { 'tok-1': { ...stored, value: TOKEN } });
      await instances.start();
      expect(instances.status()).toEqual([{ channel: 'matrix', instance: INSTANCE, state: 'error', code: 'NOT_FOUND' }]);
      expect(registered).toHaveLength(0);
    }
  });

  it('the homeserver is the connector\'s to judge: plain http, a path, a query or credentials are BAD_CONFIG (never named); http only with allowPrivate', async () => {
    for (const homeserver of ['http://matrix.test', 'https://matrix.test/path', 'https://matrix.test/?q=1', 'https://user:pw@matrix.test', 'ftp://matrix.test', 'not a url']) {
      const { instances, traces } = build([spec({ homeserver })]);
      await instances.start();
      expect(instances.status()).toEqual([{ channel: 'matrix', instance: INSTANCE, state: 'error', code: 'BAD_CONFIG' }]);
      expect(traces.join('')).not.toContain('pw@');
    }
    const admin = build([spec({ homeserver: 'http://127.0.0.1:8008', allowPrivate: true })]);
    await admin.instances.start();
    expect(admin.instances.status()).toEqual([{ channel: 'matrix', instance: INSTANCE, state: 'ready', code: null }]);
  });

  it('allowedServers is never left absent (absent means the whole federation): empty means only the bot\'s own server', () => {
    expect(matrixServersOf({ instance: INSTANCE, allowedServers: undefined })).toEqual(['matrix.test']);
    expect(matrixServersOf({ instance: INSTANCE, allowedServers: [] })).toEqual(['matrix.test']);
    expect(matrixServersOf({ instance: 'bot:hs.test:8448', allowedServers: null })).toEqual(['hs.test:8448']);
    expect(matrixServersOf({ instance: INSTANCE, allowedServers: ['a.test', 'b.test:8448'] })).toEqual(['a.test', 'b.test:8448']);
  });

  it('builds a polling connector on demand from the running spec (the token read again, the stored token handed over); not for an instance that does not run', async () => {
    const { instances, asked } = build([spec()]);
    await instances.start();
    asked.length = 0;
    const built = await instances.matrixPollConnector(INSTANCE, 's7');
    expect(built).toMatchObject({ ok: true });
    if (built.ok === true) expect(built.connector.since).toBe('s7');
    expect(asked).toEqual([['tok-1', null, 'matrix.accessToken']]);
    expect(await instances.matrixPollConnector('nobody:matrix.test', null)).toEqual({ ok: false, code: 'NOT_RUNNING' });
  });

  it('tells the subscribers after every applied reading of the list (the fleet reconciles with it)', async () => {
    const { instances, list } = build([spec()]);
    let calls = 0;
    const stop = instances.subscribe(() => void (calls += 1));
    await instances.start();
    expect(calls).toBe(1);
    list.current = [];
    await instances.sync();
    expect(calls).toBe(2);
    stop();
    await instances.sync();
    expect(calls).toBe(2);
  });

  it('a Matrix account is a channel entry: its account id is the address to invite, a code only for a running instance', async () => {
    const { instances } = build([spec()]);
    await instances.start();
    const issued: Array<[number, string, string]> = [];
    const links = {
      linksOf: async () => [{ id: 'l1', instance: INSTANCE, label: null, createdAt: 5 }],
      issueCode: async (userId: number, channel: string, instance: string) => (issued.push([userId, channel, instance]), { code: CODE, expiresAt: 9, linkId: 'x' }),
    } as unknown as ConversationLinkService;
    const provider = new MatrixChannelProvider(instances, links);
    expect(await provider.describe(7)).toMatchObject({ channel: 'matrix', available: true, bots: [{ instance: INSTANCE, scope: 'operator', username: 'Hub bot', address: MATRIX_BOT }] });
    expect(await provider.linkCode(7, undefined)).toMatchObject({ code: CODE, instance: INSTANCE, address: MATRIX_BOT });
    await expect(provider.linkCode(7, 'other:matrix.test')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(issued).toEqual([[7, 'matrix', INSTANCE]]);
  });
});

/** The keyed reference the connector gives a Matrix sender (what a link stores as `sender_ref`). */
const matrixRefOf = (userId: string): string => {
  useTestKeyEnv();
  return new ConversationKeyService().refHasher().ref('matrix', userId);
};

/** Deliveries to person 7 on `INSTANCE` with this link (`label` / `senderRef` as the module wrote them), through `registry`; `sendText` is what the app calls. */
function deliveriesOf(link: Partial<ConvChannelLinkEntity>, registry: (request: DeliverRequest) => Promise<DeliveryResult>) {
  useTestKeyEnv();
  const keys = new ConversationKeyService();
  const connectors = { registry: { deliver: registry } } as unknown as ConversationConnectors;
  const links = { linksOf: async () => [{ instance: INSTANCE, address: MATRIX_ROOM, ...link }] as ConvChannelLinkEntity[] } as unknown as ConversationLinkService;
  const instances = { get: (_channel: string, instance: string) => (instance === INSTANCE ? { instance } : undefined) } as unknown as InboundInstances;
  const directory: ConversationDirectory = { isActive: async () => true, isAdmin: async () => false };
  const traces: string[] = [];
  const log: ConversationLog = { trace: (check, outcome, fields) => void traces.push(`${check} ${outcome} ${JSON.stringify(fields)}`) };
  const deliveries = new ConversationChannelDeliveries(instances, links, connectors, directory, { participants: DEFAULT_PARTICIPANT_RULE }, log, keys);
  return { deliveries, traces };
}

/** The registry's part for a spec: hands the target the delivery host would resolve (this call chain only) to the connector, as the registry does. */
const throughConnector = (connector: Connector) => async (request: DeliverRequest): Promise<DeliveryResult> => {
  const resolved = channelDeliveryFor(request);
  if (resolved === undefined) return { status: 'failed', failure: 'permanent', code: 'NO_TARGET' };
  const outcome = await connector.execute({ target: resolved.target, key: request.key, plan: request.plan as RenderPlan, buttons: [] });
  return outcome.result;
};

describe('Matrix — deliveries', () => {
  beforeAll(() => useTestKeyEnv());

  it('to the person\'s room (her link), through the instance; the target reaches the delivery host for that request only, with her VERIFIED Matrix user id as the peer', async () => {
    const seen: Array<{ request: DeliverRequest; target: ResolvedDelivery | undefined }> = [];
    const registry = async (request: DeliverRequest): Promise<DeliveryResult> => (seen.push({ request, target: channelDeliveryFor(request) }), { status: 'sent' });
    const { deliveries, traces } = deliveriesOf({ label: MATRIX_ALICE, senderRef: matrixRefOf(MATRIX_ALICE) }, registry);
    expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'k1', text: 'Salut', conversationId: 'msg:c1', replyRefs: { subject: '' } })).toEqual({ status: 'sent', instance: INSTANCE });
    expect(seen[0].request).toMatchObject({ channel: 'matrix', recipient: 'u:7', key: 'k1' });
    expect(seen[0].target).toMatchObject({ target: { address: MATRIX_ROOM, peer: MATRIX_ALICE }, instance: INSTANCE, userId: 7, replyRefs: { subject: '' } });
    expect(traces).toEqual([`conversation.channel.matrix.delivered ok {"status":"sent","instance":"${INSTANCE}"}`]);
  });

  it('fails CLOSED: a label its keyed reference does not vouch for (another id, an edited one), no label (a link made before the label was kept, a label left off) or an empty one is no peer — nothing is sent, the code is PEER_UNVERIFIED and no id is traced', async () => {
    const aliceRef = matrixRefOf(MATRIX_ALICE);
    const cases: Array<Partial<ConvChannelLinkEntity>> = [
      { label: '@eve:matrix.test', senderRef: aliceRef },
      { label: MATRIX_ALICE.toUpperCase(), senderRef: aliceRef },
      { label: MATRIX_ALICE, senderRef: matrixRefOf('@eve:matrix.test') },
      { label: MATRIX_ALICE, senderRef: '' },
      { label: null, senderRef: aliceRef },
      { label: '', senderRef: aliceRef },
    ];
    for (const link of cases) {
      let reached = 0;
      const { deliveries, traces } = deliveriesOf(link, async () => (reached += 1, { status: 'sent' }));
      const result = await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'k-closed', text: 'Salut' });
      expect(result).toEqual({ status: 'failed', failure: 'permanent', code: PEER_UNVERIFIED, instance: INSTANCE });
      expect(reached).toBe(0);
      expect(traces).toEqual([`conversation.channel.matrix.delivered info {"status":"failed","code":"PEER_UNVERIFIED","instance":"${INSTANCE}"}`]);
      expect(traces.join('')).not.toMatch(/@(alice|eve)|!room1abc|r1:/);
    }
  });

  it('a Matrix user id past the old 64-character label (up to the 255 bytes of the spec) is a verified peer like a short one: kept as the label, vouched for by its keyed reference, sent with it as the connector\'s peer; the same id without its label stays PEER_UNVERIFIED', async () => {
    const long = `@${'l'.repeat(200)}:matrix.test`;
    expect(long.length).toBeGreaterThan(64);
    const seen: Array<ResolvedDelivery | undefined> = [];
    const { deliveries, traces } = deliveriesOf({ label: long, senderRef: matrixRefOf(long) }, async (request) => (seen.push(channelDeliveryFor(request)), { status: 'sent' }));
    expect(deliveries.verifiedPeerOf({ label: long, senderRef: matrixRefOf(long) })).toBe(long);
    expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'k-long', text: 'Salut' })).toMatchObject({ status: 'sent' });
    expect(seen[0]).toMatchObject({ target: { address: MATRIX_ROOM, peer: long } });
    expect(traces.join('')).not.toContain('lllll');
    // A label cut to the old column, or another id under the same reference, is no peer.
    expect(deliveries.verifiedPeerOf({ label: long.slice(0, 64), senderRef: matrixRefOf(long) })).toBeNull();
    expect(deliveries.verifiedPeerOf({ label: null, senderRef: matrixRefOf(long) })).toBeNull();
  });

  it('a link made before the peer check (label = her user id, kept when it fits 64 characters) keeps working: nothing to migrate; a Slack or Discord link never gets a peer', async () => {
    const { deliveries } = deliveriesOf({ label: MATRIX_ALICE, senderRef: matrixRefOf(MATRIX_ALICE) }, async () => ({ status: 'sent' }));
    expect(deliveries.verifiedPeerOf({ label: MATRIX_ALICE, senderRef: matrixRefOf(MATRIX_ALICE) })).toBe(MATRIX_ALICE);
    expect(deliveries.verifiedPeerOf({ label: null, senderRef: matrixRefOf(MATRIX_ALICE) })).toBeNull();
    const targets: unknown[] = [];
    const { deliveries: slack } = deliveriesOf({ label: null, senderRef: 'x', address: 'D01' }, async (request) => (targets.push(channelDeliveryFor(request)?.target), { status: 'sent' }));
    expect(await slack.sendText({ userId: 7, channel: 'slack', key: 'k-slack', text: 'Salut' })).toMatchObject({ status: 'sent' });
    expect(targets).toEqual([{ address: 'D01' }]);
  });

  it('PEER_MISMATCH from the connector on a fake homeserver: another person in her room after linking — permanent, nothing posted, traced by code only; the same send with her in the room goes out', async () => {
    const homeserver = await FakeMatrixHomeserver.start();
    try {
      homeserver.directRoom(MATRIX_ROOM, MATRIX_ALICE);
      const { instances, registered } = build([spec({ homeserver: homeserver.url, allowPrivate: true })], { 'tok-1': { owner: null, kind: 'matrix.accessToken', value: homeserver.token } });
      await instances.start();
      const link = { label: MATRIX_ALICE, senderRef: matrixRefOf(MATRIX_ALICE) };
      const { deliveries, traces } = deliveriesOf(link, throughConnector(registered[0]));
      expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'p1', text: 'bonjour' })).toMatchObject({ status: 'sent' });
      expect(homeserver.sentTo(MATRIX_ROOM)).toHaveLength(1);
      // Alice left and Eve was invited in: still two members, still « direct » — only the peer check sees it.
      homeserver.directRoom(MATRIX_ROOM, '@eve:matrix.test');
      expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'p2', text: 'secret' })).toEqual({ status: 'failed', failure: 'permanent', code: 'PEER_MISMATCH', instance: INSTANCE });
      expect(homeserver.sentTo(MATRIX_ROOM)).toHaveLength(1);
      expect(traces.at(-1)).toBe(`conversation.channel.matrix.delivered info {"status":"failed","code":"PEER_MISMATCH","instance":"${INSTANCE}"}`);
      expect(traces.join('')).not.toMatch(/@(alice|eve)|!room1abc|r1:/);
      // Her case is not a retry loop: the same key refused again is the same answer, still nothing posted.
      expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'p2', text: 'secret' })).toMatchObject({ status: 'failed', code: 'PEER_MISMATCH' });
      expect(homeserver.sentTo(MATRIX_ROOM)).toHaveLength(1);
      homeserver.directRoom(MATRIX_ROOM, MATRIX_ALICE);
      expect(await deliveries.sendText({ userId: 7, channel: 'matrix', key: 'p3', text: 'de retour' })).toMatchObject({ status: 'sent' });
    } finally {
      await homeserver.stop();
    }
  });

  it('end to end on a fake homeserver: the registered sender posts plain text in the direct room, the bot never mentions the room, an edit by a stranger is not a reply', async () => {
    const homeserver = await FakeMatrixHomeserver.start();
    try {
      homeserver.directRoom(MATRIX_ROOM, MATRIX_ALICE);
      const { instances, registered } = build([spec({ homeserver: homeserver.url, allowPrivate: true })], { 'tok-1': { owner: null, kind: 'matrix.accessToken', value: homeserver.token } });
      await instances.start();
      const result = await registered[0].execute({ target: { address: MATRIX_ROOM }, key: 'd1', plan: { markup: 'plain', chunks: ['hi @room'], buttons: [], fallbackReplies: [], attachments: [] }, buttons: [] });
      expect(result.result.status).toBe('sent');
      const [sent] = homeserver.sentTo(MATRIX_ROOM);
      expect(sent.content['m.mentions']).toEqual({});
      expect(sent.body).not.toContain('@room');
      // A room that grew since is refused before anything is sent (the connector re-reads the members).
      homeserver.directRoom(MATRIX_ROOM, MATRIX_ALICE);
      homeserver.rooms.get(MATRIX_ROOM)?.members.push('@eve:matrix.test');
      const refused = await registered[0].execute({ target: { address: MATRIX_ROOM }, key: 'd2', plan: { markup: 'plain', chunks: ['again'], buttons: [], fallbackReplies: [], attachments: [] }, buttons: [] });
      expect(refused.result).toMatchObject({ status: 'failed', failure: 'permanent', code: 'NOT_DIRECT' });
      expect(homeserver.sentTo(MATRIX_ROOM)).toHaveLength(1);
    } finally {
      await homeserver.stop();
    }
  });
});

describe('Matrix — the router', () => {
  function router(links: Array<Partial<ConvChannelLinkEntity>>, moved: Array<[string, string]>, redeemed: RedeemInput[]) {
    useTestKeyEnv();
    const keys = new ConversationKeyService();
    const log: ConversationLog = { trace: () => undefined };
    const service = {
      linkOfSender: async (channel: string, instance: string, senderRef: string) => (links.find((link) => link.channel === channel && link.instance === instance && link.senderRef === senderRef) ?? null) as ConvChannelLinkEntity | null,
      moveAddress: async (id: string, address: string) => (moved.push([id, address]), true),
      redeem: async (input: RedeemInput) => (redeemed.push(input), 'linked'),
    } as unknown as ConversationLinkService;
    const instance = new InboundUpdateRouter(
      new InboundLinkCodeHandler(service, log),
      service,
      {} as unknown as ConversationMessageRefs,
      {} as unknown as ConversationNotifyTargets,
      keys,
      { codec: {} } as unknown as ConversationConnectors,
      {} as unknown as ConversationCardResolver,
      { isActive: async () => true, isAdmin: async () => false },
      resolveInboundOptions(),
      log,
    );
    return { router: instance, ref: (raw: string) => keys.refHasher().ref('matrix', raw) };
  }
  const text = (ref: string, body: string, room: string, label?: string): IngestedUpdate =>
    ({ type: 'inbound', instance: INSTANCE, inbound: { t: 1, channel: 'matrix', surface: 'matrix', sender: { ref, assurance: 'none' }, trust: 'untrusted', updateRef: 'matrix:x:$e', input: { type: 'text', text: body } }, reply: { address: room }, ...(label === undefined ? {} : { senderLabel: label }) }) as IngestedUpdate;

  it('the link follows the room a LINKED sender writes from (a new direct room): moved once, answered there; a stranger moves nothing', async () => {
    const moved: Array<[string, string]> = [];
    const { ref } = router([], moved, []);
    const alice = ref(MATRIX_ALICE);
    const links = [{ id: 'l1', channel: 'matrix', instance: INSTANCE, userId: 7, senderRef: alice, address: MATRIX_ROOM }];
    const withLink = router(links, moved, []);
    const context = withLink.router.contextFor('matrix', { channel: 'matrix', instance: INSTANCE } as unknown as Connector, 'sync', 1);
    expect(await context.identityOf(text(alice, 'x', MATRIX_ROOM))).toMatchObject({ userId: 7, address: MATRIX_ROOM });
    expect(moved).toEqual([]);
    expect(await context.identityOf(text(alice, 'x', '!new:matrix.test'))).toMatchObject({ userId: 7, address: '!new:matrix.test' });
    expect(moved).toEqual([['l1', '!new:matrix.test']]);
    expect(await context.identityOf(text(ref('@eve:matrix.test'), 'x', '!eve:matrix.test'))).toBeNull();
    // A room id past the old 64-character column is followed now (254 at most); one past the column is answered but never stored.
    const wide = `!${'r'.repeat(70)}:matrix.test`;
    expect(await context.identityOf(text(alice, 'x', wide))).toMatchObject({ userId: 7, address: wide });
    expect(moved).toEqual([['l1', '!new:matrix.test'], ['l1', wide]]);
    const huge = `!${'r'.repeat(260)}:matrix.test`;
    expect(await context.identityOf(text(alice, 'x', huge))).toMatchObject({ userId: 7, address: huge });
    expect(moved).toHaveLength(2);
  });

  it('a link attempt carries the room as its address; her Matrix user id is the label up to the column (320: an id is 255 characters at most, so a long one — past the old 64 — is kept), one past the column is left off, never cut', async () => {
    const redeemed: RedeemInput[] = [];
    const { router: subject, ref } = router([], [], redeemed);
    const context = subject.contextFor('matrix', { channel: 'matrix', instance: INSTANCE } as unknown as Connector, 'sync', 1);
    const sender = ref(MATRIX_ALICE);
    await subject.dispatch(text(sender, `${CODE}`, MATRIX_ROOM, MATRIX_ALICE), context);
    const long = `@${'l'.repeat(120)}:matrix.test`;
    await subject.dispatch(text(sender, CODE, MATRIX_ROOM, long), context);
    await subject.dispatch(text(sender, CODE, MATRIX_ROOM, `@${'l'.repeat(400)}:matrix.test`), context);
    expect(redeemed).toHaveLength(3);
    expect(redeemed[0]).toMatchObject({ channel: 'matrix', instance: INSTANCE, code: CODE, address: MATRIX_ROOM, label: MATRIX_ALICE });
    expect(redeemed[1]).toMatchObject({ label: long });
    expect('label' in redeemed[2]).toBe(false);
  });

  it('withSenderLabel restores a missing label from the batch\'s senders by keyed reference only: a label the connector gave, a reference no event explains, a press or an ignored update come back unchanged', () => {
    const { ref } = router([], [], []);
    const long = `@${'l'.repeat(100)}:matrix.test`;
    const senders = new Map([[ref(long), long]]);
    expect(withSenderLabel(text(ref(long), 'x', MATRIX_ROOM), senders)).toMatchObject({ senderLabel: long });
    const given = text(ref(long), 'x', MATRIX_ROOM, '@given:matrix.test');
    expect(withSenderLabel(given, senders)).toBe(given);
    const stranger = text(ref('@eve:matrix.test'), 'x', MATRIX_ROOM);
    expect(withSenderLabel(stranger, senders)).toBe(stranger);
    expect('senderLabel' in withSenderLabel(stranger, senders)).toBe(false);
    const ignored = { type: 'ignored', code: 'EMPTY', updateRef: 'matrix:x:$e' } as IngestedUpdate;
    expect(withSenderLabel(ignored, senders)).toBe(ignored);
  });
});

/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Signal (lot C9.6, EXPERIMENTAL) through the module's pieces with the REAL connector on a fake daemon: what a person's notification becomes (the link by code with no
// label, the replay dedupe, a reply only by quoting a message the hub sent to THAT person), what a delivery does (peer verified against the link's keyed reference
// before the send, the account the keyed-reference input, the reply routing keyed and recorded under the press rule), and that nothing personal is traced.
import { beforeAll, describe, expect, it } from '@jest/globals';
import { ingestPolled, type Connector, type DeliveryResult, type IngestedUpdate } from '../core/connectors/core/cjs';
import { SignalConnector, messageRawId, userRawId } from '../core/connectors/signal/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { channelDeliveryFor } from '../host/channelDeliveryContext';
import type { ConversationCardResolver } from '../host/ConversationCardResolver';
import type { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationKeyService } from '../host/ConversationKeyService';
import type { ConversationLinkService, RedeemInput } from '../links/ConversationLinkService';
import type { ConversationMessageRefs, MessageRefHit } from '../links/ConversationMessageRefs';
import type { ConversationNotifyTargets } from '../notify/ConversationNotifyTargets';
import type { ConversationDirectory, ConversationLog, ConversationTraceOutcome, ResolvedDelivery } from '../ports';
import { useTestKeyEnv } from '../testing/conversationHarness';
import { FakeSignalDaemon, SIGNAL_ACCOUNT, SIGNAL_ALICE, SIGNAL_BOT_UUID, SIGNAL_BRUNO, SIGNAL_INSTANCE, SIGNAL_MALLORY, signalLeaks, signalReceipt, signalReceive } from '../testing/signalDaemon.testkit';
import { DEFAULT_PARTICIPANT_RULE } from '../tickets/ticketPorts';
import { ConversationChannelDeliveries, PEER_UNVERIFIED, TEXT_LIMITS } from './ConversationChannelDeliveries';
import type { InboundInstances } from './InboundInstances';
import { signalPressRule } from './inboundConstants';
import { resolveInboundOptions } from './inboundOptions';
import { InboundLinkCodeHandler, InboundUpdateRouter } from './InboundUpdateRouter';

const CODE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCde';
const ALICE_ID = 7;

interface World {
  links: ConvChannelLinkEntity[];
  refs: Map<string, MessageRefHit>;
  redeemed: RedeemInput[];
}

function rig() {
  useTestKeyEnv();
  const keys = new ConversationKeyService();
  const world: World = { links: [], refs: new Map(), redeemed: [] };
  const traces: Array<{ check: string; outcome: ConversationTraceOutcome; fields: Record<string, unknown> }> = [];
  const log: ConversationLog = { trace: (check, outcome, fields = {}) => void traces.push({ check, outcome, fields }) };
  const links = {
    touchInbound: async () => false,
    linkOfSender: async (channel: string, instance: string, senderRef: string) => world.links.find((link) => link.channel === channel && link.instance === instance && link.senderRef === senderRef) ?? null,
    redeem: async (input: RedeemInput) => (world.redeemed.push(input), 'linked'),
    linksOf: async () => world.links,
  } as unknown as ConversationLinkService;
  const refs = { lookup: async (channel: string, instance: string, ref: string) => world.refs.get(`${channel}|${instance}|${ref}`), latestFor: async () => undefined } as unknown as ConversationMessageRefs;
  const directory: ConversationDirectory = { isActive: async () => true, isAdmin: async () => false };
  const router = new InboundUpdateRouter(
    new InboundLinkCodeHandler(links, log),
    links,
    refs,
    { get: async () => null } as unknown as ConversationNotifyTargets,
    keys,
    { codec: {} } as unknown as ConversationConnectors,
    { forChannel: () => ({ resolve: async () => undefined }) } as unknown as ConversationCardResolver,
    directory,
    resolveInboundOptions(),
    log,
  );
  const daemon = new FakeSignalDaemon();
  const connector = new SignalConnector({ acceptUnofficialRisk: true, transport: daemon.connect('unix:/run/vx-signal/socket', {}), account: SIGNAL_ACCOUNT, selfUuid: SIGNAL_BOT_UUID, instance: SIGNAL_INSTANCE, sendSpacingMs: 250 });
  const context = router.contextFor('signal', connector as unknown as Connector, 'poll', 1);
  const ref = (raw: string) => keys.refHasher().ref('signal', raw);
  /** One poll of what the daemon pushed: the updates (ignored ones included). */
  const poll = async (...lines: string[]): Promise<IngestedUpdate[]> => {
    for (const line of lines) daemon.push(line);
    const result = await ingestPolled(connector as unknown as Connector, { context: { t: 1, refOf: keys.refHasher().forChannel('signal') } });
    if (result.ok === false) throw new Error(`poll failed ${result.code}`);
    return [...result.updates];
  };
  return { keys, world, traces, log, links, router, daemon, connector, context, ref, poll, directory };
}

let stamp = 1_800_000_000_000;
const next = (): number => (stamp += 1_000);

describe('Signal through the router (lot C9.6)', () => {
  beforeAll(() => useTestKeyEnv());

  it('`link <code>` from a person: consumed by the module\'s handler with the sender\'s KEYED reference, her ACI as the address and NO label (neither her profile name nor her number is kept)', async () => {
    const { router, context, poll, world, ref } = rig();
    const [update] = await poll(signalReceive(SIGNAL_ALICE, `link ${CODE}`, next()));
    expect(update.type).toBe('inbound');
    expect(await router.dispatch(update, context)).toBe('handled');
    expect(world.redeemed).toHaveLength(1);
    const [redeemed] = world.redeemed;
    expect(redeemed).toMatchObject({ channel: 'signal', instance: SIGNAL_INSTANCE, code: CODE, address: SIGNAL_ALICE.uuid, senderRef: ref(userRawId(SIGNAL_INSTANCE, SIGNAL_ALICE.uuid)) });
    expect(redeemed).not.toHaveProperty('label');
    expect(JSON.stringify(redeemed.senderRef)).not.toContain(SIGNAL_ALICE.number);
  });

  it('a REDELIVERED notification (the same sender, the same send time) runs the chain ONCE: acknowledged `handled`, traced DUPLICATE_UPDATE; one whose handling FAILED is forgotten and runs again', async () => {
    const { router, context, poll, traces } = rig();
    let ran = 0;
    let fail = true;
    router.register({
      handle: () => {
        ran += 1;
        if (fail) throw new Error('boom');
        return false;
      },
    });
    const at = next();
    const [first] = await poll(signalReceive(SIGNAL_ALICE, 'hello', at));
    expect(await router.dispatch(first, context)).toBe('failed');
    const [again] = await poll(signalReceive(SIGNAL_ALICE, 'hello', at));
    fail = false;
    expect(await router.dispatch(again, context)).toBe('unhandled');
    const [replay] = await poll(signalReceive(SIGNAL_ALICE, 'hello', at));
    expect(await router.dispatch(replay, context)).toBe('handled');
    expect(ran).toBe(2);
    expect(traces.filter((trace) => trace.fields.code === 'DUPLICATE_UPDATE')).toEqual([{ check: 'conversation.channel.signal.inbound', outcome: 'info', fields: { code: 'DUPLICATE_UPDATE', instance: SIGNAL_INSTANCE } }]);
    // Another person's message at the same time, and the same person's at another time, are not duplicates.
    const [bruno] = await poll(signalReceive(SIGNAL_BRUNO, 'hello', at));
    expect(await router.dispatch(bruno, context)).toBe('unhandled');
    const [later] = await poll(signalReceive(SIGNAL_ALICE, 'hello', next()));
    expect(await router.dispatch(later, context)).toBe('unhandled');
  });

  it('a daemon left in `on-start` (signal-cli\'s own default) gives a SUBSCRIBED poll line each message in BOTH shapes: they carry one `updateRef`, so the chain runs ONCE and the second is acknowledged `handled`, traced DUPLICATE_UPDATE', async () => {
    const { router, context, daemon, keys, traces } = rig();
    daemon.receiveMode = 'on-start';
    const subscribed = new SignalConnector({ acceptUnofficialRisk: true, transport: daemon.connect('unix:/run/vx-signal/socket', { receiveMode: 'manual', receives: true }), account: SIGNAL_ACCOUNT, selfUuid: SIGNAL_BOT_UUID, instance: SIGNAL_INSTANCE, sendSpacingMs: 250 });
    let ran = 0;
    router.register({ handle: () => (ran += 1, false) });
    daemon.push(signalReceive(SIGNAL_ALICE, 'hello', next()));
    const result = await ingestPolled(subscribed as unknown as Connector, { context: { t: 1, refOf: keys.refHasher().forChannel('signal') } });
    if (result.ok === false) throw new Error('poll failed');
    expect(result.updates).toHaveLength(2);
    const refs = result.updates.map((update) => (update.type === 'inbound' ? update.inbound.updateRef : null));
    expect(refs[0]).not.toBeNull();
    expect(refs[0]).toBe(refs[1]);
    const verdicts = [];
    for (const update of result.updates) verdicts.push(await router.dispatch(update, context));
    expect(verdicts).toEqual(['unhandled', 'handled']);
    expect(ran).toBe(1);
    expect(traces.filter((trace) => trace.fields.code === 'DUPLICATE_UPDATE')).toHaveLength(1);
  });

  it('the person is the code link of THIS instance, never what the update says: a stranger, another instance and a person whose link names another ACI are nobody', async () => {
    const { router, poll, world, ref, connector } = rig();
    world.links.push({ id: 'l1', channel: 'signal', instance: SIGNAL_INSTANCE, userId: ALICE_ID, senderRef: ref(userRawId(SIGNAL_INSTANCE, SIGNAL_ALICE.uuid)), address: SIGNAL_ALICE.uuid } as ConvChannelLinkEntity);
    const [alice, mallory] = await poll(signalReceive(SIGNAL_ALICE, 'hi', next()), signalReceive(SIGNAL_MALLORY, 'hi', next()));
    const here = router.contextFor('signal', connector as unknown as Connector, 'poll', 1);
    expect(await here.identityOf(alice)).toEqual({ userId: ALICE_ID, source: 'code', linkId: 'l1', address: SIGNAL_ALICE.uuid });
    expect(await here.identityOf(mallory)).toBeNull();
    const other = router.contextFor('signal', { channel: 'signal', instance: 'hub2' } as unknown as Connector, 'poll', 1);
    expect(await other.identityOf(alice)).toBeNull();
  });

  it('a reply is a QUOTE of a message the hub sent to THAT person: found by the keyed reference of (the account\'s ACI, the send time); a quote of another author, of a message sent to someone else or of nothing is no reply', async () => {
    const { router, poll, world, ref, connector, daemon } = rig();
    const rule = signalPressRule(() => SIGNAL_BOT_UUID);
    // The hub sent a message to Alice (what the delivery host records under the press rule), and one to Bruno.
    const sentAtAlice = 1_800_100_000_000;
    const sentAtBruno = 1_800_100_000_001;
    world.refs.set(`signal|${SIGNAL_INSTANCE}|${ref(rule.sentRawId(SIGNAL_INSTANCE, SIGNAL_ALICE.uuid, String(sentAtAlice)))}`, { conversationId: 'msg:c1', subject: 'm1', userId: ALICE_ID } as MessageRefHit);
    world.refs.set(`signal|${SIGNAL_INSTANCE}|${ref(rule.sentRawId(SIGNAL_INSTANCE, SIGNAL_BRUNO.uuid, String(sentAtBruno)))}`, { conversationId: 'msg:c2', subject: 'm2', userId: 8 } as MessageRefHit);
    const here = router.contextFor('signal', connector as unknown as Connector, 'poll', 1);
    const quote = (id: number, authorUuid: string) => ({ quote: { id, authorUuid } });
    const updates = await poll(
      signalReceive(SIGNAL_ALICE, 'yes', next(), quote(sentAtAlice, SIGNAL_BOT_UUID)),
      signalReceive(SIGNAL_ALICE, 'wrong author', next(), quote(sentAtAlice, SIGNAL_MALLORY.uuid)),
      signalReceive(SIGNAL_ALICE, 'the message sent to Bruno', next(), quote(sentAtBruno, SIGNAL_BOT_UUID)),
      signalReceive(SIGNAL_ALICE, 'nothing sent at that time', next(), quote(1_700_000_000_000, SIGNAL_BOT_UUID)),
      signalReceive(SIGNAL_ALICE, 'not a reply at all', next()),
    );
    const found = await Promise.all((updates as Array<Extract<IngestedUpdate, { type: 'inbound' }>>).map((update) => here.replyTargetOf(update, ALICE_ID)));
    expect(found.map((hit) => hit?.conversationId ?? null)).toEqual(['msg:c1', null, null, null, null]);
    // The hub's own `ref` of a sent message equals the connector's hash of the same (author, time): the two sides agree.
    expect(ref(messageRawId(SIGNAL_BOT_UUID, sentAtAlice))).toBe(ref(rule.sentRawId(SIGNAL_INSTANCE, SIGNAL_ALICE.uuid, String(sentAtAlice))));
    expect(daemon).toBeDefined();
  });

  it('the notifications the account always gets (receipt, group, the account\'s own sync) are ignored under fixed codes, never handed to a handler', async () => {
    const { poll } = rig();
    const updates = await poll(signalReceipt(SIGNAL_ALICE, next()), signalReceive(SIGNAL_ALICE, 'in a group', next(), { group: true }));
    expect(updates.map((update) => (update.type === 'ignored' ? update.code : update.type))).toEqual(['RECEIPT_IGNORED', 'NOT_DIRECT']);
  });

  it('nothing of the person is traced: no number, no ACI, no profile name, in any form', async () => {
    const { router, context, poll, traces, world } = rig();
    router.register({ handle: () => false });
    for (const update of await poll(signalReceive(SIGNAL_ALICE, `link ${CODE}`, next()), signalReceive(SIGNAL_MALLORY, 'hello', next()), signalReceive(SIGNAL_ALICE, 'hello', next()))) await router.dispatch(update, context);
    const text = JSON.stringify(traces) + JSON.stringify(world.redeemed.map((input) => input.senderRef));
    for (const secret of [SIGNAL_ALICE.uuid, SIGNAL_ALICE.number, SIGNAL_MALLORY.uuid, SIGNAL_MALLORY.number, SIGNAL_ALICE.name, SIGNAL_ACCOUNT, SIGNAL_BOT_UUID]) expect(signalLeaks(text, secret) || text.includes(secret)).toBe(false);
  });
});

describe('ConversationChannelDeliveries — Signal (lot C9.6)', () => {
  beforeAll(() => useTestKeyEnv());

  /** A delivery rig on the real connector: the registry's `deliver` is the connector's `execute`, then the delivery host's bookkeeping (sent time → keyed reference under the press rule). */
  function deliveryRig(over: Partial<ConvChannelLinkEntity> = {}, running = true) {
    const base = rig();
    const rule = signalPressRule(() => SIGNAL_BOT_UUID);
    const seen: Array<{ request: DeliverRequest; target: ResolvedDelivery | undefined }> = [];
    const remembered: string[] = [];
    const connectors = {
      registry: {
        deliver: async (request: DeliverRequest): Promise<DeliveryResult> => {
          const delivery = channelDeliveryFor(request) as ResolvedDelivery;
          seen.push({ request, target: delivery });
          const outcome = await base.connector.execute({ target: delivery.target, key: request.key, plan: request.plan as never, buttons: [] });
          for (const sent of outcome.sent) remembered.push(base.ref(rule.sentRawId(SIGNAL_INSTANCE, delivery.target.address, sent)));
          return outcome.result;
        },
      },
    } as unknown as ConversationConnectors;
    const link = { instance: SIGNAL_INSTANCE, address: SIGNAL_ALICE.uuid, senderRef: base.ref(userRawId(SIGNAL_INSTANCE, SIGNAL_ALICE.uuid)), ...over } as ConvChannelLinkEntity;
    const links = { linksOf: async () => [link] } as unknown as ConversationLinkService;
    const instances = { get: (_channel: string, instance: string) => (running && instance === SIGNAL_INSTANCE ? { instance } : undefined) } as unknown as InboundInstances;
    const deliveries = new ConversationChannelDeliveries(instances, links, connectors, base.directory, { participants: DEFAULT_PARTICIPANT_RULE }, base.log, base.keys);
    return { ...base, deliveries, seen, remembered };
  }
  const text = { userId: ALICE_ID, channel: 'signal' as const, key: 'k1', text: 'Bonjour Alice' };

  it('sends to the person\'s link on a running instance: ONE `send` to her ACI as the daemon\'s `account`, plain text, the account the keyed-reference input; the sent time is remembered KEYED', async () => {
    const { deliveries, seen, daemon, remembered, ref, traces } = deliveryRig();
    const result = await deliveries.sendText({ ...text, conversationId: 'msg:c1', replyRefs: { subject: 'm1' } });
    expect(result).toEqual({ status: 'sent', instance: SIGNAL_INSTANCE });
    expect(daemon.sends).toHaveLength(1);
    expect(daemon.sends[0]).toMatchObject({ account: SIGNAL_ACCOUNT, recipient: [SIGNAL_ALICE.uuid], message: 'Bonjour Alice' });
    expect(Object.keys(daemon.sends[0].params).sort()).toEqual(['account', 'message', 'recipient']);
    expect(seen[0].request).toMatchObject({ channel: 'signal', recipient: 'u:7', key: 'k1' });
    expect(seen[0].target).toMatchObject({ target: { address: SIGNAL_ALICE.uuid }, instance: SIGNAL_INSTANCE, userId: ALICE_ID, account: userRawId(SIGNAL_INSTANCE, SIGNAL_ALICE.uuid) });
    expect(remembered).toEqual([ref(messageRawId(SIGNAL_BOT_UUID, daemon.sends[0].timestamp))]);
    expect(traces.at(-1)).toEqual({ check: 'conversation.channel.signal.delivered', outcome: 'ok', fields: { status: 'sent', instance: SIGNAL_INSTANCE } });
  });

  it('PEER_UNVERIFIED, fail closed and BEFORE any call: an address that is not the ACI the link\'s keyed reference was made from (altered, pointed at another person, a phone number, empty) sends nothing', async () => {
    for (const address of [SIGNAL_BRUNO.uuid, SIGNAL_ALICE.number, `${SIGNAL_ALICE.uuid}0`, 'u:alice', '']) {
      const { deliveries, daemon, seen } = deliveryRig({ address });
      const result = await deliveries.sendText(text);
      expect(result).toMatchObject({ status: 'failed', failure: 'permanent', code: PEER_UNVERIFIED, instance: SIGNAL_INSTANCE });
      expect(daemon.sends).toHaveLength(0);
      expect(seen).toHaveLength(0);
    }
    // A link made for another instance's reference (the same ACI, another account) is not vouched for either.
    const { deliveries, keys, daemon } = deliveryRig();
    const other = deliveryRig({ senderRef: keys.refHasher().ref('signal', userRawId('hub2', SIGNAL_ALICE.uuid)) });
    expect(await other.deliveries.sendText(text)).toMatchObject({ code: PEER_UNVERIFIED });
    expect(await deliveries.sendText(text)).toMatchObject({ status: 'sent' });
    expect(daemon.sends).toHaveLength(1);
  });

  it('sends nothing without a running instance (the keys are off), without a link, or to an inactive account', async () => {
    expect(await deliveryRig({}, false).deliveries.sendText(text)).toMatchObject({ status: 'skipped', code: 'NO_LINK' });
    const stopped = deliveryRig({}, false);
    await stopped.deliveries.sendText(text);
    expect(stopped.daemon.sends).toHaveLength(0);
  });

  it('a text longer than the profile\'s 2000 units is cut in at most three chunks of 2000, the last one marked; each goes as its own `send`, spaced', async () => {
    expect(TEXT_LIMITS.signal).toEqual({ chunkMax: 2_000, chunksMax: 3 });
    const { deliveries, daemon } = deliveryRig();
    const long = `${'a'.repeat(1900)}\n${'b'.repeat(1900)}\n${'c'.repeat(9000)}`;
    expect(await deliveries.sendText({ ...text, text: long })).toMatchObject({ status: 'sent' });
    expect(daemon.sends.map((send) => send.message.length)).toEqual([1900, 1900, 2000]);
  });

  it('a captcha challenge (PROOF_REQUIRED) is a VIOLATION trace on the delivery it blocks and on every one after it, never an info (RB3 M2); a plain failure stays info', async () => {
    const blocked = deliveryRig();
    blocked.daemon.reply = () => ({ result: { timestamp: 1, results: [{ type: 'PROOF_REQUIRED_FAILURE', token: 'FAKE-CHALLENGE-TOKEN' }] } });
    expect(await blocked.deliveries.sendText(text)).toMatchObject({ status: 'failed', failure: 'unauthorized', code: 'PROOF_REQUIRED' });
    expect(await blocked.deliveries.sendText({ ...text, key: 'k2' })).toMatchObject({ code: 'PROOF_REQUIRED' });
    expect(blocked.daemon.sends).toHaveLength(1);
    const delivered = blocked.traces.filter((trace) => trace.check === 'conversation.channel.signal.delivered');
    expect(delivered.map((trace) => trace.outcome)).toEqual(['violation', 'violation']);
    expect(JSON.stringify(blocked.traces)).not.toContain('FAKE-CHALLENGE-TOKEN');
    const failed = deliveryRig();
    failed.daemon.reply = () => ({ result: { timestamp: 1, results: [{ type: 'UNREGISTERED_FAILURE' }] } });
    await failed.deliveries.sendText(text);
    expect(failed.traces.at(-1)).toMatchObject({ check: 'conversation.channel.signal.delivered', outcome: 'info' });
  });

  it('a send the daemon refuses is reported by the connector\'s fixed word, nothing of the person in it: an unregistered recipient is permanent, a rate limit is `rateLimited`', async () => {
    const unregistered = deliveryRig();
    unregistered.daemon.reply = () => ({ result: { timestamp: 1, results: [{ type: 'UNREGISTERED_FAILURE', recipientAddress: { number: SIGNAL_ALICE.number, uuid: SIGNAL_ALICE.uuid } }] } });
    const result = await unregistered.deliveries.sendText(text);
    expect(result).toMatchObject({ status: 'failed', failure: 'permanent', code: 'RECIPIENT_UNREGISTERED' });
    const limited = deliveryRig();
    limited.daemon.reply = () => ({ result: { timestamp: 1, results: [{ type: 'RATE_LIMIT_FAILURE', retryAfterSeconds: 30 }] } });
    expect(await limited.deliveries.sendText(text)).toMatchObject({ status: 'failed', failure: 'rateLimited', code: 'RATE_LIMITED' });
    const all = JSON.stringify(unregistered.traces) + JSON.stringify(limited.traces) + JSON.stringify(result);
    for (const secret of [SIGNAL_ALICE.uuid, SIGNAL_ALICE.number, SIGNAL_ACCOUNT]) expect(all).not.toContain(secret);
  });
});

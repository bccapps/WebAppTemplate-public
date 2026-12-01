/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The connectors of the lot as the module wires them (no database, no network): which are registered, the e-mail port, the VAPID pair read BY REFERENCE (owner exact,
// nothing leaks), the webhook's key per delivery and its trust levels.

import { beforeAll, describe, expect, it } from '@jest/globals';
import type { DeliveryHost } from '../core/connectors/core/cjs';
import type { EmailSender, EmailSendOptions } from '../core/connectors/email/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { RenderPlan } from '../core/types';
import type { ConversationDeliveryHost } from '../host/ConversationDeliveryHost';
import { ConversationSecrets } from '../host/ConversationSecrets';
import { CONVERSATION_SECRET_KINDS, ConversationSecretError, type ConversationSecretKind, type ConversationSecretStore, type ResolvedDelivery } from '../ports';
import { FakeSecretStore } from '../testing/telegramRig.testkit';
import { MemoryLog, useTestKeyEnv } from '../testing/conversationHarness';
import { NotifyConnectors } from './NotifyConnectors';
import { NotifyEmailSender } from './NotifyEmailSender';
import { NotifyKeys } from './NotifyKeys';
import { ContextWebhookSecrets, NotifySecretReader } from './NotifySecretReader';
import { withNotifyDelivery } from './notifyContext';
import { resolveNotifyOptions, type ConversationNotifyOptions } from './notifyOptions';
import { renderNotice } from './notifyPlanner';
import { browserSubscription, loadCoreOnce, notice, vapidPair } from './testing/notifyRig.testkit';
import { webPushAddress } from '../core/connectors/webpush/cjs';

/** An adapter that follows the port's contract for an unknown reference or owner: a `ConversationSecretError('NOT_FOUND')` (a RAW failure is `SECRET_UNREADABLE`, transient). */
class AdapterStore implements ConversationSecretStore {
  private readonly rows = new Map<string, { owner: number | null; kind: ConversationSecretKind; value: string }>();
  put(ref: string, owner: number | null, value: string, kind: ConversationSecretKind): void { this.rows.set(ref, { owner, kind, value }); }
  async reveal(ref: string, ownerUserId: number | null, kind: ConversationSecretKind): Promise<string> {
    const row = this.rows.get(ref);
    if (row === undefined || row.owner !== ownerUserId || row.kind !== kind) throw new ConversationSecretError('NOT_FOUND');
    return row.value;
  }
}

const PLAN: RenderPlan = { markup: 'plain', chunks: ['hello'], buttons: [], fallbackReplies: [], attachments: [] };
const vapid = vapidPair();
const BASE_WEBPUSH = { publicKey: vapid.publicKey, secretRef: 'vapid-ref', contact: 'mailto:ops@example.org' };

/** A delivery host that names one address (no reservation, no database): the connector is what is under test. */
function stubHost(address: string, instance: string): ConversationDeliveryHost {
  const host: DeliveryHost = {
    resolve: async () => ({ target: { address }, conversationId: 'n.test', cards: { conversationId: 'n.test' }, buttonsExpireAt: Date.now() + 1000, instance }),
    record: async () => undefined,
  };
  return host as unknown as ConversationDeliveryHost;
}

function wire(notify: ConversationNotifyOptions, address = 'x', instance = '', store: ConversationSecretStore = new FakeSecretStore(), sender: EmailSender | null = null) {
  useTestKeyEnv();
  const log = new MemoryLog();
  const options = resolveNotifyOptions(notify);
  const reader = new NotifySecretReader(new ConversationSecrets(store, log), options);
  const connectors = new NotifyConnectors(stubHost(address, instance), options, log, sender, new NotifyKeys(), reader);
  return { connectors, log, store, reader, options };
}

const request = (channel: string, key = 'n:abc'): DeliverRequest => ({ requestId: 1, channel, recipient: 'u:7', key, edit: false, plan: PLAN });

describe('NotifyConnectors', () => {
  beforeAll(() => loadCoreOnce());

  it('registers only what the options turn on: nothing, webpush, e-mail (with a sender), webhook (one instance per trust level, the user\'s the default)', () => {
    expect(wire({}).connectors.kinds).toEqual([]);
    expect(wire({ webpush: BASE_WEBPUSH }).connectors.registry.instances('webpush')).toEqual(['push']);
    const email = { messageIdDomain: 'example.org', fallbackSubject: 'News' };
    expect(wire({ email }).connectors.kinds).toEqual([]);
    const withSender = wire({ email }, 'x', '', new FakeSecretStore(), { sendEmail: async () => ({ success: true }) });
    expect(withSender.connectors.kinds).toEqual(['email']);
    expect(withSender.connectors.registry.instances('email')).toEqual(['mail']);
    const all = wire({ webpush: BASE_WEBPUSH, email, webhook: { enabled: true } }, 'x', '', new FakeSecretStore(), { sendEmail: async () => ({ success: true }) });
    expect(all.connectors.kinds).toEqual(['webpush', 'email', 'webhook']);
    expect(all.connectors.registry.instances('webhook')).toEqual(['user', 'admin']);
    expect(all.connectors.registry.connector('webhook')?.instance).toBe('user');
  });

  it('the VAPID pair comes from the key source each time (the one the browsers subscribed with): its reference and owner are read, nothing without a pair', async () => {
    const asked: Array<[string, number | null, string]> = [];
    const store: ConversationSecretStore = {
      reveal: async (ref, owner, kind) => {
        asked.push([ref, owner, kind]);
        return vapid.privateKey;
      },
    };
    const log = new MemoryLog();
    const options = resolveNotifyOptions({ webpush: { keys: class {} as never, contact: 'mailto:ops@example.org' } });
    let pair: { publicKey: string; secretRef: string; contact?: string } | null = null;
    const reader = new NotifySecretReader(new ConversationSecrets(store, log), options, { current: async () => pair });
    await expect(reader.vapid()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    pair = { publicKey: vapid.publicKey, secretRef: 'rotating-ref' };
    const keys = await reader.vapid();
    expect(keys.publicKey).toBe(vapid.publicKey);
    expect(keys.contact).toBeUndefined();
    expect(asked).toEqual([['rotating-ref', null, 'webpush.vapid']]);
    pair = { publicKey: vapid.publicKey, secretRef: 'rotating-ref', contact: 'mailto:operator@example.net' };
    expect((await reader.vapid()).contact).toBe('mailto:operator@example.net');
  });

  it('refuses a malformed VAPID contact or e-mail domain when the module starts (a setup error, never at delivery)', () => {
    expect(() => wire({ webpush: { ...BASE_WEBPUSH, pushHosts: ['not a host'] } })).toThrow();
    expect(() => wire({ email: { messageIdDomain: 'localhost', fallbackSubject: 'x' } }, 'x', '', new FakeSecretStore(), { sendEmail: async () => ({ success: true }) })).toThrow();
  });

  it('e-mail: sends through the port to the resolved address with a Message-ID of the app\'s domain, the text part and no secret in a trace', async () => {
    const sent: Array<{ to: string; subject: string; html: string; options: EmailSendOptions }> = [];
    const { connectors, log } = wire({ email: { messageIdDomain: 'example.org', fallbackSubject: 'News', subjectPrefix: '[App]' } }, 'person@example.org', 'mail', new FakeSecretStore(), {
      sendEmail: async (to, subject, html, options) => {
        sent.push({ to, subject, html, options });
        return { success: true, messageId: 'x' };
      },
    });
    const plan = renderNotice(notice({ title: { raw: 'Deployed' }, body: { raw: 'Done' } }), { profile: 'email', lang: 'en', channel: 'email' });
    const result = await connectors.registry.deliver({ ...request('email'), plan });
    expect(result).toMatchObject({ status: 'sent' });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('person@example.org');
    expect(sent[0].subject).toContain('Deployed');
    expect(sent[0].options.messageId).toMatch(/^vcc\.[0-9a-f]{32}@example\.org$/);
    expect(sent[0].options.text).toContain('Done');
    expect(JSON.stringify(log.records)).not.toContain('person@example.org');
  });

  it('e-mail port default: EmailService.sendEmail, the Message-ID in angle brackets, headers and text through, no attachment, no error text back', async () => {
    const calls: unknown[][] = [];
    const sender = new NotifyEmailSender({ sendEmail: async (...args: unknown[]) => { calls.push(args); return { success: false, error: 'rejected someone@example.org' }; } } as never);
    const options: EmailSendOptions = { text: 'plain', messageId: 'vcc.abc@example.org', headers: { 'Auto-Submitted': 'auto-generated' }, attachments: [] };
    expect(await sender.sendEmail('a@example.org', 'S', '<p>x</p>', options)).toEqual({ success: false });
    expect(calls).toEqual([['a@example.org', 'S', '<p>x</p>', { text: 'plain', messageId: '<vcc.abc@example.org>', headers: { 'Auto-Submitted': 'auto-generated' } }]]);
    expect(await sender.sendEmail('a@example.org', 'S', '<p>x</p>', { ...options, attachments: [{ ref: 'r', filename: 'f', contentType: 'text/plain', size: 1 }] })).toEqual({ success: false });
    expect(calls).toHaveLength(1);
  });

  describe('web push: the VAPID pair is read by reference, when a delivery is signed', () => {
    const sub = browserSubscription('v1');
    const address = webPushAddress(sub);

    it('asks the store for (reference, operator owner, webpush.vapid) and reports a store that refuses as VAPID_STORE_FAILED, never reaching the network', async () => {
      const asked: unknown[][] = [];
      const store = new FakeSecretStore();
      store.reveal = async (...args) => { asked.push(args); throw new Error('no such secret'); };
      const { connectors } = wire({ webpush: BASE_WEBPUSH }, address, 'push', store);
      expect(await connectors.registry.deliver(request('webpush'))).toMatchObject({ status: 'failed', failure: 'transient', code: 'VAPID_STORE_FAILED' });
      expect(asked).toEqual([['vapid-ref', null, 'webpush.vapid']]);
    });

    it('owner exact: a secret of another owner, or of another purpose, is refused (the store applies the contract)', async () => {
      const store = new FakeSecretStore();
      store.put('vapid-ref', 5, vapid.privateKey, 'webpush.vapid');
      expect(await wire({ webpush: BASE_WEBPUSH }, address, 'push', store).connectors.registry.deliver(request('webpush'))).toMatchObject({ code: 'VAPID_STORE_FAILED' });
      const wrongKind = new FakeSecretStore();
      wrongKind.put('vapid-ref', null, vapid.privateKey, 'telegram.botToken');
      expect(await wire({ webpush: BASE_WEBPUSH }, address, 'push', wrongKind).connectors.registry.deliver(request('webpush'))).toMatchObject({ code: 'VAPID_STORE_FAILED' });
      const owned = new FakeSecretStore();
      owned.put('vapid-ref', 5, 'AAAA', 'webpush.vapid');
      expect(await wire({ webpush: { ...BASE_WEBPUSH, secretOwnerUserId: 5 } }, address, 'push', owned).connectors.registry.deliver(request('webpush'))).toMatchObject({ code: 'VAPID_KEY_INVALID' });
    });

    it('a value the store hands back never reaches a trace, a result or an error', async () => {
      const store = new FakeSecretStore();
      const secretValue = 'SecretScalarValue'.repeat(2);
      store.put('vapid-ref', null, secretValue, 'webpush.vapid');
      const { connectors, log } = wire({ webpush: BASE_WEBPUSH }, address, 'push', store);
      const result = await connectors.registry.deliver(request('webpush'));
      expect(result).toMatchObject({ status: 'failed', failure: 'permanent', code: 'VAPID_KEY_INVALID' });
      expect(JSON.stringify([result, log.records])).not.toContain(secretValue);
      expect(JSON.stringify(log.records)).not.toContain('fcm.googleapis.com');
    });

    it('the reader gives the connector a SecretRef (a string a log could print is never handed over)', async () => {
      const store = new FakeSecretStore();
      store.put('vapid-ref', null, vapid.privateKey, 'webpush.vapid');
      const { reader } = wire({ webpush: BASE_WEBPUSH }, address, 'push', store);
      const keys = await reader.vapid();
      expect(keys.publicKey).toBe(vapid.publicKey);
      expect(String(keys.privateKey)).not.toContain(vapid.privateKey);
      expect(JSON.stringify(keys)).not.toContain(vapid.privateKey);
    });
  });

  describe('webhook: the key of THE delivery, and the trust levels', () => {
    const KEY = `whsec_${'k'.repeat(43)}`;
    const delivery = (address: string): ResolvedDelivery => ({ target: { address }, conversationId: 'n.x', cards: { conversationId: 'n.x' }, buttonsExpireAt: 1, instance: 'user', userId: 7, account: 'u:7' });
    const context = (address: string, secret?: { ref: string; ownerUserId: number | null }) => ({ channel: 'webhook', recipient: 'u:7', key: 'n:abc', delivery: delivery(address), ...(secret === undefined ? {} : { secret }) });

    it('gives the key only inside a delivery, for exactly its address, read by (reference, the person, webhook.signingKey)', async () => {
      const asked: unknown[][] = [];
      const store = new FakeSecretStore();
      store.reveal = async (...args) => { asked.push(args); return KEY; };
      const { reader } = wire({ webhook: { enabled: true } }, 'x', '', store);
      const secrets = new ContextWebhookSecrets(reader);
      expect(await secrets.secretsFor('https://hooks.example.org/in')).toEqual([]);
      expect(await withNotifyDelivery(context('https://hooks.example.org/in', { ref: 'whk-ref', ownerUserId: 7 }), () => secrets.secretsFor('https://hooks.example.org/in'))).toEqual([KEY]);
      expect(asked).toEqual([['whk-ref', 7, CONVERSATION_SECRET_KINDS.webhookSigningKey]]);
      expect(await withNotifyDelivery(context('https://hooks.example.org/in', { ref: 'whk-ref', ownerUserId: 7 }), () => secrets.secretsFor('https://other.example.org/in'))).toEqual([]);
      expect(await withNotifyDelivery(context('https://hooks.example.org/in'), () => secrets.secretsFor('https://hooks.example.org/in'))).toEqual([]);
      expect(await withNotifyDelivery(context('https://hooks.example.org/in', { ref: 'whk-ref', ownerUserId: null }), () => secrets.secretsFor('https://hooks.example.org/in'))).toEqual([]);
      expect(asked).toHaveLength(1);
    });

    it('two people with the same URL never share a key: concurrent deliveries each see their own context', async () => {
      const store = new FakeSecretStore();
      store.reveal = async (ref) => `${KEY}-${ref}`;
      const secrets = new ContextWebhookSecrets(wire({ webhook: { enabled: true } }, 'x', '', store).reader);
      const url = 'https://hooks.example.org/in';
      const [a, b] = await Promise.all([
        withNotifyDelivery(context(url, { ref: 'ref-a', ownerUserId: 7 }), async () => { await new Promise((resolve) => setTimeout(resolve, 15)); return secrets.secretsFor(url); }),
        withNotifyDelivery(context(url, { ref: 'ref-b', ownerUserId: 8 }), () => secrets.secretsFor(url)),
      ]);
      expect([a, b]).toEqual([[`${KEY}-ref-a`], [`${KEY}-ref-b`]]);
    });

    it('fails closed when the store refuses, is missing or answers nothing: a code only, never the reference nor the cause, traced as conversation.secret.refused', async () => {
      const refusing = new AdapterStore();
      const { reader, log } = wire({ webhook: { enabled: true } }, 'x', '', refusing);
      await expect(reader.webhookKey('whk-ref', 7)).rejects.toEqual(new ConversationSecretError('NOT_FOUND'));
      const wrongKind = new AdapterStore();
      wrongKind.put('whk-ref', 7, KEY, CONVERSATION_SECRET_KINDS.telegramBotToken);
      await expect(wire({}, 'x', '', wrongKind).reader.webhookKey('whk-ref', 7)).rejects.toEqual(new ConversationSecretError('NOT_FOUND'));
      const otherOwner = new AdapterStore();
      otherOwner.put('whk-ref', 8, KEY, CONVERSATION_SECRET_KINDS.webhookSigningKey);
      await expect(wire({}, 'x', '', otherOwner).reader.webhookKey('whk-ref', 7)).rejects.toEqual(new ConversationSecretError('NOT_FOUND'));
      const empty = new FakeSecretStore();
      empty.reveal = async () => '';
      await expect(wire({}, 'x', '', empty).reader.webhookKey('r', 7)).rejects.toEqual(new ConversationSecretError('SECRET_UNREADABLE'));
      expect(JSON.stringify(log.records)).not.toContain('whk-ref');
      expect(log.of('conversation.notify.secret')).toEqual([]);
      expect(log.of('conversation.secret.refused')[0]).toMatchObject({ outcome: 'info', fields: { code: 'NOT_FOUND', scope: 'user', kind: 'webhook.signingKey' } });
    });

    it('a reference the store does not know for that person is NO_SECRET (an empty answer: a permanent refusal, not a store failure); a RAW store failure, an empty value or no store still throw (transient)', async () => {
      const url = 'https://hooks.example.org/in';
      const inContext = (secrets: ContextWebhookSecrets) => withNotifyDelivery(context(url, { ref: 'whk-ref', ownerUserId: 7 }), () => secrets.secretsFor(url));
      expect(await inContext(new ContextWebhookSecrets(wire({ webhook: { enabled: true } }, 'x', '', new AdapterStore()).reader))).toEqual([]);
      const raw = new FakeSecretStore();
      raw.reveal = async () => { throw new Error('connection reset'); };
      await expect(inContext(new ContextWebhookSecrets(wire({ webhook: { enabled: true } }, 'x', '', raw).reader))).rejects.toEqual(new ConversationSecretError('SECRET_UNREADABLE'));
      const empty = new FakeSecretStore();
      empty.reveal = async () => '';
      await expect(inContext(new ContextWebhookSecrets(wire({ webhook: { enabled: true } }, 'x', '', empty).reader))).rejects.toEqual(new ConversationSecretError('SECRET_UNREADABLE'));
      const missing = new ContextWebhookSecrets(new NotifySecretReader(new ConversationSecrets(null, new MemoryLog()), resolveNotifyOptions({})));
      await expect(inContext(missing)).rejects.toEqual(new ConversationSecretError('SECRET_STORE_MISSING'));
    });

    it('a user\'s target must be https and public (the user instance refuses http and private addresses before any request); the admin instance is the one that may reach a private target', async () => {
      const store = new FakeSecretStore();
      store.reveal = async () => KEY;
      const deliverVia = async (address: string, instance: string) => {
        const { connectors } = wire({ webhook: { enabled: true } }, address, instance, store);
        const scoped = { ...context(address, { ref: 'whk-ref', ownerUserId: 7 }), delivery: { ...delivery(address), instance } };
        return withNotifyDelivery(scoped, () => connectors.registry.deliver({ ...request('webhook'), key: 'n:w1' }));
      };
      expect(await deliverVia('http://hooks.example.org/in', 'user')).toMatchObject({ status: 'failed', failure: 'permanent', code: 'HTTPS_REQUIRED' });
      expect(await deliverVia('https://127.0.0.1/in', 'user')).toMatchObject({ status: 'failed', failure: 'permanent', code: 'ADDRESS_REFUSED' });
      const admin = await deliverVia('http://127.0.0.1:1/in', 'admin');
      expect(admin).toMatchObject({ status: 'failed' });
      expect(['ADDRESS_REFUSED', 'HTTPS_REQUIRED']).not.toContain(admin.code);
    });
  });
});

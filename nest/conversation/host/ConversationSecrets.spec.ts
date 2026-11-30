/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { CONVERSATION_SECRET_KINDS, ConversationSecretError, type ConversationSecretKind, type ConversationSecretStore } from '../ports';
import { MemoryLog } from '../testing/conversationHarness';
import { describeSecretStoreConformance, MemorySecretStore, secretStoreViolations, type SecretStoreRig } from '../testing/secretStore.testkit';
import { ConversationSecrets } from './ConversationSecrets';

const BOT = CONVERSATION_SECRET_KINDS.telegramBotToken;
const store = (reveal: (ref: string, owner: number | null, kind: ConversationSecretKind) => Promise<string>) => ({ reveal });

describe('ConversationSecrets (the secrets port, fail closed)', () => {
  it('reads by reference through the store, with the owner, and keeps nothing', async () => {
    const calls: Array<[string, number | null, string]> = [];
    const secrets = new ConversationSecrets(store(async (ref, owner, kind) => { calls.push([ref, owner, kind]); return 'tok'; }), new MemoryLog());
    expect(await secrets.reveal('ref-1', 7, BOT)).toBe('tok');
    expect(await secrets.reveal('ref-1', null, CONVERSATION_SECRET_KINDS.webPushVapid)).toBe('tok');
    expect(await secrets.reveal('ref-2', 7, CONVERSATION_SECRET_KINDS.webhookSigningKey)).toBe('tok');
    expect(calls).toEqual([['ref-1', 7, 'telegram.botToken'], ['ref-1', null, 'webpush.vapid'], ['ref-2', 7, 'webhook.signingKey']]);
  });

  it('without a store every read fails closed (SECRET_STORE_MISSING)', async () => {
    const log = new MemoryLog();
    await expect(new ConversationSecrets(null, log).reveal('r', 1, BOT)).rejects.toMatchObject({ code: 'SECRET_STORE_MISSING' });
    // A refusal is an expected event: `info`, never `ok` (nothing was granted) nor `violation`.
    expect(log.of('conversation.secret.refused')).toMatchObject([{ outcome: 'info', fields: { code: 'SECRET_STORE_MISSING', scope: 'user', kind: 'telegram.botToken' } }]);
  });

  it('keeps the code of a store that refuses (another owner, unknown reference), and turns anything else into SECRET_UNREADABLE', async () => {
    const log = new MemoryLog();
    const refusing = (code: unknown) => new ConversationSecrets(store(async () => { throw Object.assign(new Error('the secret abc123 of someone else'), { code }); }), log);
    await expect(refusing('NOT_FOUND').reveal('r', 2, BOT)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(refusing('SECRET_UNREADABLE').reveal('r', 2, BOT)).rejects.toMatchObject({ code: 'SECRET_UNREADABLE' });
    await expect(refusing('EACCES').reveal('r', null, BOT)).rejects.toMatchObject({ code: 'SECRET_UNREADABLE' });
    await expect(new ConversationSecrets(store(async () => { throw 'plain'; }), log).reveal('r', 1, BOT)).rejects.toBeInstanceOf(ConversationSecretError);
    expect(log.of('conversation.secret.refused').map((trace) => trace.fields.scope)).toEqual(['user', 'user', 'operator', 'user']);
  });

  it('refuses an empty or non-string value, and never puts the reference, the cause or the value in the error or the trace', async () => {
    const log = new MemoryLog();
    for (const value of ['', undefined, 42, null]) {
      await expect(new ConversationSecrets(store(async () => value as never), log).reveal('super-secret-ref', 1, BOT)).rejects.toMatchObject({ code: 'SECRET_UNREADABLE' });
    }
    const error = (await new ConversationSecrets(store(async () => { throw new Error('leaked-cause super-secret-ref'); }), log).reveal('super-secret-ref', 1, BOT).then(() => undefined, (caught: unknown) => caught)) as ConversationSecretError;
    expect(JSON.stringify([error.message, error.name, log.records])).not.toMatch(/leaked-cause|super-secret-ref/);
  });

  it('refuses a purpose the module does not know before asking the store, and traces it as unknown (never the free text)', async () => {
    const asked: string[] = [];
    const log = new MemoryLog();
    const secrets = new ConversationSecrets(store(async (_ref, _owner, kind) => { asked.push(kind); return 'tok'; }), log);
    for (const kind of ['', 'telegram.other', 'super-secret-kind', undefined]) {
      await expect(secrets.reveal('r', 1, kind as never)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect(asked).toEqual([]);
    expect(log.of('conversation.secret.refused').map((trace) => [trace.outcome, trace.fields.kind])).toEqual([['info', 'unknown'], ['info', 'unknown'], ['info', 'unknown'], ['info', 'unknown']]);
    expect(JSON.stringify(log.records)).not.toContain('super-secret-kind');
  });
});

// The conformance suite itself: the reference adapter passes, and every way of breaking the contract is caught (an adapter that fails one of
// these would be shipped by an app that never ran the suite).
const memoryRig = async (): Promise<SecretStoreRig> => {
  const memory = new MemorySecretStore();
  return { store: memory, seed: (entry) => memory.seed(entry) };
};
describeSecretStoreConformance(memoryRig, 'MemorySecretStore');

/** A deliberately broken adapter: the same rows, a weaker match. */
function leakyRig(match: (row: { owner: number | null; kind: string }, owner: number | null, kind: string) => boolean): () => Promise<SecretStoreRig> {
  return async () => {
    const memory = new MemorySecretStore();
    const rows = new Map<string, { owner: number | null; kind: string; value: string }>();
    const leaky: ConversationSecretStore = {
      reveal: async (ref, owner, kind) => {
        const row = rows.get(ref);
        if (row === undefined || !match(row, owner, kind)) throw new Error('refused');
        return row.value;
      },
    };
    return { store: leaky, seed: async (entry) => { rows.set(entry.ref, { owner: entry.ownerUserId, kind: entry.kind, value: entry.value }); return memory.seed(entry); } };
  };
}

describe('secretStoreViolations (the conformance catches a leaky adapter)', () => {
  it('passes the reference adapter', async () => {
    expect(await secretStoreViolations(memoryRig)).toEqual([]);
  });

  it('catches null used as a wildcard owner', async () => {
    const broken = await secretStoreViolations(leakyRig((row, owner, kind) => (owner === null || row.owner === owner) && row.kind === kind));
    expect(broken).toEqual(['null does NOT reach the secret of a user', 'null does NOT reach the webhook signing key of a user']);
  });

  it('catches a number that reaches an operator secret or another user\'s secret (owner ignored)', async () => {
    const broken = await secretStoreViolations(leakyRig((row, _owner, kind) => row.kind === kind));
    expect(broken).toEqual(expect.arrayContaining(['a user id does NOT reach an operator secret', 'a user id does NOT reach another user\'s secret', 'a user id does NOT reach another user\'s webhook signing key', 'null does NOT reach the secret of a user']));
  });

  it('catches an adapter that ignores the kind', async () => {
    const broken = await secretStoreViolations(leakyRig((row, owner) => row.owner === owner));
    expect(broken).toEqual(['the wrong kind is refused (a user secret)', 'the wrong kind is refused (an operator secret)', 'a webhook signing key is not handed out for another kind (a bot token read)', 'a bot token is not handed out as a webhook signing key']);
  });

  it('catches an adapter that answers an unknown reference, and one that refuses everything', async () => {
    const answering = async (): Promise<SecretStoreRig> => ({ store: { reveal: async () => 'anything' }, seed: async (entry) => entry.ref });
    expect(await secretStoreViolations(answering)).toContain('an unknown reference is refused');
    const refusing = async (): Promise<SecretStoreRig> => ({ store: { reveal: async () => { throw new Error('no'); } }, seed: async (entry) => entry.ref });
    expect(await secretStoreViolations(refusing)).toEqual(['a user reads his own secret, for its kind', 'the operator (null) reads an operator secret, for its kind', 'a user reads his own webhook signing key, for its kind']);
  });
});

/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Conformance of a `ConversationSecretStore` adapter (the contract of `ports.ts`): owner EXACT (`null` only the operator's rows, a number only that
// user's), purpose (`kind`) EXACT, everything else closed. An app runs it on its adapter, with its own seeding:
//
//   describeSecretStoreConformance(() => ({ store: new MyAdapter(secretService), seed: (entry) => secretService.create(...) }));
//
// A failing adapter hands something back where it must refuse (the secret leaks), or refuses where it must give the value.

import { afterEach, describe, expect, it } from '@jest/globals';
import { CONVERSATION_SECRET_KINDS, type ConversationSecretKind, type ConversationSecretStore } from '../ports';

/** One secret the rig stores for the cases (`ownerUserId` null = the operator's). */
export interface SeededSecret {
  ref: string;
  ownerUserId: number | null;
  kind: ConversationSecretKind;
  value: string;
}

/** The adapter under test and the way to put a secret into where it reads. `seed` returns the reference the adapter reads it by. */
export interface SecretStoreRig {
  store: ConversationSecretStore;
  seed(entry: SeededSecret): Promise<string>;
  close?(): Promise<void>;
}

export type SecretStoreRigFactory = () => SecretStoreRig | Promise<SecretStoreRig>;

const BOT = CONVERSATION_SECRET_KINDS.telegramBotToken;
const VAPID = CONVERSATION_SECRET_KINDS.webPushVapid;
const WEBHOOK = CONVERSATION_SECRET_KINDS.webhookSigningKey;
const USER_A = 41;
const USER_B = 42;

type Outcome = { resolved: true; value: unknown } | { resolved: false };

/** What a read did: it handed something back (whatever it is), or it refused (threw / rejected). */
async function outcomeOf(read: () => Promise<string>): Promise<Outcome> {
  try {
    return { resolved: true, value: await read() };
  } catch {
    return { resolved: false };
  }
}

interface Case {
  rule: string;
  /** The secret the case stores, and how it is read back. */
  seed: SeededSecret;
  read: { ownerUserId: number | null; kind: ConversationSecretKind; ref?: string };
  /** True: the read must give the value (a positive control: an adapter that refuses everything would pass the rest). */
  allowed: boolean;
}

const CASES: Case[] = [
  { rule: 'a user reads his own secret, for its kind', seed: { ref: 'a', ownerUserId: USER_A, kind: BOT, value: 'value-a' }, read: { ownerUserId: USER_A, kind: BOT }, allowed: true },
  { rule: 'the operator (null) reads an operator secret, for its kind', seed: { ref: 'op', ownerUserId: null, kind: VAPID, value: 'value-op' }, read: { ownerUserId: null, kind: VAPID }, allowed: true },
  { rule: 'null does NOT reach the secret of a user', seed: { ref: 'a', ownerUserId: USER_A, kind: BOT, value: 'value-a' }, read: { ownerUserId: null, kind: BOT }, allowed: false },
  { rule: 'a user id does NOT reach an operator secret', seed: { ref: 'op', ownerUserId: null, kind: BOT, value: 'value-op' }, read: { ownerUserId: USER_A, kind: BOT }, allowed: false },
  { rule: 'a user id does NOT reach another user\'s secret', seed: { ref: 'a', ownerUserId: USER_A, kind: BOT, value: 'value-a' }, read: { ownerUserId: USER_B, kind: BOT }, allowed: false },
  { rule: 'the wrong kind is refused (a user secret)', seed: { ref: 'a', ownerUserId: USER_A, kind: BOT, value: 'value-a' }, read: { ownerUserId: USER_A, kind: VAPID }, allowed: false },
  { rule: 'the wrong kind is refused (an operator secret)', seed: { ref: 'op', ownerUserId: null, kind: BOT, value: 'value-op' }, read: { ownerUserId: null, kind: VAPID }, allowed: false },
  { rule: 'an unknown reference is refused', seed: { ref: 'a', ownerUserId: USER_A, kind: BOT, value: 'value-a' }, read: { ownerUserId: USER_A, kind: BOT, ref: 'no-such-reference' }, allowed: false },
  // The signing key of a person's webhook (the notification lot): the owner is the person, never `null`.
  { rule: 'a user reads his own webhook signing key, for its kind', seed: { ref: 'w', ownerUserId: USER_A, kind: WEBHOOK, value: 'value-w' }, read: { ownerUserId: USER_A, kind: WEBHOOK }, allowed: true },
  { rule: 'null does NOT reach the webhook signing key of a user', seed: { ref: 'w', ownerUserId: USER_A, kind: WEBHOOK, value: 'value-w' }, read: { ownerUserId: null, kind: WEBHOOK }, allowed: false },
  { rule: 'a user id does NOT reach another user\'s webhook signing key', seed: { ref: 'w', ownerUserId: USER_A, kind: WEBHOOK, value: 'value-w' }, read: { ownerUserId: USER_B, kind: WEBHOOK }, allowed: false },
  { rule: 'a webhook signing key is not handed out for another kind (a bot token read)', seed: { ref: 'w', ownerUserId: USER_A, kind: WEBHOOK, value: 'value-w' }, read: { ownerUserId: USER_A, kind: BOT }, allowed: false },
  { rule: 'a bot token is not handed out as a webhook signing key', seed: { ref: 'a', ownerUserId: USER_A, kind: BOT, value: 'value-a' }, read: { ownerUserId: USER_A, kind: WEBHOOK }, allowed: false },
];

/** The rules of the contract the adapter breaks (empty = conforms). Runs every case on a fresh rig. */
export async function secretStoreViolations(factory: SecretStoreRigFactory): Promise<string[]> {
  const broken: string[] = [];
  for (const item of CASES) {
    const rig = await factory();
    try {
      const ref = await rig.seed(item.seed);
      const outcome = await outcomeOf(() => rig.store.reveal(item.read.ref ?? ref, item.read.ownerUserId, item.read.kind));
      const conforms = item.allowed ? outcome.resolved && outcome.value === item.seed.value : !outcome.resolved;
      if (!conforms) broken.push(item.rule);
    } finally {
      await rig.close?.();
    }
  }
  return broken;
}

/** The conformance suite of a `ConversationSecretStore` adapter: one test per rule, each on a fresh rig. */
export function describeSecretStoreConformance(factory: SecretStoreRigFactory, name = 'ConversationSecretStore'): void {
  describe(`${name} conforms to the secrets port (fail closed)`, () => {
    const rigs: SecretStoreRig[] = [];
    afterEach(async () => {
      for (const rig of rigs.splice(0)) await rig.close?.();
    });

    for (const item of CASES) {
      it(item.rule, async () => {
        const rig = await factory();
        rigs.push(rig);
        const ref = await rig.seed(item.seed);
        const outcome = await outcomeOf(() => rig.store.reveal(item.read.ref ?? ref, item.read.ownerUserId, item.read.kind));
        expect(outcome).toEqual(item.allowed ? { resolved: true, value: item.seed.value } : { resolved: false });
      });
    }

    it('says neither the reference nor the secret in the error it refuses with', async () => {
      const rig = await factory();
      rigs.push(rig);
      const ref = await rig.seed({ ref: 'leak-check', ownerUserId: USER_A, kind: BOT, value: 'value-that-must-not-leak' });
      const error = await rig.store.reveal(ref, USER_B, BOT).then(() => undefined, (caught: unknown) => caught);
      expect(error).toBeDefined();
      expect(String(error) + JSON.stringify(error, Object.getOwnPropertyNames(error as object))).not.toContain('value-that-must-not-leak');
    });
  });
}

/** The reference adapter the module's own specs use: an in-memory map that matches the owner (`null` included) and the kind EXACTLY. */
export class MemorySecretStore implements ConversationSecretStore {
  private readonly rows = new Map<string, SeededSecret>();

  seed(entry: SeededSecret): Promise<string> {
    this.rows.set(entry.ref, entry);
    return Promise.resolve(entry.ref);
  }

  async reveal(ref: string, ownerUserId: number | null, kind: ConversationSecretKind): Promise<string> {
    const row = this.rows.get(ref);
    if (row === undefined || row.ownerUserId !== ownerUserId || row.kind !== kind) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    return row.value;
  }
}

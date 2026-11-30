/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { hkdfSync } from 'node:crypto';
import { ChannelRefHasher, HKDF_LABEL_HANDLES, HKDF_LABEL_REFS, deriveKey, hkdfLabelButtonMac } from '../core/connectors/core/cjs';
import type { MacKey } from '../core/connectors/core/cjs';
import { LEGACY_EMPTY_SALT_ENV, STORAGE_SALT_FALLBACK } from '../../common/constants/crypt.constants';
import { legacyEmptySaltEnabled } from '../../common/services/CryptService';

/** Id of the button MAC key that signs (one character `[0-9a-z]`, it travels in every signed payload). Rotation: see the README. */
export const BUTTON_KEY_ID = 'a';

/**
 * `CRYPT_DB_MASTER_KEY` as bytes, decoded EXACTLY as `CryptService` does (hex when the trimmed value is even-length hex, else base64),
 * 32 bytes at least. Throws (a setup error, at startup) when missing or short; the message never holds the value.
 */
export function readMasterKey(env: Record<string, string | undefined> = process.env): Uint8Array {
  const input = env.CRYPT_DB_MASTER_KEY?.trim() ?? '';
  const master = /^[0-9a-fA-F]+$/.test(input) && input.length % 2 === 0 ? Buffer.from(input, 'hex') : Buffer.from(input, 'base64');
  if (master.length < 32) throw new Error('[conversation] CRYPT_DB_MASTER_KEY is missing or shorter than 32 bytes');
  return new Uint8Array(master);
}

/** `info` of the first HKDF step, which mixes the deployment salt into the master secret (the framework's own HKDF has no salt parameter). */
const DEPLOYMENT_SCOPE_INFO = 'vx.conversation.deployment.v1';

/** The setup error of a missing salt: names the variable, the commands that make one, the file to add it to and the cost of changing it later. Never holds a value. */
export const DERIVATION_SALT_SETUP_ERROR = [
  '[conversation] CRYPT_DB_DERIVATION_SALT is missing or empty: the app cannot start without it (the conversation keys are scoped by it).',
  '  Generate a value:  openssl rand -hex 32',
  `              or:  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`,
  '  Then add the line  CRYPT_DB_DERIVATION_SALT=<value>  to back/.env (dev: back/.env.dev; the desktop app generates it by itself).',
  `  An install whose line was PRESENT BUT BLANK before the salt became required: leave it blank and add ${LEGACY_EMPTY_SALT_ENV}=true (its encrypted data and keys stay readable).`,
  '  Keep it: changing it later invalidates every conversation key already issued (signed buttons, card handles, channel references).',
].join('\n');

/**
 * The deployment salt, REQUIRED: `CRYPT_DB_DERIVATION_SALT` as it is (UTF-8 bytes, as `CryptService` reads it). A missing, empty or whitespace-only
 * value throws a setup error (`DERIVATION_SALT_SETUP_ERROR`), with no fallback: two apps sharing `CRYPT_DB_MASTER_KEY` must never share these keys.
 * One exception, the legacy opt-in `CRYPT_DB_LEGACY_EMPTY_SALT=true` (an install that ran with a blank salt): a blank value then gives
 * `STORAGE_SALT_FALLBACK` (`web3c:db`), the salt these keys used for a blank value before the salt became required, so the buttons already
 * sent and the references already stored keep matching (`CryptService` takes the EMPTY salt in that case, as it did before).
 */
export function readDerivationSalt(env: Record<string, string | undefined> = process.env): Buffer {
  const value = env.CRYPT_DB_DERIVATION_SALT;
  if (value === undefined || value.trim() === '') {
    if (legacyEmptySaltEnabled(env)) return Buffer.from(STORAGE_SALT_FALLBACK, 'utf8');
    throw new Error(DERIVATION_SALT_SETUP_ERROR);
  }
  return Buffer.from(value, 'utf8');
}

/** The master secret scoped to the deployment: HKDF-SHA256(master, salt, `vx.conversation.deployment.v1`, 32 bytes). */
export function scopeMaster(master: Uint8Array, salt: Uint8Array): Uint8Array {
  return new Uint8Array(hkdfSync('sha256', master, salt, DEPLOYMENT_SCOPE_INFO, 32));
}

/**
 * The three purpose keys of the connector framework, derived by HKDF-SHA256 (`deriveKey` of the framework: `info` = `vcc.connectors.<label>`,
 * no salt of its own) from the host's master secret SCOPED to the deployment (`scopeMaster`: the master mixed with
 * `CRYPT_DB_DERIVATION_SALT` by a first HKDF), so apps that share a `CRYPT_DB_MASTER_KEY` still get unrelated keys and the same person is not
 * linkable across them by a handle or a channel reference. The labels the framework EXPORTS (`hkdfLabelButtonMac`, `HKDF_LABEL_HANDLES`,
 * `HKDF_LABEL_REFS`), never a string written here: the MAC key of the signed buttons, the key of the card handles, the key of the channel
 * references. Distinct keys: one never verifies for another, and none can equal a storage key of `CryptService` (`info` `web3c:db:<namespace>`,
 * with a salt). 32 bytes each, kept in memory, never stored nor traced. A rotation of the master key changes all three: the buttons
 * already sent stop verifying (generic refusal), the references already stored stop matching.
 */
@Injectable()
export class ConversationKeyService {
  private readonly master: Uint8Array;
  private readonly cache = new Map<string, Uint8Array>();
  private hasher?: ChannelRefHasher;

  constructor() {
    this.master = scopeMaster(readMasterKey(), readDerivationSalt());
  }

  private derive(label: string): Uint8Array {
    const cached = this.cache.get(label);
    if (cached !== undefined) return cached;
    const key = deriveKey(this.master, label);
    this.cache.set(label, key);
    return key;
  }

  /** The MAC key of the signed buttons whose keyring id is `keyId`. */
  buttonMacKey(keyId: string): Uint8Array {
    return this.derive(hkdfLabelButtonMac(keyId));
  }

  /** The keyring of the button MAC: the first key signs, every key verifies. */
  buttonKeyring(): MacKey[] {
    return [{ id: BUTTON_KEY_ID, secret: this.buttonMacKey(BUTTON_KEY_ID) }];
  }

  /** The key of the 12-character card handles. */
  handleKey(): Uint8Array {
    return this.derive(HKDF_LABEL_HANDLES);
  }

  /** The key of the keyed channel references (`ChannelRefHasher`). */
  refKey(): Uint8Array {
    return this.derive(HKDF_LABEL_REFS);
  }

  /** The keyed hasher of the channel references (`r1:` + HMAC): never the raw id of a chat, an address, a message. */
  refHasher(): ChannelRefHasher {
    this.hasher ??= new ChannelRefHasher(this.refKey());
    return this.hasher;
  }
}

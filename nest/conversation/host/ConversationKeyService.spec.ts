/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createHmac, hkdfSync } from 'node:crypto';
import { HKDF_LABEL_HANDLES, HKDF_LABEL_REFS, deriveKey, hkdfLabelButtonMac } from '../core/connectors/core/cjs';
import { STORAGE_SALT_FALLBACK } from '../../common/constants/crypt.constants';
import { BUTTON_KEY_ID, ConversationKeyService, readDerivationSalt, readMasterKey, scopeMaster } from './ConversationKeyService';

const MASTER_HEX = '0f'.repeat(32);
const SALT_A = 'salt-a-deployment';
const SALT_B = 'salt-b-deployment';
const saved = { master: process.env.CRYPT_DB_MASTER_KEY, salt: process.env.CRYPT_DB_DERIVATION_SALT };
const restore = (name: 'CRYPT_DB_MASTER_KEY' | 'CRYPT_DB_DERIVATION_SALT', value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
beforeEach(() => {
  process.env.CRYPT_DB_DERIVATION_SALT = SALT_A;
});
afterEach(() => {
  restore('CRYPT_DB_MASTER_KEY', saved.master);
  restore('CRYPT_DB_DERIVATION_SALT', saved.salt);
});

/**
 * The reference derivation, written out: the master mixed with the deployment salt (HKDF-SHA256, `info` `vx.conversation.deployment.v1`), then
 * the framework's HKDF-SHA256 (no salt, `info` = `vcc.connectors.<label>`), 32 bytes each.
 */
const reference = (master: string, salt: string, label: string): string => {
  const scoped = hkdfSync('sha256', Buffer.from(master, 'hex'), Buffer.from(salt, 'utf8'), 'vx.conversation.deployment.v1', 32);
  return Buffer.from(hkdfSync('sha256', Buffer.from(scoped), new Uint8Array(0), `vcc.connectors.${label}`, 32)).toString('hex');
};
const hex = (key: Uint8Array): string => Buffer.from(key).toString('hex');

describe('ConversationKeyService', () => {
  it('derives exactly the reference keys, with the labels the framework exports', () => {
    process.env.CRYPT_DB_MASTER_KEY = MASTER_HEX;
    const keys = new ConversationKeyService();
    expect(hkdfLabelButtonMac('a')).toBe('buttons.a');
    expect(HKDF_LABEL_HANDLES).toBe('handles');
    expect(HKDF_LABEL_REFS).toBe('refs');
    expect(hex(keys.buttonMacKey('a'))).toBe(reference(MASTER_HEX, SALT_A, 'buttons.a'));
    expect(hex(keys.handleKey())).toBe(reference(MASTER_HEX, SALT_A, 'handles'));
    expect(hex(keys.refKey())).toBe(reference(MASTER_HEX, SALT_A, 'refs'));
    expect(hex(keys.refKey())).toBe(hex(deriveKey(scopeMaster(readMasterKey(), Buffer.from(SALT_A)), HKDF_LABEL_REFS)));
  });

  it('matches golden vectors, frozen 2026-11-30 before any button shipped (a changed label, salt or info string would invalidate every button and reference already issued)', () => {
    process.env.CRYPT_DB_MASTER_KEY = MASTER_HEX;
    const keys = new ConversationKeyService();
    expect(hex(keys.buttonMacKey('a'))).toBe('6d77c55da356af63053527da4955851b1eb63ecfcd50589e4d9af5543ff7719d');
    expect(hex(keys.handleKey())).toBe('d306a1cce93703e6b3efa45cc0f538bb04eea4c942d79c2c2183680cd225ff41');
    expect(hex(keys.refKey())).toBe('81836a007d63c1f75d6adcb55d8436685ea2c0726c857afb23cc7faad1a1d458');
  });

  it('gives unrelated keys to two deployments that share the master key (another salt, another button, handle and reference key)', () => {
    process.env.CRYPT_DB_MASTER_KEY = MASTER_HEX;
    const a = new ConversationKeyService();
    process.env.CRYPT_DB_DERIVATION_SALT = SALT_B;
    const b = new ConversationKeyService();
    expect(hex(b.buttonMacKey('a'))).toBe('fdf4ef5587f87c56cf317e2bb849b057f81ae9955dce519683d6f415425c72d8');
    expect(hex(b.handleKey())).toBe('962b244fd359f9f5b9f9e34e213bfd73b3b688720f1f76baa255c0522cd1cdea');
    expect(hex(b.refKey())).toBe('8b81f6ba3925dbe59248756cd3bbcd48c90c597ff9f3be07bca60cc009ee9e16');
    for (const [left, right] of [[a.buttonMacKey('a'), b.buttonMacKey('a')], [a.handleKey(), b.handleKey()], [a.refKey(), b.refKey()]]) expect(hex(left)).not.toBe(hex(right));
    // The same person on the same channel is not linkable across the two apps by their references.
    expect(a.refHasher().ref('telegram', '42')).not.toBe(b.refHasher().ref('telegram', '42'));
  });

  it('chooses the salt like CryptService (the variable as it is, else its built-in constant); an empty value counts as absent', () => {
    expect(readDerivationSalt({ CRYPT_DB_DERIVATION_SALT: ' keep spaces ' })).toEqual({ salt: Buffer.from(' keep spaces '), configured: true });
    for (const absent of [undefined, '']) expect(readDerivationSalt({ CRYPT_DB_DERIVATION_SALT: absent })).toEqual({ salt: Buffer.from(STORAGE_SALT_FALLBACK), configured: false });
    process.env.CRYPT_DB_MASTER_KEY = MASTER_HEX;
    delete process.env.CRYPT_DB_DERIVATION_SALT;
    expect(hex(new ConversationKeyService().handleKey())).toBe('c38a58e069e9583e75d996ba1383b87763b5e2f9f7d64e9d772e23f443226a0e');
    process.env.CRYPT_DB_DERIVATION_SALT = '';
    expect(hex(new ConversationKeyService().handleKey())).toBe('c38a58e069e9583e75d996ba1383b87763b5e2f9f7d64e9d772e23f443226a0e');
  });

  it('warns once at startup, in production only, when no salt is set (and never says a key)', () => {
    process.env.CRYPT_DB_MASTER_KEY = MASTER_HEX;
    delete process.env.CRYPT_DB_DERIVATION_SALT;
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const env = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'test';
      new ConversationKeyService();
      expect(warn).not.toHaveBeenCalled();
      process.env.NODE_ENV = 'production';
      new ConversationKeyService();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('CRYPT_DB_DERIVATION_SALT');
      process.env.CRYPT_DB_DERIVATION_SALT = SALT_A;
      new ConversationKeyService();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      process.env.NODE_ENV = env;
      warn.mockRestore();
    }
  });

  it('gives distinct 32-byte keys per purpose and per button key id, stable across calls', () => {
    process.env.CRYPT_DB_MASTER_KEY = MASTER_HEX;
    const keys = new ConversationKeyService();
    const all = [keys.buttonMacKey('a'), keys.buttonMacKey('b'), keys.handleKey(), keys.refKey()].map(hex);
    expect(new Set(all).size).toBe(4);
    for (const key of all) expect(key).toHaveLength(64);
    expect(hex(keys.handleKey())).toBe(all[2]);
    expect(keys.buttonKeyring()).toEqual([{ id: BUTTON_KEY_ID, secret: keys.buttonMacKey(BUTTON_KEY_ID) }]);
  });

  it('shares nothing with the storage keys of CryptService (other info, other salt) nor between two master keys', () => {
    process.env.CRYPT_DB_MASTER_KEY = MASTER_HEX;
    const mine = hex(new ConversationKeyService().handleKey());
    const storage = Buffer.from(hkdfSync('sha256', Buffer.from(MASTER_HEX, 'hex'), Buffer.from('some-salt'), Buffer.from('web3c:db:handles'), 32)).toString('hex');
    expect(mine).not.toBe(storage);
    process.env.CRYPT_DB_MASTER_KEY = '1e'.repeat(32);
    expect(hex(new ConversationKeyService().handleKey())).not.toBe(mine);
  });

  it('keys a reference by the ref key: the same raw id gives the same reference, another master gives another', () => {
    process.env.CRYPT_DB_MASTER_KEY = MASTER_HEX;
    const keys = new ConversationKeyService();
    const ref = keys.refHasher().ref('telegram', '42');
    expect(ref).toMatch(/^r1:[A-Za-z0-9_-]{43}$/);
    expect(keys.refHasher().ref('telegram', '42')).toBe(ref);
    expect(keys.refHasher().ref('telegram', '43')).not.toBe(ref);
    // The framework's own construction, from the reference key: HMAC over length-prefixed (channel, id).
    const expected = createHmac('sha256', Buffer.from(reference(MASTER_HEX, SALT_A, 'refs'), 'hex')).update('vcc.ref.v1|8:telegram|2:42', 'utf8').digest('base64url');
    expect(ref).toBe(`r1:${expected}`);
  });

  it('refuses to start without a master key, or with one shorter than 32 bytes, and never says the value', () => {
    for (const value of [undefined, '', '   ', 'abcd', '0f'.repeat(31), Buffer.alloc(16, 1).toString('base64')]) {
      if (value === undefined) delete process.env.CRYPT_DB_MASTER_KEY;
      else process.env.CRYPT_DB_MASTER_KEY = value;
      expect(() => new ConversationKeyService()).toThrow('[conversation] CRYPT_DB_MASTER_KEY is missing or shorter than 32 bytes');
    }
    process.env.CRYPT_DB_MASTER_KEY = '0f'.repeat(31);
    try {
      new ConversationKeyService();
    } catch (error) {
      expect(String(error)).not.toContain('0f0f');
    }
  });

  it('reads the master key like CryptService: hex when it is even-length hex, else base64, trimmed', () => {
    const bytes = Buffer.alloc(32, 7);
    expect(Buffer.from(readMasterKey({ CRYPT_DB_MASTER_KEY: bytes.toString('hex') })).equals(bytes)).toBe(true);
    expect(Buffer.from(readMasterKey({ CRYPT_DB_MASTER_KEY: `  ${bytes.toString('base64')}\n` })).equals(bytes)).toBe(true);
    // 64 hex characters of an ODD-length-free string that is also valid base64 is read as hex, never as base64.
    expect(readMasterKey({ CRYPT_DB_MASTER_KEY: 'ab'.repeat(32) })).toHaveLength(32);
  });
});

/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { afterAll, describe, expect, it, beforeEach } from '@jest/globals';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';
import { inflateSync } from 'zlib';
import { CryptService, DERIVATION_SALT_REQUIRED_ERROR, legacyEmptySaltEnabled, readStorageDerivationSalt } from './CryptService';
import {
  TRANSPORT_PAYLOAD_FLAG_DEFLATE,
  TRANSPORT_PAYLOAD_FLAG_NONE,
  TRANSPORT_PAYLOAD_SEPARATOR,
  TRANSPORT_PAYLOAD_VERSION,
  TRANSPORT_PAYLOAD_VERSION_LEGACY,
  STORAGE_SALT_FALLBACK,
  LEGACY_EMPTY_SALT_ENV,
} from '../constants/crypt.constants';

describe('CryptService — transport (compress-then-encrypt, PERFORMANCE_PLAN.md §2.3)', () => {
  let service: CryptService;
  let sessionKey: Buffer;

  beforeEach(() => {
    process.env.CRYPT_DB_MASTER_KEY = randomBytes(32).toString('base64');
    process.env.CRYPT_DB_DERIVATION_SALT = 'spec-salt';
    service = new CryptService();
    sessionKey = randomBytes(32);
  });

  // A payload well above any sane threshold, whose repetition makes deflate's win obvious
  // and whose JSON compresses reliably (guards against flaky "did it actually shrink?" asserts).
  const bigValue = { series: Array.from({ length: 500 }, (_, i) => ({ t: i, v: 42.5 })) };
  const smallValue = { ok: true };

  it('round-trips with compression requested and above threshold', () => {
    const payload = service.encryptForTransport(bigValue, sessionKey, { deflate: true, thresholdBytes: 64 });
    expect(payload.split(TRANSPORT_PAYLOAD_SEPARATOR)).toHaveLength(5);
    expect(payload.startsWith(`${TRANSPORT_PAYLOAD_VERSION}${TRANSPORT_PAYLOAD_SEPARATOR}${TRANSPORT_PAYLOAD_FLAG_DEFLATE}`)).toBe(true);
    expect(service.decryptFromTransport(payload, sessionKey)).toEqual(bigValue);
  });

  it('round-trips with compression disabled (client did not announce support)', () => {
    const payload = service.encryptForTransport(bigValue, sessionKey, { deflate: false });
    const segments = payload.split(TRANSPORT_PAYLOAD_SEPARATOR);
    expect(segments).toHaveLength(5);
    expect(segments[1]).toBe(TRANSPORT_PAYLOAD_FLAG_NONE);
    expect(service.decryptFromTransport(payload, sessionKey)).toEqual(bigValue);
  });

  it('does not compress a payload under the configured threshold even when deflate is requested', () => {
    const uncompressedPayload = service.encryptForTransport(smallValue, sessionKey, {
      deflate: true,
      thresholdBytes: 1024,
    });
    const segments = uncompressedPayload.split(TRANSPORT_PAYLOAD_SEPARATOR);
    expect(segments[1]).toBe(TRANSPORT_PAYLOAD_FLAG_NONE);
    expect(service.decryptFromTransport(uncompressedPayload, sessionKey)).toEqual(smallValue);
  });

  it('produces a smaller ciphertext when deflate is applied to a compressible payload', () => {
    const compressed = service.encryptForTransport(bigValue, sessionKey, { deflate: true, thresholdBytes: 0 });
    const uncompressed = service.encryptForTransport(bigValue, sessionKey, { deflate: false });
    expect(compressed.length).toBeLessThan(uncompressed.length);
  });

  it('writes the legacy v1 4-segment format when the caller requests it (unannounced/old client)', () => {
    const payload = service.encryptForTransport(bigValue, sessionKey, { legacy: true, deflate: true });
    const segments = payload.split(TRANSPORT_PAYLOAD_SEPARATOR);
    expect(segments).toHaveLength(4);
    expect(segments[0]).toBe(TRANSPORT_PAYLOAD_VERSION_LEGACY);
    // legacy format never compresses even if `deflate: true` was (incorrectly) passed alongside it
    expect(service.decryptFromTransport(payload, sessionKey)).toEqual(bigValue);
  });

  it('still decrypts a payload produced with the default (no options) call — back-compat for existing callers', () => {
    const payload = service.encryptForTransport(bigValue, sessionKey);
    expect(service.decryptFromTransport(payload, sessionKey)).toEqual(bigValue);
  });

  it('rejects a payload with an unsupported version', () => {
    const payload = service.encryptForTransport(bigValue, sessionKey);
    const segments = payload.split(TRANSPORT_PAYLOAD_SEPARATOR);
    segments[0] = 'v99';
    expect(() => service.decryptFromTransport(segments.join(TRANSPORT_PAYLOAD_SEPARATOR), sessionKey)).toThrow(
      /Unsupported transport payload version/,
    );
  });

  it('uses zlib deflate (RFC1950), not raw deflate — the exact format DecompressionStream(\'deflate\') expects', () => {
    const payload = service.encryptForTransport(bigValue, sessionKey, { deflate: true, thresholdBytes: 0 });
    const segments = payload.split(TRANSPORT_PAYLOAD_SEPARATOR);
    expect(segments[1]).toBe(TRANSPORT_PAYLOAD_FLAG_DEFLATE);

    // Decrypt manually (bypassing decryptFromTransport's own inflate) to assert independently
    // that the compressed bytes are genuinely zlib-wrapped deflate, not raw deflate or gzip.
    const [, , ivB64, cipherB64, tagB64] = segments;
    const decipher = createDecipheriv('aes-256-gcm', sessionKey, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(cipherB64, 'base64')), decipher.final()]);
    // inflateSync (zlib/RFC1950) must succeed; inflateRawSync would throw or mis-decode this input.
    const inflated = inflateSync(decrypted);
    expect(JSON.parse(inflated.toString('utf8'))).toEqual({ v: bigValue });
  });
});

describe('CryptService — async transport encryption', () => {
  let service: CryptService;
  let sessionKey: Buffer;
  const bigValue = { series: Array.from({ length: 2000 }, (_, i) => ({ t: 1_700_000_000 + i * 86_400, v: Math.sin(i) })) };

  beforeEach(() => {
    process.env.CRYPT_DB_MASTER_KEY = randomBytes(32).toString('base64');
    process.env.CRYPT_DB_DERIVATION_SALT = 'spec-salt';
    service = new CryptService();
    sessionKey = randomBytes(32);
  });

  it('emits the same v2 wire format as the sync variant, decodable by decryptFromTransport', async () => {
    const payload = await service.encryptForTransportAsync(bigValue, sessionKey, { deflate: true, thresholdBytes: 0 });
    const segments = payload.split(TRANSPORT_PAYLOAD_SEPARATOR);
    expect(segments).toHaveLength(5);
    expect(segments[0]).toBe(TRANSPORT_PAYLOAD_VERSION);
    expect(segments[1]).toBe(TRANSPORT_PAYLOAD_FLAG_DEFLATE);
    expect(service.decryptFromTransport(payload, sessionKey)).toEqual(bigValue);
  });

  it('honours legacy and the threshold like the sync variant', async () => {
    const legacy = await service.encryptForTransportAsync(bigValue, sessionKey, { legacy: true, deflate: true });
    expect(legacy.split(TRANSPORT_PAYLOAD_SEPARATOR)).toHaveLength(4);
    expect(legacy.split(TRANSPORT_PAYLOAD_SEPARATOR)[0]).toBe(TRANSPORT_PAYLOAD_VERSION_LEGACY);
    const small = await service.encryptForTransportAsync({ ok: true }, sessionKey, { deflate: true, thresholdBytes: 1024 });
    expect(small.split(TRANSPORT_PAYLOAD_SEPARATOR)[1]).toBe(TRANSPORT_PAYLOAD_FLAG_NONE);
    expect(service.decryptFromTransport(legacy, sessionKey)).toEqual(bigValue);
  });
});

describe('CryptService — required derivation salt', () => {
  const saved = process.env.CRYPT_DB_DERIVATION_SALT;
  const master = randomBytes(32).toString('base64');

  beforeEach(() => {
    process.env.CRYPT_DB_MASTER_KEY = master;
  });

  afterAll(() => {
    if (saved === undefined) delete process.env.CRYPT_DB_DERIVATION_SALT;
    else process.env.CRYPT_DB_DERIVATION_SALT = saved;
  });

  it('refuses to build without a salt (missing, empty or blank), with the setup message and no fallback', () => {
    for (const absent of [undefined, '', '   ', '\n\t']) {
      expect(() => readStorageDerivationSalt({ CRYPT_DB_DERIVATION_SALT: absent })).toThrow(DERIVATION_SALT_REQUIRED_ERROR);
      if (absent === undefined) delete process.env.CRYPT_DB_DERIVATION_SALT;
      else process.env.CRYPT_DB_DERIVATION_SALT = absent;
      expect(() => new CryptService()).toThrow(DERIVATION_SALT_REQUIRED_ERROR);
    }
  });

  it('names the variable, the command, the files and the legacy salt, never a key', () => {
    for (const part of ['CRYPT_DB_DERIVATION_SALT=<value>', 'openssl rand -hex 32', 'back/.env', 'back/.env.dev', `CRYPT_DB_DERIVATION_SALT=${STORAGE_SALT_FALLBACK}`]) {
      expect(DERIVATION_SALT_REQUIRED_ERROR).toContain(part);
    }
    expect(DERIVATION_SALT_REQUIRED_ERROR).not.toContain(master);
  });

  it('names both legacy cases: absent → web3c:db, present but blank → the opt-in', () => {
    expect(DERIVATION_SALT_REQUIRED_ERROR).toContain(`${LEGACY_EMPTY_SALT_ENV}=true`);
    expect(DERIVATION_SALT_REQUIRED_ERROR).toMatch(/ABSENT[^\n]*web3c:db/);
    expect(DERIVATION_SALT_REQUIRED_ERROR).toMatch(/BLANK[^\n]*CRYPT_DB_LEGACY_EMPTY_SALT=true/);
  });

  describe('CRYPT_DB_LEGACY_EMPTY_SALT (install that ran with a blank salt)', () => {
    const savedOptIn = process.env[LEGACY_EMPTY_SALT_ENV];
    afterAll(() => {
      if (savedOptIn === undefined) delete process.env[LEGACY_EMPTY_SALT_ENV];
      else process.env[LEGACY_EMPTY_SALT_ENV] = savedOptIn;
    });

    /** A payload as the former code wrote it with `CRYPT_DB_DERIVATION_SALT=` (blank): the storage key salted by the random per-value salt ALONE. */
    const formerBlankSaltPayload = (value: unknown, namespace: string): string => {
      const salt = randomBytes(16);
      const iv = randomBytes(12);
      const key = Buffer.from(hkdfSync('sha256', Buffer.from(master, 'base64'), salt, Buffer.from(`web3c:db:${namespace}`, 'utf8'), 32));
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(namespace, 'utf8'));
      const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify({ v: value }), 'utf8')), cipher.final()]);
      return ['v1', salt, iv, cipher.getAuthTag(), ciphertext].map((part) => (typeof part === 'string' ? part : part.toString('base64'))).join(':');
    };

    it('with the opt-in, a blank salt is the empty salt the former code used: its payloads decrypt', () => {
      const payload = formerBlankSaltPayload({ token: 'probe' }, 'module_config');
      process.env[LEGACY_EMPTY_SALT_ENV] = 'true';
      for (const blank of [undefined, '']) {
        if (blank === undefined) delete process.env.CRYPT_DB_DERIVATION_SALT;
        else process.env.CRYPT_DB_DERIVATION_SALT = blank;
        expect(new CryptService().decryptFromStorage(payload, 'module_config')).toEqual({ token: 'probe' });
      }
      expect(readStorageDerivationSalt({ CRYPT_DB_DERIVATION_SALT: '', [LEGACY_EMPTY_SALT_ENV]: ' TRUE ' })).toEqual(Buffer.alloc(0));
    });

    it('without the opt-in (or another value) a blank salt still throws, and the former payload never opens with web3c:db', () => {
      const payload = formerBlankSaltPayload('probe', 'ns');
      for (const optIn of [undefined, '', 'false', '1', 'yes']) {
        expect(() => readStorageDerivationSalt({ CRYPT_DB_DERIVATION_SALT: '', [LEGACY_EMPTY_SALT_ENV]: optIn })).toThrow(DERIVATION_SALT_REQUIRED_ERROR);
      }
      delete process.env[LEGACY_EMPTY_SALT_ENV];
      process.env.CRYPT_DB_DERIVATION_SALT = '';
      expect(() => new CryptService()).toThrow(DERIVATION_SALT_REQUIRED_ERROR);
      process.env.CRYPT_DB_DERIVATION_SALT = STORAGE_SALT_FALLBACK;
      expect(() => new CryptService().decryptFromStorage(payload, 'ns')).toThrow();
    });

    it('is ignored when the salt has a value', () => {
      expect(readStorageDerivationSalt({ CRYPT_DB_DERIVATION_SALT: 'set', [LEGACY_EMPTY_SALT_ENV]: 'true' })).toEqual(Buffer.from('set'));
      expect(legacyEmptySaltEnabled({ [LEGACY_EMPTY_SALT_ENV]: 'true' })).toBe(true);
      expect(legacyEmptySaltEnabled({})).toBe(false);
    });
  });

  it('keeps the salt as it is (no trim) and scopes the storage keys by it', () => {
    expect(readStorageDerivationSalt({ CRYPT_DB_DERIVATION_SALT: ' keep ' })).toEqual(Buffer.from(' keep '));
    process.env.CRYPT_DB_DERIVATION_SALT = STORAGE_SALT_FALLBACK;
    const payload = new CryptService().encryptForStorage('probe', 'ns');
    expect(new CryptService().decryptFromStorage(payload, 'ns')).toBe('probe');
    process.env.CRYPT_DB_DERIVATION_SALT = 'another-salt';
    expect(() => new CryptService().decryptFromStorage(payload, 'ns')).toThrow();
  });
});

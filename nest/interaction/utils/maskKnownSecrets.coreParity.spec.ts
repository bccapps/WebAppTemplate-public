/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * DP-11 (P6, lot H2a): `maskKnownSecrets` against the core's `util maskSecrets`, and the behaviour fleetforge-gateway relies on.
 * fleetforge's `LaunchSummaryBuilder.completeSummary` REFUSES to ask an approval question whose text `maskKnownSecrets` would change
 * (`texts.some((text) => text !== text.trim() || maskKnownSecrets(text) !== text)`): so an ordinary launch-summary text must come back
 * IDENTICAL, and a secret must still be changed. Secret-shaped samples are built at run time (no secret-shaped literal in the repository).
 */
import { beforeAll, describe, expect, it } from '@jest/globals';
import { loadConversationCore } from '../conversation/loadConversationCore';
import { SECRET_MASK, maskKnownSecrets } from './maskKnownSecrets';

type Util = Awaited<ReturnType<typeof loadConversationCore>>['facade']['util'];
let util: Util;
beforeAll(async () => {
  util = (await loadConversationCore()).facade.util;
});

const coreMask = (text: string): string => (util({ fn: 'maskSecrets', text }) as { text: string }).text;
const A = (n: number): string => 'A'.repeat(n);
const keyBegin = (label: string): string => `-----BEGIN ${label}PRIVATE KEY-----`;
const keyEnd = (label: string): string => `-----END ${label}PRIVATE KEY-----`;

/** Every shape the masker knows, in context. */
const SECRETS: readonly string[] = [
  `key sk-${A(24)} end`,
  `anthropic sk-ant-${A(30)}`,
  `stripe sk_live_${A(16)} and rk_test_${A(20)}`,
  `gh ghp_${A(20)} gho_${A(22)} ghu_${A(20)} ghs_${A(20)} ghr_${A(20)}`,
  `pat github_pat_${A(22)}`,
  `gl glpat-${A(20)}`,
  `slack xoxb-${A(12)} xoxp-${A(12)}`,
  `aws AKIA${'B'.repeat(16)} done`,
  `google AIza${A(35)}`,
  `hub ac_live_${A(16)}`,
  `hook whsec_${A(16)}`,
  `bot 123456789:${A(35)}`,
  `jwt eyJ${A(10)}.eyJ${A(10)}.${A(10)}`,
  `jwt after a dot a.eyJ${A(10)}.eyJ${A(10)}.${A(10)} and a quote "eyJ${A(10)}.eyJ${A(10)}.${A(10)}"`,
  `jwt twice eyJ${A(10)}.eyJ${A(10)}.${A(10)} eyJ${A(11)}.eyJ${A(11)}.${A(11)}`,
  `discord M${A(22)}.${'b'.repeat(6)}.${'C_'.repeat(14)} done`,
  `discord N${A(25)}.${'Y-_Zab'}.${'q'.repeat(38)}.`,
  `meta EAA${'x9'.repeat(40)} done`,
  `meta token=EAA${A(80)}&x=1`,
  `meta two EAA${A(80)} EAA${A(90)}`,
  `header Bearer ${'abcdefghij'.repeat(3)}`,
  `header bearer ${'abcdefghij'.repeat(3)}`,
  `header Basic ${'dXNlcjpwYXNz'.repeat(3)}`,
  `header Token ${'abcdefghij'.repeat(3)}`,
  `Authorization:   Bearer   ${'abcdefghij'.repeat(3)}`,
  `twice sk-${A(24)} sk-${A(30)}`,
  `${keyBegin('')} body ${keyEnd('')}`,
  `a ${keyBegin('RSA ')} x ${keyEnd('RSA ')} b ${keyBegin('EC ')} y ${keyEnd('EC ')} c`,
  `${keyBegin('')}\n\nmulti\nline\n${keyEnd('')} after sk-${A(24)}`,
  `${keyBegin('')} one ${keyBegin('')} two ${keyEnd('')} tail`,
];

/** Edges of the private-key block: no end, end alone, end before begin, mismatched labels, empty body. */
const KEY_EDGES: readonly string[] = [
  `${keyBegin('')} no end`,
  `${keyEnd('')} before ${keyBegin('')}`,
  `${keyBegin('')} x ${keyEnd('EC ')}`,
  `${keyBegin('')}${keyEnd('')}`,
  `-----BEGIN private key----- ${keyEnd('')}`,
  `${keyBegin('')} ${keyBegin('')} ${keyBegin('')} ${keyEnd('')} ${keyEnd('')}`,
];

/** Text that is dotted or starts like a token and must be left alone. */
const ORDINARY_DOTTED: readonly string[] = [
  'Version 1.2.3 of the app, see www.example.org/docs.html',
  'org.springframework.boot.autoconfigure.SpringBootApplication',
  'report.final.v2.pdf and archive.tar.gz',
  'a.b.c and 192.168.100.200 and v10.20.30',
  `A${A(23)}.${'b'.repeat(6)}.${'C'.repeat(30)}`,
  `M${A(21)}.${'b'.repeat(6)}.${'C'.repeat(30)}`,
  `M${A(23)}.${'b'.repeat(5)}.${'C'.repeat(30)}`,
  `EAA${A(19)}`,
  `EAA${A(79)}`,
  'EAAB is a word, so is EAAAA',
  `UklGRg/EAA${A(100)}`,
  `x+EAA${A(100)}`,
  `EAA${A(100)}+${A(10)}`,
  `EAA${A(100)}=`,
  `a-eyJ${A(10)}.eyJ${A(10)}.${A(10)}`,
  `_eyJ${A(10)}.eyJ${A(10)}.${A(10)}`,
  'nothing secret here: 12345 and sk-short',
  'Bearer token expired, Basic auth failed, Token rotation done',
];

describe('maskKnownSecrets against the core util maskSecrets (DP-11 parity)', () => {
  it('gives the same text on every secret shape, in context', () => {
    for (const sample of SECRETS) expect({ sample, masked: maskKnownSecrets(sample) }).toEqual({ sample, masked: coreMask(sample) });
  });

  it('gives the same text on the private-key edge cases', () => {
    for (const sample of KEY_EDGES) expect({ sample, masked: maskKnownSecrets(sample) }).toEqual({ sample, masked: coreMask(sample) });
    expect(maskKnownSecrets(`${keyBegin('')} one ${keyBegin('')} two ${keyEnd('')} tail`)).toBe(`${SECRET_MASK} tail`);
    expect(maskKnownSecrets(`${keyBegin('')} no end`)).toBe(`${keyBegin('')} no end`);
  });

  it('gives the same text, unchanged, on ordinary dotted or token-like text', () => {
    for (const sample of ORDINARY_DOTTED) {
      expect(maskKnownSecrets(sample)).toBe(sample);
      expect(coreMask(sample)).toBe(sample);
    }
  });

  it('gives the same text on hostile runs (a token shape cut short and repeated, a private-key marker with no end)', () => {
    const units = ['eyJ-', 'eyJ.', 'sk-a-', 'ghp_', 'xox-', 'AIza-', 'whsec_', '123456-1:', `M${A(22)}.bbbbbb.`, 'EAA', `EAA${A(79)}-`, 'Bearer ', `bearer ${A(19)} `, 'Token ', `${keyBegin('')} `, `${keyEnd('')} `];
    for (const unit of units) {
      const text = unit.repeat(Math.ceil(65_536 / unit.length));
      expect({ unit, same: maskKnownSecrets(text) === coreMask(text) }).toEqual({ unit, same: true });
    }
  });

  it('both are idempotent, and neither leaves a secret of the samples in its output', () => {
    for (const sample of SECRETS) {
      for (const mask of [maskKnownSecrets, coreMask]) {
        const once = mask(sample);
        expect(mask(once)).toBe(once);
        expect(once).toContain(SECRET_MASK);
        expect(once).not.toMatch(/A{16}|B{16}|abcdefghijabcdefghij/);
      }
    }
  });

  it('the core refuses a text over 1 MiB (INVALID_REQUEST): the module keeps the TS masker for such a text (safeText)', () => {
    const big = `sk-${A(24)}${'x'.repeat(1024 * 1024)}`;
    expect(() => util({ fn: 'maskSecrets', text: big })).toThrow();
    expect(maskKnownSecrets(big).startsWith(SECRET_MASK)).toBe(true);
  });
});

/**
 * What fleetforge-gateway's `completeSummary` needs of `maskKnownSecrets`: the texts of a launch summary (titles, repository, branch, commit,
 * paths, URLs, environment-variable names, versions) are returned UNCHANGED, so the approval question is asked; a text that carries a secret
 * is changed, so no question is asked. A change of the masker that alters one of these ordinary texts would silently stop such approvals.
 */
describe('maskKnownSecrets as fleetforge-gateway relies on it (non-regression)', () => {
  const sha = 'a'.repeat(7) + '0123456789'.repeat(3) + 'abc';
  const LAUNCH_SUMMARY_TEXTS: readonly string[] = [
    'Launch agent "release-bot" on fleet "production"',
    'Repository',
    'acme/payments-service',
    'feature/FF-1234-add-retry_with-backoff',
    'refs/heads/release/2026.11.30',
    sha,
    sha.slice(0, 12),
    `https://github.com/acme/payments-service/commit/${sha}`,
    'Fix the flaky test in services/payments/RetryPolicy.spec.ts (see #482)',
    'NODE_ENV=production DATABASE_POOL_SIZE=20 LOG_LEVEL=info',
    'npm run build && npm test -- --runInBand',
    'ghcr.io/acme/payments-service:1.42.0-rc.1',
    'Runner image sha256:' + '0123456789abcdef'.repeat(4),
    'Started 2026-11-30T08:12:45.123Z by owner@example.org from 192.168.10.20',
    '3 environment variables will be exposed to the run (names only)',
    'Token budget: 200000, Bearer-style auth is not used',
    'Basic plan, Token bucket, Bearer: none',
    'sk-learn is installed, sk-short is not a key',
    'com.acme.payments.service.RetryPolicyConfiguration',
    '550e8400-e29b-41d4-a716-446655440000',
    'Ünïcode, émojis 🙂 and 日本語 stay as they are',
  ];

  it('returns every ordinary launch-summary text identical (and trimmed text stays trimmed)', () => {
    for (const text of LAUNCH_SUMMARY_TEXTS) {
      expect({ text, same: maskKnownSecrets(text) === text }).toEqual({ text, same: true });
      expect(text).toBe(text.trim());
    }
  });

  it('changes a text that holds a secret, so the summary is refused (`masked_value`)', () => {
    for (const secret of [`token sk-${A(24)} in the command line`, `API_KEY=ghp_${A(24)}`, `postgres://u:p@h/db?auth=Bearer ${'abcdefghij'.repeat(3)}`, `${keyBegin('')} ${A(10)} ${keyEnd('')}`]) {
      expect(maskKnownSecrets(secret)).not.toBe(secret);
    }
  });

  it('the core masker agrees with each of these decisions (changed or not)', () => {
    for (const text of LAUNCH_SUMMARY_TEXTS) expect(coreMask(text) === text).toBe(maskKnownSecrets(text) === text);
  });
});

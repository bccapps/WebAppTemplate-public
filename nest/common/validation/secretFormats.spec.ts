/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { REDACTED_SEGMENT, SECRET_SEGMENT_PREFIXES, redactPath } from '../utils/redactPath';
import {
  FAKE_SECRET_MARKERS,
  PREFIXED_IDENTIFIERS,
  SECRET_FORMATS,
  SECRET_FORMAT_PREFIXES,
  SECRET_SHAPES,
  URL_SECRET_PREFIXES,
  secretFormatOf,
  secretFormatPattern,
  validateSecretFormatRegistry,
  hasLookaround,
} from './secretFormats';
import { leaksSecret, randomSecretBody, secretFormatFixtures } from './secretFixtures.testkit';
import { sanitizeTraceFields, sanitizeTraceString } from './traceSanitizer';

const HIDDEN = /^hmac:[0-9a-f]{16};len=\d+$/;

/** Shannon entropy in bits per character: the measure gitleaks compares with a rule's `entropy`. */
function shannon(value: string): number {
  const counts = new Map<string, number>();
  for (const c of value) counts.set(c, (counts.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) h -= (n / value.length) * Math.log2(n / value.length);
  return h;
}

describe('secret-formats.json', () => {
  it('lists every app prefix of the plan once, each id once', () => {
    expect(new Set(SECRET_FORMATS.map((f) => f.id)).size).toBe(SECRET_FORMATS.length);
    expect([...SECRET_FORMAT_PREFIXES].sort()).toEqual(
      ['ac_live_', 'acs_', 'ahe_', 'ahf_', 'ahi_', 'ahr_', 'cm_', 'ctd_', 'ffg_', 'llmpt_', 'mst_', 'pwk_', 'sm_', 'smx_', 'sup_', 'tk_', 'tkp_', 'whsec_'].sort(),
    );
    expect(SECRET_FORMATS.filter((f) => f.oauth).map((f) => f.prefix).sort()).toEqual(['ac_live_', 'cm_', 'ctd_', 'ffg_', 'mst_', 'pwk_', 'sm_', 'tk_'].sort());
    // AgentHub mints 32 base62 only (ApiKeyService.randomBase62): no legacy wide format in the registry.
    expect(SECRET_FORMATS.find((f) => f.prefix === 'ac_live_')).toMatchObject({ charset: 'base62', length: 32, leftBoundary: true });
  });

  it.each(secretFormatFixtures().map((f) => [`${f.format.id} (${f.kind})`, f] as const))('recognizes a random %s', (_label, fixture) => {
    expect(secretFormatOf(fixture.value)).toEqual({ format: fixture.format, kind: fixture.kind });
  });

  it('compiles each pattern once (secretFormatOf runs on hot paths)', () => {
    const format = SECRET_FORMATS[0];
    expect(secretFormatPattern(format)).toBe(secretFormatPattern(format));
    expect(secretFormatPattern(format, 'oauth')).toBe(secretFormatPattern(format, 'oauth'));
  });

  it('keeps a key and an OAuth token of the same prefix disjoint by length', () => {
    for (const format of SECRET_FORMATS.filter((f) => f.oauth)) {
      const token = `${format.prefix}at_${randomSecretBody('base64url', 43)}`;
      expect(secretFormatPattern(format).test(token)).toBe(false);
      expect(secretFormatPattern(format, 'oauth').test(token)).toBe(true);
    }
  });

  it('sets every entropy threshold under what random secrets reach, above placeholders (2,000 draws per format)', () => {
    for (const format of SECRET_FORMATS.filter((f) => f.minEntropy > 0)) {
      const length = format.length ?? 32;
      let lowest = Infinity;
      for (let i = 0; i < 2000; i += 1) lowest = Math.min(lowest, shannon(`${format.prefix}${randomSecretBody(format.charset, length)}`));
      expect(lowest).toBeGreaterThan(format.minEntropy + 0.2);
      expect(shannon(`${format.prefix}${'x'.repeat(length)}`)).toBeLessThan(format.minEntropy);
    }
  });

  it('does not list a public identifier (cmp_, dcr_) as a secret', () => {
    for (const identifier of PREFIXED_IDENTIFIERS) {
      expect(SECRET_FORMAT_PREFIXES).not.toContain(identifier.prefix);
      expect(secretFormatOf(`${identifier.prefix}${randomSecretBody('base64url', 32)}`)).toBeNull();
    }
  });

  it('refuses a malformed registry at load', () => {
    const base = { charsets: { base64url: 'A-Za-z0-9_-', base62: 'A-Za-z0-9', hex: '0-9a-f' }, fakeMarkers: [], oauth: { markers: [], charset: 'base64url', length: 43, minEntropy: 0 }, identifiers: [] } as const;
    const ok = { id: 'a', app: 'x', prefix: 'ab_', charset: 'hex', length: 4, minEntropy: 0, oauth: false, inUrl: false, description: '', source: '' } as const;
    expect(() => validateSecretFormatRegistry({ ...base, formats: [ok] })).not.toThrow();
    expect(() => validateSecretFormatRegistry({ ...base, formats: [ok, ok] })).toThrow(/duplicate id/);
    expect(() => validateSecretFormatRegistry({ ...base, formats: [{ ...ok, prefix: 'AB_' }] })).toThrow(/prefix/);
    expect(() => validateSecretFormatRegistry({ ...base, formats: [{ ...ok, charset: 'nope' as 'hex' }] })).toThrow(/unknown charset/);
    expect(() => validateSecretFormatRegistry({ ...base, formats: [{ ...ok, length: undefined }] })).toThrow(/length/);
  });
});

/** `n` random ASCII letters (the random part of a Synapse access token). */
const letters = (n: number): string => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 52)]).join('');

/** `n` random decimal digits (the numeric parts of a Slack token). */
const digits = (n: number): string => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');

describe('thirdPartyShapes (credentials of a third party that a host stores, recognised by shape)', () => {
  /** A random sample of each shape, built at run time (no secret-shaped literal in the repository). */
  const samples: Record<string, () => string> = {
    'discord-bot-token': () => `${'MNO'[Math.floor(Math.random() * 3)]}${randomSecretBody('base64url', 24)}.${randomSecretBody('base64url', 6)}.${randomSecretBody('base64url', 38)}`,
    'meta-access-token': () => `EAA${randomSecretBody('base62', 80 + Math.floor(Math.random() * 170))}`,
    'slack-bot-token': () => `xoxb-${digits(8 + Math.floor(Math.random() * 6))}-${digits(8 + Math.floor(Math.random() * 6))}-${randomSecretBody('base62', 20 + Math.floor(Math.random() * 21))}`,
    'synapse-access-token': () => `syt_${randomSecretBody('base64url', 4 + Math.floor(Math.random() * 12))}_${letters(20)}_${randomSecretBody('base62', 6)}`,
  };

  it('lists the Discord bot token, the Meta access token, the Slack bot token (lot C9.2) and Synapse\'s access token (lot C9.4), each id once, none shadowing a format id', () => {
    expect(SECRET_SHAPES.map((shape) => shape.id)).toEqual(['discord-bot-token', 'meta-access-token', 'slack-bot-token', 'synapse-access-token']);
    for (const shape of SECRET_SHAPES) expect(SECRET_FORMATS.some((format) => format.id === shape.id)).toBe(false);
  });

  it.each(SECRET_SHAPES.map((shape) => [shape.id, shape] as const))('%s: its regex finds a random sample as group 1, and the entropy floor sits under 2 000 random draws', (id, shape) => {
    const regex = new RegExp(shape.regex);
    for (let i = 0; i < 2000; i++) {
      const sample = samples[id]();
      expect(regex.exec(`token ${sample} end`)?.[1]).toBe(sample);
      expect(shannon(sample)).toBeGreaterThan(shape.minEntropy);
    }
  });

  it('does not match ordinary dotted text or near misses, and a placeholder is under the entropy floor', () => {
    const [discord, meta] = SECRET_SHAPES.map((shape) => new RegExp(shape.regex));
    const filler = (n: number): string => 'A'.repeat(n);
    for (const text of ['Version 1.2.3 of the app, see www.example.org/docs.html', 'org.springframework.boot.autoconfigure.SpringBootApplication', 'report.final.v2.pdf and archive.tar.gz', `A${filler(23)}.${'b'.repeat(6)}.${'C'.repeat(30)}`, `M${filler(21)}.${'b'.repeat(6)}.${'C'.repeat(30)}`, `M${filler(23)}.${'b'.repeat(5)}.${'C'.repeat(30)}`, `M${filler(23)}.${'b'.repeat(6)}.${'C'.repeat(26)}`]) {
      expect(discord.test(text)).toBe(false);
    }
    for (const text of [`EAA${filler(19)}`, `EAA${filler(79)}`, 'EAAB is a word, so is EAAAA']) expect(meta.test(text)).toBe(false);
    // Base64 data (an embedded audio file) holds EAA… runs: a base64 character before, `+` `/` `=` after, is not a token.
    for (const text of [`x+EAA${filler(100)}`, `a/EAA${filler(100)}`, `Z${filler(5)}EAA${filler(100)}`, `EAA${filler(100)}+x`, `EAA${filler(100)}/x`, `EAA${filler(100)}=`, `${filler(30)}EAA1AFkAhAClANUAAAEuAXABqgH${filler(10)}`]) expect(meta.test(text)).toBe(false);
    for (const text of [`EAA${filler(80)}`, `token=EAA${filler(80)}&x`, `x_EAA${filler(100)}`, `"EAA${filler(200)}"`, `EAA${filler(80)}\n`]) expect(meta.exec(text)?.[1]).toMatch(/^EAA/);
    expect(shannon(`EAA${filler(80)}`)).toBeLessThan(SECRET_SHAPES[1].minEntropy);
    expect(shannon(`M${filler(22)}.${'b'.repeat(6)}.${'C'.repeat(27)}`)).toBeLessThan(SECRET_SHAPES[0].minEntropy);
    // Slack: a fake value (FAKE right after the prefix) and a near miss are not tokens; a placeholder is under the floor.
    const slack = new RegExp(SECRET_SHAPES[2].regex);
    for (const text of ['xoxb-FAKE-webhooks-EXAMPLE', 'xoxb-123-456-abc', `xoxp-12345678-12345678-${filler(24)}`, `axoxb-12345678-12345678-${filler(24)}`]) expect(slack.test(text)).toBe(false);
    expect(slack.exec(`token=xoxb-12345678-12345678-${filler(24)}&x`)?.[1]).toMatch(/^xoxb-/);
    expect(shannon(`xoxb-11111111-11111111-${filler(24)}`)).toBeLessThan(SECRET_SHAPES[2].minEntropy);
  });

  it('a malformed shape fails the load (regex without exactly one group, bad regex, duplicate id, no fakeAfter)', () => {
    const base = { charsets: { base64url: 'A-Za-z0-9_-', base62: 'A-Za-z0-9', hex: '0-9a-f' }, fakeMarkers: [], oauth: { markers: [], charset: 'base64url', length: 43, minEntropy: 0 }, identifiers: [], formats: [] } as const;
    const ok = { id: 's', provider: 'p', regex: '\\b(EAA[a-z]{4})', minEntropy: 0, keywords: [], fakeAfter: 'EAA', description: '', source: '' } as const;
    expect(() => validateSecretFormatRegistry({ ...base, thirdPartyShapes: [ok] })).not.toThrow();
    expect(() => validateSecretFormatRegistry({ ...base, thirdPartyShapes: [ok, ok] })).toThrow(/duplicate id/);
    expect(() => validateSecretFormatRegistry({ ...base, thirdPartyShapes: [{ ...ok, regex: 'EAA[a-z]{4}' }] })).toThrow(/one group/);
    expect(() => validateSecretFormatRegistry({ ...base, thirdPartyShapes: [{ ...ok, regex: '(EAA[a-z' }] })).toThrow(/compile/);
    expect(() => validateSecretFormatRegistry({ ...base, thirdPartyShapes: [{ ...ok, fakeAfter: '' }] })).toThrow(/fakeAfter/);
    expect(() => validateSecretFormatRegistry({ ...base, thirdPartyShapes: [{ ...ok, minEntropy: -1 }] })).toThrow(/minEntropy/);
  });

  it('a shape regex that RE2 (gitleaks) cannot compile fails the load: look-behind, look-ahead, negative forms and named groups', () => {
    const base = { charsets: { base64url: 'A-Za-z0-9_-', base62: 'A-Za-z0-9', hex: '0-9a-f' }, fakeMarkers: [], oauth: { markers: [], charset: 'base64url', length: 43, minEntropy: 0 }, identifiers: [], formats: [] } as const;
    const ok = { id: 's', provider: 'p', regex: '\\b(EAA[a-z]{4})', minEntropy: 0, keywords: [], fakeAfter: 'EAA', description: '', source: '' } as const;
    for (const regex of ['(?<![a-z])(EAA[a-z]{4})', '(EAA[a-z]{4})(?![a-z])', '(?<=x)(EAA[a-z]{4})', '(EAA[a-z]{4})(?=x)', '(?<tok>EAA[a-z]{4})']) {
      expect(() => validateSecretFormatRegistry({ ...base, thirdPartyShapes: [{ ...ok, regex }] })).toThrow(/look-around/);
    }
    // an escaped parenthesis or a class holding the characters is not a look-around
    for (const regex of ['\\(?<(EAA[a-z]{4})', '(?:^|[(?<!])(EAA[a-z]{4})(?:[^a-z]|$)']) {
      expect(() => validateSecretFormatRegistry({ ...base, thirdPartyShapes: [{ ...ok, regex }] })).not.toThrow();
    }
    expect(hasLookaround('(?:^|[^A-Za-z0-9+/])(EAA[A-Za-z0-9]{80,})(?:[^A-Za-z0-9+/=]|$)')).toBe(false);
  });
});

describe('runtime consumers of the registry', () => {
  it.each(secretFormatFixtures().map((f) => [`${f.format.id} (${f.kind})`, f.value] as const))('the trace sanitizer hides a random %s', (_label, value) => {
    for (const text of [value, `rejected ${value} (retry)`, `"${value}"`]) expect(sanitizeTraceString(text)).toMatch(HIDDEN);
    expect(leaksSecret(JSON.stringify(sanitizeTraceFields({ detail: `got ${value}` }, '*')), value)).toBe(false);
  });

  it.each([...SECRET_FORMAT_PREFIXES])('the trace sanitizer hides %s + 10 plain letters (the prefix alone is enough)', (prefix) => {
    expect(sanitizeTraceString(`${prefix}abcdefghij`)).toMatch(HIDDEN);
  });

  it('still hides a FAKE-marked value at run time (the marker only quiets the repository scanner)', () => {
    for (const marker of FAKE_SECRET_MARKERS) expect(sanitizeTraceString(`tk_${marker}${randomSecretBody('base64url', 43 - marker.length)}`)).toMatch(HIDDEN);
  });

  it('redacts the URL tokens of the registry in a path, and keeps the third-party list of redactPath', () => {
    expect([...URL_SECRET_PREFIXES]).toEqual(['acs_', 'ahe_', 'ahf_', 'ahi_', 'ahr_']);
    expect([...SECRET_SEGMENT_PREFIXES]).toEqual([
      'acs_', 'ahe_', 'ahf_', 'ahi_', 'ahr_', 'sk_', 'rk_', 'whsec_', 'ghp_', 'gho_', 'ghs_', 'ghu_', 'github_pat_', 'glpat-', 'xoxb-', 'xoxp-', 'xkeysib-',
    ]);
    for (const format of SECRET_FORMATS.filter((f) => f.inUrl)) {
      const token = `${format.prefix}${randomSecretBody(format.charset, format.length ?? 32)}`;
      expect(redactPath(`/api/v1/agenthub/share-info/${token}?x=1`)).toBe(`/api/v1/agenthub/share-info/${REDACTED_SEGMENT}`);
    }
  });
});

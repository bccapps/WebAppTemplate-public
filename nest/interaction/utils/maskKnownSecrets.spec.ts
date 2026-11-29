/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * `maskKnownSecrets`: the well-known token shapes (Discord and Meta ones included, with ordinary dotted text and base64
 * data left alone), the private-key block (same results as the lazy pattern it replaced) and its linearity on hostile
 * input (ratio form: a quarter of the input against the whole, never an absolute bound), every pattern included.
 * Secret-shaped samples are built at run time: no secret-shaped literal in the repository.
 */
import { describe, expect, it } from '@jest/globals';
import { maskKnownSecrets, SECRET_MASK } from './maskKnownSecrets';

const A = (n: number): string => 'A'.repeat(n);
const key = (label: string): string => `-----BEGIN ${label}PRIVATE KEY-----`;
const end = (label: string): string => `-----END ${label}PRIVATE KEY-----`;

describe('maskKnownSecrets: token shapes', () => {
  it('masks the shapes the module already knew', () => {
    expect(maskKnownSecrets(`key sk-${A(24)} end`)).toBe(`key ${SECRET_MASK} end`);
    expect(maskKnownSecrets(`bot 123456789:${A(35)}`)).toBe(`bot ${SECRET_MASK}`);
    expect(maskKnownSecrets(`header Bearer ${'abcdefghij'.repeat(3)}`)).toBe(`header Bearer ${SECRET_MASK}`);
    expect(maskKnownSecrets('nothing secret here: 12345 and sk-short')).toBe('nothing secret here: 12345 and sk-short');
  });

  it('masks a Discord bot token (first part M, N or O, 23 to 26 characters) and a Meta EAA access token', () => {
    expect(maskKnownSecrets(`discord M${A(22)}.${'b'.repeat(6)}.${'C_'.repeat(14)} done`)).toBe(`discord ${SECRET_MASK} done`);
    expect(maskKnownSecrets(`N${A(25)}.${'Y-_Zab'}.${'q'.repeat(38)}.`)).toBe(`${SECRET_MASK}.`);
    expect(maskKnownSecrets(`discord O${A(23)}.${'b'.repeat(6)}.${'C'.repeat(27)}`)).toBe(`discord ${SECRET_MASK}`);
    expect(maskKnownSecrets(`meta EAA${'x9'.repeat(40)} done`)).toBe(`meta ${SECRET_MASK} done`);
    expect(maskKnownSecrets(`meta token=EAA${A(80)}&x=1`)).toBe(`meta token=${SECRET_MASK}&x=1`);
    expect(maskKnownSecrets(`"EAA${'Zq7'.repeat(60)}"`)).toBe(`"${SECRET_MASK}"`);
    expect(maskKnownSecrets(`EAA${A(80)} EAA${A(90)}`)).toBe(`${SECRET_MASK} ${SECRET_MASK}`);
  });

  it('masks a real-looking JWT, alone, after a space, a colon, a quote or a dot, and keeps the text around it', () => {
    const jwt = `eyJ${'hbGciOiJIUzI1NiJ9'}.eyJ${'zdWIiOiIxMjM0NTY3ODkwIn0'}.${'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'}`;
    for (const [before, after] of [['', ''], ['jwt ', ' end'], ['token:', ''], ['"', '"'], ['a.', '']]) {
      expect(maskKnownSecrets(`${before}${jwt}${after}`)).toBe(`${before}${SECRET_MASK}${after}`);
    }
    expect(maskKnownSecrets(`${jwt} ${jwt}`)).toBe(`${SECRET_MASK} ${SECRET_MASK}`);
  });

  it('leaves ordinary dotted text, near-miss shapes and base64 data alone', () => {
    const ordinary = [
      'Version 1.2.3 of the app, see www.example.org/docs.html',
      'org.springframework.boot.autoconfigure.SpringBootApplication',
      'Meeting notes. Thursday afternoon. Everyone came along happily and early.',
      'report.final.v2.pdf and archive.tar.gz',
      'a.b.c and 192.168.100.200 and v10.20.30',
      `A${A(23)}.${'b'.repeat(6)}.${'C'.repeat(30)}`,
      `P${A(23)}.${'b'.repeat(6)}.${'C'.repeat(30)}`,
      `M${A(21)}.${'b'.repeat(6)}.${'C'.repeat(30)}`,
      `M${A(23)}.${'b'.repeat(5)}.${'C'.repeat(30)}`,
      `M${A(23)}.${'b'.repeat(7)}.${'C'.repeat(30)}`,
      `M${A(23)}.${'b'.repeat(6)}.${'C'.repeat(26)}`,
      `EAA${A(19)}`,
      `EAA${A(79)}`,
      'EAAB is a word, so is EAAAA',
      // Base64 data holds EAA… runs (an embedded audio file): a base64 character before, or `+` `/` `=` after, is not a token.
      `UklGRg/EAA${A(100)}`,
      `x+EAA${A(100)}`,
      `Z${A(5)}EAA${A(100)}`,
      `EAA${A(100)}+${A(10)}`,
      `EAA${A(100)}/${A(10)}`,
      `EAA${A(100)}=`,
      `${A(30)}EAA1AFkAhAClANUAAAEuAXABqgH${A(10)}`,
    ];
    for (const text of ordinary) expect(maskKnownSecrets(text)).toBe(text);
  });
});

describe('maskKnownSecrets: private-key blocks', () => {
  it('masks a block, leftmost BEGIN to the first END after it, labels and multi-line bodies included', () => {
    expect(maskKnownSecrets(`a ${key('RSA ')} ${A(10)} ${end('RSA ')} b`)).toBe(`a ${SECRET_MASK} b`);
    expect(maskKnownSecrets(`${key('')}\n\nmulti\nline\n${end('')} after sk-${A(24)}`)).toBe(`${SECRET_MASK} after ${SECRET_MASK}`);
    expect(maskKnownSecrets(`${key('')} one ${key('')} two ${end('')} tail`)).toBe(`${SECRET_MASK} tail`);
    expect(maskKnownSecrets(`${key('')}x${end('')} and ${key('EC ')}y${end('EC ')}`)).toBe(`${SECRET_MASK} and ${SECRET_MASK}`);
  });

  it('leaves a BEGIN with no END after it alone (and an END before it)', () => {
    expect(maskKnownSecrets(`${key('')} no end here`)).toBe(`${key('')} no end here`);
    expect(maskKnownSecrets(`${end('')} then ${key('')}`)).toBe(`${end('')} then ${key('')}`);
    expect(maskKnownSecrets(`${key('')}a${end('')} then ${key('')} dangling`)).toBe(`${SECRET_MASK} then ${key('')} dangling`);
  });

  it('gives the same output as the lazy pattern it replaced on random marker soups', () => {
    const lazy = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
    const pieces = ['-----BEGIN ', '-----END ', 'RSA ', 'EC ', 'PRIVATE KEY-----', 'PRIVATE KEY', '-----', 'x', ' ', '\n', 'private key-----'];
    let seed = 7;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    for (let round = 0; round < 400; round++) {
      let text = '';
      for (let i = next() % 14; i >= 0; i--) text += pieces[next() % pieces.length];
      expect(maskKnownSecrets(text)).toBe(text.replace(lazy, SECRET_MASK));
    }
  });
});

describe('maskKnownSecrets: linear on hostile input', () => {
  const MIB = 1024 * 1024;
  /** Every token shape, repeated as a run of the separators of its alphabet: no pattern may rescan the rest of the run from each start. */
  const runs = [
    'eyJ-', 'eyJ.', 'eyJ-.', 'eyJaaaaaaaa.', 'eyJaaaaaaaa.eyJaaaaaaaa.', 'eyJaaaaaaaa.eyJaaaaaaaa-', 'sk-', 'sk-a-', 'sk_live_', 'ghp_',
    'github_pat_', 'glpat-', 'xoxb-', 'xox-', 'AIza', 'AIza-', 'ac_live_', 'whsec_', '1:', '123456-1:', 'M.', 'Ma.', `M${A(22)}.`,
    `M${A(22)}.bbbbbb.`, `M${A(22)}.bbbbbb.${A(26)}-`, 'EAA', `EAA${A(79)}-`, `EAA${A(79)}+`, `EAA${A(90)}=`, 'Bearer ', 'Bearer a',
    `Bearer${' '.repeat(50)}`, `bearer ${'a'.repeat(19)} `, 'Token ', `Basic ${'a'.repeat(10)}.`, `AKIA${A(15)}`, 'a-', 'a.', 'a_',
  ];
  const hostile: Array<[string, (size: number) => string]> = [
    ['many BEGIN markers, no END', (size) => '-----BEGIN PRIVATE KEY----- '.repeat(Math.ceil(size / 28))],
    ['BEGIN markers with a long header run, no END', (size) => '-----BEGIN RSA RSA RSA RSA RSA '.repeat(Math.ceil(size / 30))],
    ['one BEGIN, then capitals', (size) => `-----BEGIN ${'A'.repeat(size)}`],
    // One eighth of the size: 128 KiB, where the old JWT pattern already took seconds on `eyJ-`.
    ...runs.map((unit): [string, (size: number) => string] => [`run of ${JSON.stringify(unit)}`, (size) => unit.repeat(Math.ceil(size / 8 / unit.length))]),
  ];

  /** Best of three runs, in seconds (a pause of the machine inflates one run, not all three). */
  function seconds(text: string): number {
    let best = Infinity;
    for (let run = 0; run < 3; run++) {
      const started = process.hrtime.bigint();
      maskKnownSecrets(text);
      best = Math.min(best, Number(process.hrtime.bigint() - started) / 1e9);
    }
    return best;
  }

  it.each(hostile)('%s: the whole input costs less than ten quarters (+ 50 ms), not sixteen', (_name, build) => {
    const whole = build(MIB);
    const quarter = build(MIB / 4);
    const quarterSeconds = seconds(quarter);
    const fullSeconds = seconds(whole);
    expect(fullSeconds).toBeLessThan(quarterSeconds * 10 + 0.05);
  }, 120_000);
});

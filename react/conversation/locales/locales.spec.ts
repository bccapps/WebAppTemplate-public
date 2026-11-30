/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** en and fr carry the same keys; every error code of the module has a label; every literal key of the sources exists. */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const read = (lang: string) => JSON.parse(readFileSync(join(__dirname, `locales.${lang}.json`), 'utf8')) as Record<string, string>;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'core' || name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.spec\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('conversation front locales', () => {
  const en = read('en');
  const fr = read('fr');

  it('en and fr have the same keys, none empty', () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    for (const value of [...Object.values(en), ...Object.values(fr)]) expect(value.trim()).not.toBe('');
  });

  it('has one label per error code of the loader, and every key is prefixed by the module', () => {
    const codes = [...readFileSync(join(root, 'loadConversationCore.ts'), 'utf8').matchAll(/'(CORE_[A-Z_]+)'/g)].map((match) => match[1]);
    expect(new Set(codes)).toEqual(new Set(['CORE_NOT_VENDORED', 'CORE_LOAD_FAILED']));
    for (const code of codes) expect(en[`conversation.error.${code}`]).toBeDefined();
    for (const key of Object.keys(en)) expect(key.startsWith('conversation.')).toBe(true);
  });

  it('every literal key used by the sources exists', () => {
    const used = new Set<string>();
    for (const file of sources(root)) for (const match of readFileSync(file, 'utf8').matchAll(/['"`](conversation\.[A-Za-z0-9_.]+[A-Za-z0-9_])['"`]/g)) used.add(match[1]);
    used.delete('conversation.tickets'); // the live topic of the question modal (a stream name, not a label)
    used.delete('conversation.notices'); // the live topic of the notice box (a stream name, not a label)
    used.delete('conversation.question'); // the notice type of a question's box entry (a type, not a label)
    expect([...used].filter((key) => !en[key])).toEqual([]);
  });
});

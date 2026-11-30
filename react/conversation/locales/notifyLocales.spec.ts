/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The notification labels (`conversation.notify.*` of the module's `locales.{en,fr}.json`): same placeholders in both languages, none empty, one per error code and per channel state, and every key
// the notification sources use exists (the dynamic ones are expanded from the sources' own lists). The en / fr key parity of the whole file is `locales.spec.ts`.
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { NOTIFY_ERROR_CODES } from '../notify/types/notifyTypes';

const root = join(__dirname, '..', 'notify');
const read = (lang: string) =>
  Object.fromEntries(Object.entries(JSON.parse(readFileSync(join(__dirname, `locales.${lang}.json`), 'utf8')) as Record<string, string>).filter(([key]) => key.startsWith('conversation.notify.')));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.spec\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('notification front locales', () => {
  const en = read('en');
  const fr = read('fr');

  it('en and fr have the same notify keys, none empty; the same placeholders', () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    for (const [key, value] of Object.entries(en)) {
      expect(value.trim()).not.toBe('');
      expect((fr[key].match(/\{[a-z]+\}/g) ?? []).sort()).toEqual((value.match(/\{[a-z]+\}/g) ?? []).sort());
    }
  });

  it('has one label per error code, per channel, per channel state and per notice kind', () => {
    for (const code of [...NOTIFY_ERROR_CODES, 'UNKNOWN']) expect(en[`conversation.notify.error.${code}`]).toBeDefined();
    for (const channel of ['webpush', 'email', 'webhook']) expect(en[`conversation.notify.channel.${channel}`]).toBeDefined();
    for (const state of ['NOT_LINKED', 'NOT_CONFIGURED']) expect(en[`conversation.notify.channel.notReady.${state}`]).toBeDefined();
    for (const kind of ['security', 'approval', 'info']) expect(en[`conversation.notify.notices.category.${kind}`]).toBeDefined();
    for (const state of ['loading', 'unavailable', 'unsupported', 'denied']) expect(en[`conversation.notify.webpush.${state}`]).toBeDefined();
  });

  it('every literal key used by the sources exists', () => {
    const used = new Set<string>();
    for (const file of sources(root)) for (const match of readFileSync(file, 'utf8').matchAll(/['"`](conversation\.notify\.[A-Za-z0-9_.]+[A-Za-z0-9_])['"`]/g)) used.add(match[1]);
    expect([...used].filter((key) => !en[key])).toEqual([]);
    expect(used.size).toBeGreaterThan(15);
  });
});

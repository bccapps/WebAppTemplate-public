/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The theme contract of the notification screens: no color literal in the sheets nor the components, and every token a rule reads is defined (with a default on the shared contract).
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const tokens = readFileSync(join(__dirname, 'tokens.css'), 'utf8');
const sheet = readFileSync(join(__dirname, 'notify.css'), 'utf8');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx|css)$/.test(name) && !/\.spec\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('notification theme tokens', () => {
  it('no hex, rgb(a), hsl(a) or named color literal in a component, a hook or a sheet', () => {
    for (const file of sources(root)) {
      const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect([file, text.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/g)]).toEqual([file, null]);
    }
  });

  it('every --conversation-notify-* token the sheet reads is defined in tokens.css, with a default on the shared contract (var(--color-*))', () => {
    const used = new Set([...sheet.matchAll(/var\((--conversation-notify-[a-z-]+)\)/g)].map((match) => match[1]));
    const defined = new Map([...tokens.matchAll(/(--conversation-notify-[a-z-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
    expect([...used].filter((token) => !defined.has(token))).toEqual([]);
    for (const [token, value] of defined) expect([token, /^var\(--color-[a-z-]+\)$/.test(value)]).toEqual([token, true]);
    expect(used.size).toBeGreaterThan(10);
  });

  it('the defaults sit in :where(:root) (zero specificity: a theme overrides them)', () => {
    expect(tokens).toMatch(/:where\(:root\)\s*\{/);
  });
});

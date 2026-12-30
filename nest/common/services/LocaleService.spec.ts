/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { LocaleService } from './LocaleService';

describe('LocaleService.getAllLocales — memoized, ?lang filter (PERFORMANCE_PLAN.md §1.3)', () => {
  let service: LocaleService;
  let readFileSpy: jest.SpiedFunction<typeof fs.readFileSync>;

  beforeEach(() => {
    service = new LocaleService();
    readFileSpy = jest.spyOn(fs, 'readFileSync');
  });

  afterEach(() => {
    readFileSpy.mockRestore();
  });

  it('reads locale files from disk on the first call, and NOT again on a second call within the TTL', async () => {
    const first = await service.getAllLocales();
    expect(Object.keys(first).length).toBeGreaterThan(0);
    const readsAfterFirst = readFileSpy.mock.calls.length;
    expect(readsAfterFirst).toBeGreaterThan(0);

    readFileSpy.mockClear();
    const second = await service.getAllLocales();
    expect(readFileSpy).not.toHaveBeenCalled();
    expect(second).toEqual(first);
  });

  it('clearAllLocalesCache() forces the next call to re-read from disk', async () => {
    await service.getAllLocales();
    readFileSpy.mockClear();

    service.clearAllLocalesCache();
    await service.getAllLocales();
    expect(readFileSpy).toHaveBeenCalled();
  });

  it('lang filters the (still cached) payload down to a single language', async () => {
    const all = await service.getAllLocales();
    const langs = Object.keys(all);
    expect(langs).toContain('en');

    readFileSpy.mockClear();
    const enOnly = await service.getAllLocales('en');
    // Filtering must not re-scan disk — served from the same memoized payload.
    expect(readFileSpy).not.toHaveBeenCalled();
    expect(Object.keys(enOnly)).toEqual(['en']);
    expect(enOnly.en).toEqual(all.en);
  });

  it('an unknown lang returns an empty object rather than throwing', async () => {
    const result = await service.getAllLocales('zz-not-a-real-lang');
    expect(result).toEqual({});
  });
});

describe('LocaleService — many files', () => {
  let root: string;
  const build = (files: string[], all: boolean) =>
    (new LocaleService() as unknown as { buildLocalePayload(paths: string[], all: boolean): Record<string, Record<string, unknown>> }).buildLocalePayload(files, all);
  const write = (dir: string, name: string, texts: Record<string, string>): string => {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    const file = path.join(root, dir, name);
    fs.writeFileSync(file, JSON.stringify(texts));
    return file;
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'locales-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('merges the files of a language in order, the later one winning, per language or per category', () => {
    const files = [write('a', 'common.fr.json', { x: 'un', y: 'deux' }), write('b', 'common.fr.json', { y: 'DEUX', z: 'trois' }), write('b', 'other.en.json', { x: 'one' })];
    expect(build(files, true)).toEqual({ fr: { x: 'un', y: 'DEUX', z: 'trois' }, en: { x: 'one' } });
    expect(build(files, false)).toEqual({ common: { fr: { x: 'un', y: 'DEUX', z: 'trois' } }, other: { en: { x: 'one' } } });
  });

  it('fills one dictionary instead of copying it at each file (a copy per file blocked a hub for 4 s)', () => {
    const files = Array.from({ length: 300 }, (_unused, n) => write(`m${n}`, 'mod.fr.json', Object.fromEntries(Array.from({ length: 100 }, (_key, k) => [`m${n}_${k}`, 'texte']))));
    const assign = jest.spyOn(Object, 'assign');
    try {
      const { fr } = build(files, true);
      expect(Object.keys(fr)).toHaveLength(30_000);
      expect(new Set(assign.mock.calls.map(([target]) => target)).size).toBe(1);
    } finally {
      assign.mockRestore();
    }
  });
});

describe('LocaleService.getLocale — memoized per category (public route)', () => {
  it('reads a category from disk once within the TTL, again after clearAllLocalesCache(), and caches no unknown category', async () => {
    const service = new LocaleService();
    const readFileSpy = jest.spyOn(fs, 'readFileSync');
    const readdirSpy = jest.spyOn(fs, 'readdirSync');
    try {
      const first = await service.getLocale('common');
      expect(first).toBeDefined();
      expect(readFileSpy).toHaveBeenCalled();
      readFileSpy.mockClear();
      readdirSpy.mockClear();
      expect(await service.getLocale('common')).toEqual(first);
      expect(readFileSpy).not.toHaveBeenCalled();
      expect(readdirSpy).not.toHaveBeenCalled();

      service.clearAllLocalesCache();
      await service.getLocale('common');
      expect(readFileSpy).toHaveBeenCalled();

      await expect(service.getLocale('zz-no-such-category')).rejects.toThrow();
      expect((service as unknown as { categoryCache: Map<string, unknown> }).categoryCache.has('zz-no-such-category')).toBe(false);
    } finally {
      readFileSpy.mockRestore();
      readdirSpy.mockRestore();
    }
  });
});

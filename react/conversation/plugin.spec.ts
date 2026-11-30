/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it, vi } from 'vitest';
import { collectPlugins } from '../common/plugins/AppPlugin';
import { ConversationCoreUnavailableError, conversationCoreLoader, createLazyLoader } from './loadConversationCore';
import { plugin } from './plugin';

describe('conversation plugin', () => {
  it('is collected like any plugin and contributes nothing to the shell', () => {
    const [collected] = collectPlugins({ './modules_shared/conversation/plugin.tsx': { plugin } });
    expect(collected).toEqual({ id: 'conversation' });
    for (const part of ['Provider', 'HeaderActions', 'routes', 'adminRoutes', 'navMenu', 'adminMenu', 'preload'] as const) expect(collected[part]).toBeUndefined();
  });
});

describe('createLazyLoader', () => {
  it('imports nothing until a component asks, then once for every caller', async () => {
    const importer = vi.fn(async () => ({ core: true }));
    const loader = createLazyLoader(importer);
    expect(importer).not.toHaveBeenCalled();
    expect(loader.isLoaded()).toBe(false);
    const [first, second] = await Promise.all([loader.load(), loader.load()]);
    expect(first).toBe(second);
    expect(await loader.load()).toBe(first);
    expect(importer).toHaveBeenCalledTimes(1);
    expect(loader.isLoaded()).toBe(true);
  });

  it('turns a failed import into a coded error without its cause, and tries again at the next call', async () => {
    let attempt = 0;
    const loader = createLazyLoader(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error('Failed to fetch /assets/secret-path.wasm');
      return 'ok';
    });
    const error = (await loader.load().then(() => undefined, (caught: unknown) => caught)) as ConversationCoreUnavailableError;
    expect(error).toBeInstanceOf(ConversationCoreUnavailableError);
    expect(error.code).toBe('CORE_LOAD_FAILED');
    expect(error.message).not.toContain('secret-path');
    expect(loader.isLoaded()).toBe(false);
    expect(await loader.load()).toBe('ok');
    expect(attempt).toBe(2);
  });

  it('the module\'s own loader says the browser core is not vendored yet (C1 vendors nothing for the front), and loads nothing on its own', async () => {
    expect(conversationCoreLoader.isLoaded()).toBe(false);
    await expect(conversationCoreLoader.load()).rejects.toMatchObject({ name: 'ConversationCoreUnavailableError', code: 'CORE_NOT_VENDORED' });
  });
});

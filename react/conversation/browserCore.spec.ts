/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { initBrowserCore } from './browserCore';

const WASM = fileURLToPath(new URL('./core/web/vx_conversation_core_bg.wasm', import.meta.url));

describe('initBrowserCore (the vendored browser core)', () => {
  it('initialises the WASM from bytes, checks CORE_API and answers a projection (the same instance for every caller)', async () => {
    const core = await initBrowserCore(new Uint8Array(readFileSync(WASM)));
    expect(core.coreVersions().coreApi).toBe(core.CORE_API);
    expect(core.coreVersions().schema).toBe(core.SCHEMA_VERSION);
    const response = core.util({
      fn: 'project',
      lang: 'en',
      profile: { type: 'shipped', id: 'web' },
      input: {
        type: 'message',
        message: { id: 'm1', conversationId: 'c1', author: 'a', at: 0, parts: [{ type: 'text', format: 'md', text: 'hello' }], refs: [], provenance: { channel: 'inapp', trust: 'owner' }, priority: 'normal' },
      },
    });
    expect(response.fn).toBe('project');
    if (response.fn === 'project') expect(response.plan.chunks).toEqual(['hello']);
    expect(await initBrowserCore(new Uint8Array(readFileSync(WASM)))).toBe(core);
  });
});

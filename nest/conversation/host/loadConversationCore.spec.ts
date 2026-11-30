/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { CORE_API } from '../core/facade/cjs';
import { ConversationCoreLoadError, loadConversationCore, wasmCoreLoader, type CoreLoader } from './loadConversationCore';
import { MemoryLog } from '../testing/conversationHarness';

const versions = { coreApi: CORE_API, schema: '1.5.0', core: '0.1.0+test' };
const loader = (overrides: Partial<CoreLoader> = {}): CoreLoader => ({ init: async () => undefined, versions: () => versions, ...overrides });

describe('loadConversationCore', () => {
  it('loads the real vendored WASM, checks CORE_API and reports conversation.core.loaded ok with the version', async () => {
    const log = new MemoryLog();
    const loaded = await loadConversationCore(log, wasmCoreLoader);
    expect(loaded.versions.coreApi).toBe(CORE_API);
    expect(loaded.versions.core).toMatch(/^0\.1\.0/);
    expect(loaded.coreVersions().schema).toBe(loaded.versions.schema);
    expect(typeof loaded.core.open).toBe('function');
    expect(log.of('conversation.core.loaded')).toMatchObject([{ outcome: 'ok', fields: { version: loaded.versions.core, coreApi: CORE_API } }]);
  });

  it('refuses a core of another CORE_API (INCOMPATIBLE_CORE_API) before keeping anything', async () => {
    const log = new MemoryLog();
    await expect(loadConversationCore(log, loader({ versions: () => ({ ...versions, coreApi: CORE_API + 1 }) }))).rejects.toMatchObject({ name: 'ConversationCoreLoadError', code: 'INCOMPATIBLE_CORE_API' });
    expect(log.of('conversation.core.loaded')).toMatchObject([{ outcome: 'violation', fields: { code: 'INCOMPATIBLE_CORE_API' } }]);
    await expect(loadConversationCore(new MemoryLog(), loader(), CORE_API + 1)).rejects.toBeInstanceOf(ConversationCoreLoadError);
  });

  it('turns any load failure into WASM_LOAD_FAILED, without the cause or its path in the error nor the trace', async () => {
    const log = new MemoryLog();
    const failing = loader({ init: async () => { throw new Error('ENOENT /secret/path/to/core.wasm'); } });
    const error = (await loadConversationCore(log, failing).then(() => undefined, (caught: unknown) => caught)) as ConversationCoreLoadError;
    expect(error).toBeInstanceOf(ConversationCoreLoadError);
    expect(error.code).toBe('WASM_LOAD_FAILED');
    expect(error.message).not.toContain('/secret');
    expect(JSON.stringify(log.records)).not.toContain('/secret');
    expect(log.of('conversation.core.loaded')).toMatchObject([{ outcome: 'violation', fields: { code: 'WASM_LOAD_FAILED' } }]);
  });
});

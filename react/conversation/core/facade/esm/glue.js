/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { CORE_API } from './contract.js';
import { ConversationCoreError, IncompatibleCoreApi } from './errors.js';
let loaded = null;
/**
 * Instantiates the WASM and checks `CORE_API` before any other call (docs/contract.md §1.3): a core speaking another
 * `CORE_API` is refused with `IncompatibleCoreApi` and nothing is kept. Calling it again with the same glue is a no-op.
 * (Node: `initFromDirectory` in `node.ts`; browser: pass `fetch(url)` as `wasm`.)
 */
export async function initConversationCore(glue, wasm) {
    if (loaded === glue)
        return;
    try {
        await glue.default({ module_or_path: await wasm });
    }
    catch (thrown) {
        const reason = thrown instanceof Error ? thrown.message : String(thrown);
        throw new ConversationCoreError('WASM_LOAD_FAILED', `the WASM could not be loaded: ${reason}`, { cause: thrown });
    }
    const actual = glue.apiVersion();
    if (actual !== CORE_API)
        throw new IncompatibleCoreApi(CORE_API, actual);
    loaded = glue;
}
/** The loaded glue; `NOT_INITIALISED` before `initConversationCore` succeeded. */
export function requireGlue() {
    if (loaded === null)
        throw new ConversationCoreError('NOT_INITIALISED', 'call initConversationCore() first');
    return loaded;
}
/** Versions of the loaded core. */
export function coreVersions() {
    const glue = requireGlue();
    return { coreApi: glue.apiVersion(), schema: glue.schemaVersion(), core: glue.coreVersion() };
}
/** Runs a call into the WASM; whatever it throws comes out as a `ConversationCoreError`. */
export function guard(call) {
    try {
        return call();
    }
    catch (thrown) {
        throw ConversationCoreError.fromThrown(thrown);
    }
}

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initConversationCore = initConversationCore;
exports.requireGlue = requireGlue;
exports.coreVersions = coreVersions;
exports.guard = guard;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const contract_js_1 = require("./contract.js");
const errors_js_1 = require("./errors.js");
let loaded = null;
/**
 * Instantiates the WASM and checks `CORE_API` before any other call (docs/contract.md §1.3): a core speaking another
 * `CORE_API` is refused with `IncompatibleCoreApi` and nothing is kept. Calling it again with the same glue is a no-op.
 * (Node: `initFromDirectory` in `node.ts`; browser: pass `fetch(url)` as `wasm`.)
 */
async function initConversationCore(glue, wasm) {
    if (loaded === glue)
        return;
    try {
        await glue.default({ module_or_path: await wasm });
    }
    catch (thrown) {
        const reason = thrown instanceof Error ? thrown.message : String(thrown);
        throw new errors_js_1.ConversationCoreError('WASM_LOAD_FAILED', `the WASM could not be loaded: ${reason}`, { cause: thrown });
    }
    const actual = glue.apiVersion();
    if (actual !== contract_js_1.CORE_API)
        throw new errors_js_1.IncompatibleCoreApi(contract_js_1.CORE_API, actual);
    loaded = glue;
}
/** The loaded glue; `NOT_INITIALISED` before `initConversationCore` succeeded. */
function requireGlue() {
    if (loaded === null)
        throw new errors_js_1.ConversationCoreError('NOT_INITIALISED', 'call initConversationCore() first');
    return loaded;
}
/** Versions of the loaded core. */
function coreVersions() {
    const glue = requireGlue();
    return { coreApi: glue.apiVersion(), schema: glue.schemaVersion(), core: glue.coreVersion() };
}
/** Runs a call into the WASM; whatever it throws comes out as a `ConversationCoreError`. */
function guard(call) {
    try {
        return call();
    }
    catch (thrown) {
        throw errors_js_1.ConversationCoreError.fromThrown(thrown);
    }
}

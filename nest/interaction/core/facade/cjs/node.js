"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_WASM_DIRECTORY = void 0;
exports.initFromDirectory = initFromDirectory;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// RELEASE variant of `src/node.ts` for the CommonJS build: core/release/build-ts.sh puts this file in place of `node.ts` in the
// archive's `facade/cjs/` and turns `../src/` into `./`. It uses no ES-module-only API: the WASM is located by `__dirname` and
// loaded with `require()` from the wasm-bindgen `--target nodejs` output (`node/` of the archive, a sibling of `facade/`), whose
// glue reads its own `.wasm` synchronously when it is loaded.
const node_path_1 = require("node:path");
const errors_js_1 = require("./errors.js");
const glue_js_1 = require("./glue.js");
/** `node/` of the release archive: `facade/cjs/` is two levels below the archive root. */
exports.DEFAULT_WASM_DIRECTORY = (0, node_path_1.join)(__dirname, '..', '..', 'node');
// One adapter per directory, so that a second `initFromDirectory` hands `initConversationCore` the same glue (a no-op).
const adapters = new Map();
/** Loads the CommonJS glue of `dir` and gives it the `default()` initialiser the facade calls (the glue is already instantiated). */
function loadGlue(dir) {
    const known = adapters.get(dir);
    if (known !== undefined)
        return known;
    try {
        const raw = require((0, node_path_1.join)(dir, 'vx_conversation_core.js'));
        const glue = { ...raw, default: async () => undefined };
        adapters.set(dir, glue);
        return glue;
    }
    catch (thrown) {
        const reason = thrown instanceof Error ? thrown.message : String(thrown);
        throw new errors_js_1.ConversationCoreError('WASM_LOAD_FAILED', `the WASM could not be loaded from ${dir}: ${reason}`, { cause: thrown });
    }
}
/**
 * Node helper: loads the CommonJS glue and the `.wasm` from a wasm-bindgen `--target nodejs` directory (default: the archive's
 * `node/`) and initialises the facade, which checks `CORE_API`.
 */
async function initFromDirectory(directory = exports.DEFAULT_WASM_DIRECTORY) {
    const glue = loadGlue((0, node_path_1.resolve)(directory));
    await (0, glue_js_1.initConversationCore)(glue, new Uint8Array(0));
    return glue;
}

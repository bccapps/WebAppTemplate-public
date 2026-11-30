/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// RELEASE variant of `src/node.ts` for the ESM build: core/release/build-ts.sh puts this file in place of `node.ts` in the
// archive's `facade/esm/` and turns `../src/` into `./`. the same helper, but the default directory is `web/` of the archive (the `--target web` glue and
// its `.wasm`, read as bytes) instead of `core/wasm/pkg` of the repository.
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { initConversationCore } from './glue.js';
/** `web/` of the release archive: `facade/esm/` is two levels below the archive root. */
export const DEFAULT_WASM_DIRECTORY = fileURLToPath(new URL('../../web/', import.meta.url));
/**
 * Node helper: loads the glue and the `.wasm` from a wasm-bindgen `--target web` directory (default: the archive's `web/`)
 * and initialises the facade, which checks `CORE_API`.
 */
export async function initFromDirectory(directory = DEFAULT_WASM_DIRECTORY) {
    const dir = resolve(directory);
    const glue = (await import(pathToFileURL(join(dir, 'vx_conversation_core.js')).href));
    await initConversationCore(glue, new Uint8Array(await readFile(join(dir, 'vx_conversation_core_bg.wasm'))));
    return glue;
}

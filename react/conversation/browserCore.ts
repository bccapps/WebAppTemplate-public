/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The browser part of the vendored release (`core/facade/esm` + `core/web`): the shared conversation core as WASM, used by the React kit's `project`
// and `core` ports. Nothing here runs before `initBrowserCore` / the module's loader is called, and the kit itself never imports it (it only needs
// the ports): a page that does not draw the kit pays for neither.
import type { WasmGlue, WasmSource } from './core/facade/esm/index.js';

/** The facade of the core (`util`, `ConversationCore`, `coreVersions`, the generated contract types), once the WASM is initialised. */
export type BrowserCore = typeof import('./core/facade/esm/index.js');

/**
 * Initialises the facade with the given WASM source (bytes, a compiled module, a URL or `fetch(url)`), then checks `CORE_API` (an incompatible core
 * is refused before any other call). Calling it again with the same glue is a no-op, so every caller shares the one instance.
 */
export async function initBrowserCore(wasm: WasmSource): Promise<BrowserCore> {
  const [facade, glue] = await Promise.all([import('./core/facade/esm/index.js'), import('./core/web/vx_conversation_core.js')]);
  await facade.initConversationCore(glue as unknown as WasmGlue, wasm);
  return facade;
}

/** The importer of `conversationCoreLoader`: the `.wasm` is an asset of the bundle (Vite `?url`), fetched on the first call. */
export async function importBrowserCore(): Promise<BrowserCore> {
  const { default: wasmUrl } = await import('./core/web/vx_conversation_core_bg.wasm?url');
  return initBrowserCore(fetch(wasmUrl));
}

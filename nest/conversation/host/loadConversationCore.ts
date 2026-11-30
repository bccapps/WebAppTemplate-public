/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { CORE_API, ConversationCore, IncompatibleCoreApi, coreVersions } from '../core/facade/cjs';
import type { CoreVersions } from '../core/facade/cjs';
import { initFromDirectory } from '../core/facade/cjs/node';
import type { ConversationLog } from '../ports';

/** Why the core could not be loaded (`INCOMPATIBLE_CORE_API`: glue or WASM of another `CORE_API`; `WASM_LOAD_FAILED`: anything else). */
export type CoreLoadFailure = 'INCOMPATIBLE_CORE_API' | 'WASM_LOAD_FAILED';

/** Thrown at startup: the app refuses to start without a usable core. Carries the code only, never the load error's message (a path). */
export class ConversationCoreLoadError extends Error {
  constructor(readonly code: CoreLoadFailure) {
    super(`the conversation core cannot be loaded (${code})`);
    this.name = 'ConversationCoreLoadError';
  }
}

/** The loaded core as the rest of the module needs it: the façade's class and its version report. */
export interface LoadedCore {
  core: typeof ConversationCore;
  coreVersions: () => CoreVersions;
  versions: CoreVersions;
}

/** What loading needs, injectable by a spec. */
export interface CoreLoader {
  /** Loads the WASM (once per process); throws on failure. */
  init(): Promise<unknown>;
  versions(): CoreVersions;
}

export const wasmCoreLoader: CoreLoader = { init: () => initFromDirectory(), versions: coreVersions };

/**
 * Loads the core once at startup (`initFromDirectory` of the vendored `node/`), checks `CORE_API` and reports `conversation.core.loaded`.
 * A glue or WASM of another `CORE_API` is refused before any call; any failure is `ConversationCoreLoadError`: the app does not start.
 */
export async function loadConversationCore(log: ConversationLog, loader: CoreLoader = wasmCoreLoader, expectedApi: number = CORE_API): Promise<LoadedCore> {
  try {
    await loader.init();
    const versions = loader.versions();
    if (versions.coreApi !== expectedApi) throw new IncompatibleCoreApi(expectedApi, versions.coreApi);
    log.trace('conversation.core.loaded', 'ok', { version: versions.core, coreApi: versions.coreApi, schema: versions.schema });
    return { core: ConversationCore, coreVersions: loader.versions, versions };
  } catch (error) {
    const code: CoreLoadFailure = error instanceof IncompatibleCoreApi ? 'INCOMPATIBLE_CORE_API' : 'WASM_LOAD_FAILED';
    log.trace('conversation.core.loaded', 'violation', { code });
    throw new ConversationCoreLoadError(code);
  }
}

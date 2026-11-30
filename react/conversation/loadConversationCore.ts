/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { importBrowserCore } from './browserCore';
import type { BrowserCore } from './browserCore';

/** An error whose `code` is a stable key of `locales` (`conversation.error.<code>`), never a message with a path or a cause. */
export class ConversationCoreUnavailableError extends Error {
  constructor(readonly code: 'CORE_NOT_VENDORED' | 'CORE_LOAD_FAILED') {
    super(`the conversation core is unavailable (${code})`);
    this.name = 'ConversationCoreUnavailableError';
  }
}

/** A loader that imports at most once, on demand. */
export interface LazyLoader<T> {
  /** Starts the import on the first call; later calls share the result. A failure is not kept: the next call tries again. */
  load(): Promise<T>;
  /** True once the import has succeeded. */
  isLoaded(): boolean;
}

/** Wraps a dynamic `import()` so that nothing is fetched until a component asks (DP-6) and a failed fetch can be retried. */
export function createLazyLoader<T>(importer: () => Promise<T>): LazyLoader<T> {
  let pending: Promise<T> | null = null;
  let loaded = false;
  return {
    load(): Promise<T> {
      if (pending === null) {
        pending = importer().then(
          (module) => {
            loaded = true;
            return module;
          },
          (error: unknown) => {
            pending = null;
            throw error instanceof ConversationCoreUnavailableError ? error : new ConversationCoreUnavailableError('CORE_LOAD_FAILED');
          },
        );
      }
      return pending;
    },
    isLoaded: () => loaded,
  };
}

/**
 * The WASM core of the browser (`core/facade/esm` + `core/web` of the release, vendored by `node ../../nest/conversation/scripts/vendor-core.mjs --from
 * <archive> --dest ../../react/conversation/core --only facade/esm,web,types,kits/react,kits/messages,schema`), loaded on demand: no page that does
 * not show the kit pays for it. `load()` resolves to the facade (`util`, `coreVersions`…) once the WASM is initialised and `CORE_API` checked.
 */
export const conversationCoreLoader: LazyLoader<BrowserCore> = createLazyLoader(importBrowserCore);

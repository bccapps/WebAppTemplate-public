/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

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
 * The WASM core of the browser (`facade/esm` + `web/` of the release), loaded on demand: no page that does not show the kit pays for it.
 * C1 vendors nothing for the front (`core/` is absent), so the importer says so; the lot that brings the kit React vendors the browser
 * part (`node ../../nest/conversation/scripts/vendor-core.mjs --from <archive> --dest ../../react/conversation/core --only facade/esm,web,types,kits/react,kits/messages,schema`)
 * and replaces the importer by `() => import('./core/facade/esm')`.
 */
export const conversationCoreLoader: LazyLoader<unknown> = createLazyLoader(() => Promise.reject(new ConversationCoreUnavailableError('CORE_NOT_VENDORED')));

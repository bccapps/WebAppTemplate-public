/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { CoreError, CoreErrorCode } from '../../types/index.js';
export type { CoreError, CoreErrorCode };
/** Failures that come from the facade itself, not from the core. */
export type FacadeErrorCode = 'NOT_INITIALISED' | 'INCOMPATIBLE_CORE_API' | 'WASM_LOAD_FAILED' | 'CLOSED';
/** Where a failure happened, when the core says so. */
export interface ErrorDetails {
    eventIndex?: number | undefined;
    path?: string | undefined;
    cause?: unknown;
}
/** Every failure of the facade: an error the core described, or one of the facade's own (`FacadeErrorCode`). */
export declare class ConversationCoreError extends Error {
    readonly code: CoreErrorCode | FacadeErrorCode;
    readonly eventIndex: number | undefined;
    readonly path: string | undefined;
    constructor(code: CoreErrorCode | FacadeErrorCode, message: string, details?: ErrorDetails);
    /** The error of a `CoreError` the core answered. */
    static fromCore(core: CoreError): ConversationCoreError;
    /**
     * Maps what the WASM threw: a wasm-bindgen `Error` whose `message` is the `CoreError` JSON becomes that error; anything
     * else (a trap such as `RuntimeError: unreachable`, an unknown code) is `INTERNAL`, the original kept as `cause`.
     */
    static fromThrown(thrown: unknown): ConversationCoreError;
}
/** The core speaks another `CORE_API` than the one this facade was written for: refused before any other call. */
export declare class IncompatibleCoreApi extends ConversationCoreError {
    readonly expected: number;
    readonly actual: number;
    constructor(expected: number, actual: number);
}
/** Parses a `CoreError` JSON; `null` when the text is not one (or carries a code this facade does not know). */
export declare function parseCoreError(text: string): CoreError | null;
/** Whether a decoded JSON value has the shape of a `CoreError`. */
export declare function isCoreError(value: unknown): value is CoreError;

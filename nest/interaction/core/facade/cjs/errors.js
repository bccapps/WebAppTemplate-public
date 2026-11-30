"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Errors of the facade. `CoreError` and `CoreErrorCode` are the contract's (core/bindings/ts, generated from
// core/src/contract/error.rs, docs/contract.md §2.1).
Object.defineProperty(exports, "__esModule", { value: true });
exports.IncompatibleCoreApi = exports.ConversationCoreError = void 0;
exports.parseCoreError = parseCoreError;
exports.isCoreError = isCoreError;
/** Every code of the contract: the `Record` makes the compiler refuse a list that misses one. */
const CODES = {
    INVALID_JSON: true,
    INVALID_REQUEST: true,
    INVALID_EVENT: true,
    CLOCK_REGRESSION: true,
    SNAPSHOT_INCOMPATIBLE: true,
    NOT_IMPLEMENTED: true,
    INTERNAL: true,
};
const CORE_CODES = new Set(Object.keys(CODES));
/** Every failure of the facade: an error the core described, or one of the facade's own (`FacadeErrorCode`). */
class ConversationCoreError extends Error {
    code;
    eventIndex;
    path;
    constructor(code, message, details = {}) {
        super(message, 'cause' in details ? { cause: details.cause } : undefined);
        this.name = 'ConversationCoreError';
        this.code = code;
        this.eventIndex = details.eventIndex;
        this.path = details.path;
    }
    /** The error of a `CoreError` the core answered. */
    static fromCore(core) {
        return new ConversationCoreError(core.code, core.message, { eventIndex: core.eventIndex, path: core.path });
    }
    /**
     * Maps what the WASM threw: a wasm-bindgen `Error` whose `message` is the `CoreError` JSON becomes that error; anything
     * else (a trap such as `RuntimeError: unreachable`, an unknown code) is `INTERNAL`, the original kept as `cause`.
     */
    static fromThrown(thrown) {
        if (thrown instanceof ConversationCoreError)
            return thrown;
        const message = thrown instanceof Error ? thrown.message : String(thrown);
        const core = parseCoreError(message);
        return core === null ? new ConversationCoreError('INTERNAL', message, { cause: thrown }) : ConversationCoreError.fromCore(core);
    }
}
exports.ConversationCoreError = ConversationCoreError;
/** The core speaks another `CORE_API` than the one this facade was written for: refused before any other call. */
class IncompatibleCoreApi extends ConversationCoreError {
    expected;
    actual;
    constructor(expected, actual) {
        super('INCOMPATIBLE_CORE_API', `the core speaks CORE_API ${actual}, this facade needs ${expected}`);
        this.name = 'IncompatibleCoreApi';
        this.expected = expected;
        this.actual = actual;
    }
}
exports.IncompatibleCoreApi = IncompatibleCoreApi;
/** Parses a `CoreError` JSON; `null` when the text is not one (or carries a code this facade does not know). */
function parseCoreError(text) {
    let value;
    try {
        value = JSON.parse(text);
    }
    catch {
        return null;
    }
    return isCoreError(value) ? value : null;
}
/** Whether a decoded JSON value has the shape of a `CoreError`. */
function isCoreError(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const { code, message, eventIndex, path } = value;
    return (typeof code === 'string' &&
        CORE_CODES.has(code) &&
        typeof message === 'string' &&
        (eventIndex === undefined || typeof eventIndex === 'number') &&
        (path === undefined || typeof path === 'string'));
}

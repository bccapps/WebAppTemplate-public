"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationCore = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const errors_js_1 = require("./errors.js");
const glue_js_1 = require("./glue.js");
/**
 * One conversation. `open` and `restore` throw a `ConversationCoreError` when the core refuses the configuration or the
 * snapshot. Single writer: the host serialises the calls of one instance.
 */
class ConversationCore {
    #inner;
    #closed = false;
    constructor(inner) {
        this.#inner = inner;
    }
    /** Creates a conversation from its configuration. Throws when the core refuses it. */
    static open(config) {
        const glue = (0, glue_js_1.requireGlue)();
        return new ConversationCore((0, glue_js_1.guard)(() => new glue.ConversationCore(JSON.stringify(config))));
    }
    /** Recreates a conversation from a snapshot (`snapshot()`): an opaque JSON text the host stored. */
    static restore(snapshot) {
        const glue = (0, glue_js_1.requireGlue)();
        return new ConversationCore((0, glue_js_1.guard)(() => glue.ConversationCore.restore(snapshot)));
    }
    /** Applies events in order. A refused event does not throw: `ok: false` and `error` say what and where. */
    step(events) {
        return this.#call(() => JSON.parse(this.#inner.step(JSON.stringify(events))));
    }
    /** The live state as an opaque JSON text, restorable with `ConversationCore.restore`. */
    snapshot() {
        return this.#call(() => this.#inner.snapshot());
    }
    /** Frees the WASM instance. Idempotent; every other call then throws `CLOSED`. */
    close() {
        if (this.#closed)
            return;
        this.#closed = true;
        this.#inner.free();
    }
    #call(call) {
        if (this.#closed)
            throw new errors_js_1.ConversationCoreError('CLOSED', 'this conversation is closed');
        return (0, glue_js_1.guard)(call);
    }
}
exports.ConversationCore = ConversationCore;

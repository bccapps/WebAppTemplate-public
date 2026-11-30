"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// A bounded memory of strings (event ids, room ids): once `cap` are held, the oldest is forgotten. Nothing the connector
// remembers about a homeserver grows without limit (a person can make a bot meet any number of rooms).
Object.defineProperty(exports, "__esModule", { value: true });
exports.RecentSet = void 0;
class RecentSet {
    #cap;
    #items = new Set();
    constructor(cap) {
        this.#cap = cap;
    }
    has(value) {
        return this.#items.has(value);
    }
    delete(value) {
        this.#items.delete(value);
    }
    /** Remembers `value` as the newest (an old one is forgotten beyond the cap). */
    add(value) {
        this.#items.delete(value);
        if (this.#items.size >= this.#cap)
            this.#items.delete(this.#items.values().next().value ?? '');
        this.#items.add(value);
    }
}
Object.defineProperty(exports, "RecentSet", { enumerable: true, get: function () { return RecentSet; } });

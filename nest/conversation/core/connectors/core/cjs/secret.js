"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRESS_SECRET = exports.SecretRef = void 0;
Object.defineProperty(exports, "isSecretRef", { enumerable: true, get: function () { return isSecretRef; } });
Object.defineProperty(exports, "revealSecret", { enumerable: true, get: function () { return revealSecret; } });
Object.defineProperty(exports, "pressOriginOf", { enumerable: true, get: function () { return pressOriginOf; } });
Object.defineProperty(exports, "pressSecretOf", { enumerable: true, get: function () { return pressSecretOf; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// A typed slot for a credential that must travel with a value but never leave through serialisation (docs/connectors.md §2,
// « SecretRef »): the interaction token of a Discord press (15 minutes, speaks as the bot) rides on the `PressOrigin` the host
// keeps, logs next to its own ids and may copy or persist. A `SecretRef` has NO own property at all: its value lives in a
// module-private `WeakMap`, so nothing that enumerates an object finds it, and the only way to read it is `revealSecret`.
//  - `JSON.stringify` writes the string `"[secret]"` (`toJSON`), `String(ref)` and a template literal write `[secret]`;
//  - `util.inspect` (and so `console.log`, even with `showHidden`) writes `SecretRef [secret]`: the custom inspector runs first;
//  - a spread (`{ ...ref }`), `Object.keys`, `Object.getOwnPropertyNames`, `Reflect.ownKeys` give nothing: there is nothing own;
//  - `structuredClone(ref)` (and a `postMessage`, a `v8.serialize`) turns a class instance into a PLAIN OBJECT without its
//    prototype and without anything that is not an own data property: the copy is `{}`, not a `SecretRef`, so `isSecretRef` is
//    false and `revealSecret` finds nothing: a cloned origin has lost its secret (the fail-safe: the connector says `NO_FOLLOWUP`);
//  - a copy built with `Object.create(SecretRef.prototype)` is not registered either.
const node_util_1 = require("node:util");
const VALUES = new WeakMap();
const MASK = '[secret]';
/** An opaque holder of one secret string. Build with `new SecretRef(value)`; read with `revealSecret` (and nothing else). */
class SecretRef {
    constructor(value) {
        if (typeof value !== 'string' || value === '')
            throw new Error('SecretRef: a non-empty string');
        VALUES.set(this, value);
        Object.freeze(this);
    }
    toJSON() {
        return MASK;
    }
    toString() {
        return MASK;
    }
    [node_util_1.inspect.custom]() {
        return `SecretRef ${MASK}`;
    }
}
Object.defineProperty(exports, "SecretRef", { enumerable: true, get: function () { return SecretRef; } });
/** True for a real `SecretRef` (not a clone, a copy or a look-alike). */
function isSecretRef(value) {
    return typeof value === 'object' && value !== null && VALUES.has(value);
}
/**
 * The secret a `SecretRef` holds, or undefined for anything else (a structured clone, a look-alike, a plain string). The ONE
 * door to the value: a connector calls it at the single point where it uses the credential, and never logs or returns it.
 */
function revealSecret(ref) {
    return typeof ref === 'object' && ref !== null ? VALUES.get(ref) : undefined;
}
/**
 * Where a press origin keeps its credential: one slot, under a symbol, so the origin's string facts (`user`, `message`…)
 * keep their type and no JSON, `Object.keys` or `for…in` ever meets it. The value is a `SecretRef`, safe to serialise by
 * itself; a structured clone drops symbol-keyed properties altogether.
 */
exports.PRESS_SECRET = Symbol('vcc.press.secret');
/** A frozen origin: `facts` and, when given, the credential in its slot. */
function pressOriginOf(facts, secret) {
    const origin = { ...facts };
    if (secret !== undefined)
        origin[exports.PRESS_SECRET] = new SecretRef(secret);
    return Object.freeze(origin);
}
/** The credential of a press origin, or undefined when it has none (or lost it: a clone, a JSON round trip). */
function pressSecretOf(origin) {
    return revealSecret(origin[exports.PRESS_SECRET]);
}

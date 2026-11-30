/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { inspect } from 'node:util';
/** An opaque holder of one secret string. Build with `new SecretRef(value)`; read with `revealSecret` (and nothing else). */
export declare class SecretRef {
    constructor(value: string);
    toJSON(): string;
    toString(): string;
    [inspect.custom](): string;
}
/** True for a real `SecretRef` (not a clone, a copy or a look-alike). */
export declare function isSecretRef(value: unknown): value is SecretRef;
/**
 * The secret a `SecretRef` holds, or undefined for anything else (a structured clone, a look-alike, a plain string). The ONE
 * door to the value: a connector calls it at the single point where it uses the credential, and never logs or returns it.
 */
export declare function revealSecret(ref: unknown): string | undefined;
/**
 * Where a press origin keeps its credential: one slot, under a symbol, so the origin's string facts (`user`, `message`…)
 * keep their type and no JSON, `Object.keys` or `for…in` ever meets it. The value is a `SecretRef`, safe to serialise by
 * itself; a structured clone drops symbol-keyed properties altogether.
 */
export declare const PRESS_SECRET: unique symbol;
/** The string facts of a press, as the channel names them (chat, message, user), and optionally its credential slot. */
export interface PressOrigin {
    readonly [fact: string]: string;
    readonly [PRESS_SECRET]?: SecretRef;
}
/** A frozen origin: `facts` and, when given, the credential in its slot. */
export declare function pressOriginOf(facts: Readonly<Record<string, string>>, secret?: string): PressOrigin;
/** The credential of a press origin, or undefined when it has none (or lost it: a clone, a JSON round trip). */
export declare function pressSecretOf(origin: PressOrigin): string | undefined;

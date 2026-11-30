/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Redactor } from './redaction.js';
export type TraceLevel = 'debug' | 'info' | 'warn' | 'error';
export type TraceInput = string | number | boolean;
/** What reaches the sink: scalars that passed the sanitizer. */
export type TraceFields = Readonly<Record<string, TraceInput>>;
/** A trace as the sink receives it. `tag` is `conv.connector.*`. */
export interface TraceRecord {
    readonly tag: string;
    readonly level: TraceLevel;
    readonly fields: TraceFields;
}
/** Where traces go (AgentHub: `vtrace`; a test: an array). Must not throw; a throwing sink is ignored. */
export interface TraceSink {
    write(record: TraceRecord): void;
}
/** A run of 32+ url-safe characters mixing lower case, upper case and digits: the shape of a random secret or code. */
export declare function looksRandom(value: string): boolean;
/** The fields that may be written, and how many were dropped. */
export declare function sanitizeFields(fields: Readonly<Record<string, TraceInput>>, redact?: Redactor): {
    fields: TraceFields;
    dropped: number;
};
/** Writes sanitized traces to a sink; without a sink, nothing. Never throws. */
export declare class ConnectorTracer {
    #private;
    constructor(sink?: TraceSink, redact?: Redactor);
    emit(tag: string, level: TraceLevel, fields?: Readonly<Record<string, TraceInput>>): void;
}

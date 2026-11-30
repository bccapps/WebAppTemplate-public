/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Redactor, RenderPlan } from '../../core/cjs/index.js';
export interface SubjectOptions {
    readonly fallback: string;
    readonly prefix?: string;
    readonly redact: Redactor;
    /** The message continues a thread: `Re: ` once. */
    readonly reply: boolean;
}
/** The subject of the e-mail of `plan`. */
export declare function subjectOf(plan: RenderPlan, options: SubjectOptions): string;

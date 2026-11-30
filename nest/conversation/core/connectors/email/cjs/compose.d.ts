/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ExecuteRequest, FailureClass } from '../../core/cjs/index.js';
import type { EmailConnectorConfig, EmailNoticeLang, EmailSendOptions } from './types.js';
export type Step<T> = {
    readonly ok: true;
    readonly value: T;
} | {
    readonly ok: false;
    readonly failure: FailureClass;
    readonly code: string;
};
export interface ComposedEmail {
    readonly to: string;
    readonly subject: string;
    readonly html: string;
    readonly options: EmailSendOptions;
    readonly links: number;
}
/** The configuration with its defaults applied (`resolveConfig` of the connector). */
export interface ComposeConfig extends EmailConnectorConfig {
    readonly maxAttachmentBytes: number;
    readonly noticeLang: EmailNoticeLang;
    readonly redact: (text: string) => string;
}
/** The e-mail of `request`, or the class and code of the refusal. */
export declare function composeEmail(config: ComposeConfig, request: ExecuteRequest): Step<ComposedEmail>;

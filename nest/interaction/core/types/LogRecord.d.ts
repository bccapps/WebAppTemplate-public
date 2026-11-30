/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { LogLevel } from "./LogLevel";
import type { Scalar } from "./Scalar";
/**
 * `Log`: a trace at a decision point (plan §12), relayed by the host (`vtrace`, black box). No response. Fields
 * carry stable correlation ids (conversation, ticket, message), never a content, a token or personal data.
 */
export type LogRecord = {
    /**
     * `conv.inbound.*`, `conv.addr.*`, `conv.ticket.*`, `conv.delivery.*`, `conv.project.*`.
     */
    tag: string;
    level: LogLevel;
    fields: {
        [key in string]?: Scalar;
    };
};

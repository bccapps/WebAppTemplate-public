/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { CoreErrorCode } from "./CoreErrorCode";
/**
 * A structured error: `code`, a human-readable `message`, and where it happened when known.
 */
export type CoreError = {
    code: CoreErrorCode;
    message: string;
    /**
     * Index of the faulty event in the batch of `step`.
     */
    eventIndex?: number;
    /**
     * Where in the JSON input (`/3/inbound/t`).
     */
    path?: string;
};

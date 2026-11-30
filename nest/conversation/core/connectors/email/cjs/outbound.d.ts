/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeliveryResult, ExecuteOutcome, ExecuteRequest } from '../../core/cjs/index.js';
import type { ComposeConfig } from './compose.js';
import type { EmailSendResult } from './types.js';
/** The class and code of a failed send: the SMTP reply code when the adapter gave one, else the kind of error. */
export declare function classifySend(result: EmailSendResult): DeliveryResult;
/** `execute` of the connector: one plan, one e-mail. */
export declare function executeEmail(config: ComposeConfig, request: ExecuteRequest): Promise<ExecuteOutcome>;

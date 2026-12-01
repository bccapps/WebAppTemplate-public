/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { InboundInput } from '../../facade/esm/index.js';
import type { DispatchResult, KitPorts, OutputGroup } from './types.js';
/** A code the host returned, kept only if it has the contract's shape; anything else is shown as `unknown`. */
export declare function safeCode(code: unknown): string;
/**
 * The one way out (contract §2.2): wraps a contract input with its send id and hands it to the host. Only ids go to the
 * trace (R11): the input type, the send id, the conversation id, the host's code: never a text or a typed value. A `group` (the
 * files of a grouped send, `FilesPort.grouped`) rides on the same output; the trace only counts them.
 */
export declare function sendInput(ports: KitPorts, input: InboundInput, conversationId?: string, group?: OutputGroup): Promise<DispatchResult>;
/** Hands a focus (the person engaged with the conversation) to the host. */
export declare function sendFocus(ports: KitPorts, target?: string): Promise<DispatchResult>;

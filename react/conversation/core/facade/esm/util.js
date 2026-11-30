/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { ConversationCoreError, isCoreError } from './errors.js';
import { guard, requireGlue } from './glue.js';
/**
 * The stateless functions of the core (`project` today): the request goes in as JSON, the response comes back typed.
 * A `{ "fn": "error" }` answer is thrown as a `ConversationCoreError` carrying the core's code and message.
 */
export function util(request) {
    const glue = requireGlue();
    const wire = guard(() => JSON.parse(glue.util(JSON.stringify(request))));
    if (wire.fn !== 'error')
        return wire;
    if (!isCoreError(wire.error))
        throw new ConversationCoreError('INTERNAL', 'the core answered a malformed error');
    throw ConversationCoreError.fromCore(wire.error);
}

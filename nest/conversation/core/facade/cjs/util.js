"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.util = util;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const errors_js_1 = require("./errors.js");
const glue_js_1 = require("./glue.js");
/**
 * The stateless functions of the core (`project` today): the request goes in as JSON, the response comes back typed.
 * A `{ "fn": "error" }` answer is thrown as a `ConversationCoreError` carrying the core's code and message.
 */
function util(request) {
    const glue = (0, glue_js_1.requireGlue)();
    const wire = (0, glue_js_1.guard)(() => JSON.parse(glue.util(JSON.stringify(request))));
    if (wire.fn !== 'error')
        return wire;
    if (!(0, errors_js_1.isCoreError)(wire.error))
        throw new errors_js_1.ConversationCoreError('INTERNAL', 'the core answered a malformed error');
    throw errors_js_1.ConversationCoreError.fromCore(wire.error);
}

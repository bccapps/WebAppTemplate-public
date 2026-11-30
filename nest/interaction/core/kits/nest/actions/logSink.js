"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NestLogSink = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const common_1 = require("@nestjs/common");
/** The default sink: one Nest logger line per record, `tag` then the fields as JSON (ids and numbers only). */
class NestLogSink {
    #logger = new common_1.Logger('ConversationKit');
    write(record, conversationId) {
        const line = `${record.tag} ${JSON.stringify({ conversationId, ...record.fields })}`;
        if (record.level === 'error')
            this.#logger.error(line);
        else if (record.level === 'warn')
            this.#logger.warn(line);
        else if (record.level === 'debug')
            this.#logger.debug(line);
        else
            this.#logger.log(line);
    }
}
exports.NestLogSink = NestLogSink;

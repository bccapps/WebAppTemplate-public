/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest, Redactor, SeenRequest } from '../../core/cjs/index.js';
import type { BotApi } from './botApi.js';
import type { TelegramFiles } from './files.js';
export declare class TelegramSender {
    #private;
    constructor(api: BotApi, redact: Redactor, files: TelegramFiles);
    send(request: ExecuteRequest): Promise<ExecuteOutcome>;
    edit(request: EditRequest): Promise<ExecuteOutcome>;
    remove(request: DeleteRequest): Promise<DeliveryResult>;
    /** « typing… » in a chat: Telegram shows it for five seconds, or until the bot's next message there. */
    typing(address: string): Promise<DeliveryResult>;
    /** The bot's « seen » reaction on its own messages (`setMessageReaction` replaces the bot's reaction: marking twice changes nothing). */
    markSeen(request: SeenRequest): Promise<DeliveryResult>;
    /** Closes the progress bar of a pressed button (`text`: a short notice, masked by the connector's `Redactor`, 200 characters at most). */
    answer(callbackQueryId: string, text?: string): Promise<DeliveryResult>;
}

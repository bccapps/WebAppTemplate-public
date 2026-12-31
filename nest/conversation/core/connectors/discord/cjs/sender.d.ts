/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ChannelTarget, DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest, PressOrigin, Redactor, SeenRequest, UploadFile } from '../../core/cjs/index.js';
import type { DiscordApi } from './discordApi.js';
import type { DiscordFiles } from './files.js';
/** `SUPPRESS_NOTIFICATIONS`: no push nor desktop notification (what `@silent` does in the client). */
export declare const SUPPRESS_NOTIFICATIONS = 4096;
export declare class DiscordSender {
    #private;
    constructor(api: DiscordApi, redact: Redactor, application: string, clock: () => number, files: DiscordFiles);
    send(request: ExecuteRequest): Promise<ExecuteOutcome>;
    /** Files already in hand, sent on their own (a voice answer, a picture); refused before any call when one is empty or too large. */
    sendFiles(target: ChannelTarget, files: readonly UploadFile[]): Promise<ExecuteOutcome>;
    /** « The bot is typing » at `target`. */
    typing(target: ChannelTarget): Promise<DeliveryResult>;
    /** The bot's « seen » reaction on its own messages, each named with its channel by its ref. */
    markSeen(request: SeenRequest): Promise<DeliveryResult>;
    edit(request: EditRequest): Promise<ExecuteOutcome>;
    remove(request: DeleteRequest): Promise<DeliveryResult>;
    /**
     * The acknowledgement of a pressed button. The acknowledgement Discord requires (within 3 s) is the HTTP answer the host gives
     * the interaction request (`{"type":6}`, answers.ts), not an API call: with no notice there is nothing to send
     * (`skipped/ACK_IS_HTTP_RESPONSE`); with a `text` (masked by the connector's `Redactor`, escaped, at most 2000 characters) it is
     * an ephemeral follow-up of the interaction, only the person who pressed sees it. It needs the interaction token the press
     * origin carries in its secret slot (`NO_FOLLOWUP` for an origin rebuilt from JSON or structured-cloned) and an interaction under 14 minutes old.
     */
    acknowledge(origin: PressOrigin, text?: string): Promise<DeliveryResult>;
}

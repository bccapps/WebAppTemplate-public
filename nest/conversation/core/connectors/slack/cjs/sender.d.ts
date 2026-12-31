/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest, PressOrigin, Redactor, SeenRequest } from '../../core/cjs/index.js';
import type { SlackApi } from './slackApi.js';
export declare class SlackSender {
    #private;
    constructor(api: SlackApi, redact: Redactor);
    send(request: ExecuteRequest): Promise<ExecuteOutcome>;
    edit(request: EditRequest): Promise<ExecuteOutcome>;
    remove(request: DeleteRequest): Promise<DeliveryResult>;
    /** The bot's « seen » reaction on its own messages (`reactions.add`: scope `reactions:write`, `MISSING_SCOPE` without it). */
    markSeen(request: SeenRequest): Promise<DeliveryResult>;
    /**
     * The acknowledgement of a pressed button. The acknowledgement Slack requires (within 3 s) is the HTTP 200 the host gives
     * the interactivity request, not an API call: with no notice there is nothing to send (`skipped/ACK_IS_HTTP_200`); with a
     * `text` (masked by the connector's `Redactor`, escaped, at most 200 characters) it is posted as an ephemeral message to the
     * person who pressed, in the conversation of the press (`chat.postEphemeral`).
     */
    acknowledge(origin: PressOrigin, text?: string): Promise<DeliveryResult>;
}

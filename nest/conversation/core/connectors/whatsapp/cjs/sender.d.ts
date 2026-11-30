/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ChannelTarget, DeliveryResult, ExecuteOutcome, ExecuteRequest, PressOrigin, Redactor } from '../../core/cjs/index.js';
import type { WhatsAppApi } from './api.js';
import type { WindowPort } from './window.js';
export declare const MAX_TEMPLATE_PARAMS = 20;
export declare const MAX_TEMPLATE_PARAM_UNITS = 1024;
/** A template to send: its name and language as approved in Meta Business Manager, and the values of its body variables, in order. */
export interface TemplateRequest {
    readonly target: ChannelTarget;
    readonly name: string;
    /** Meta's language code of the approved translation (`fr`, `en_US`, `pt_BR`). */
    readonly lang: string;
    readonly params: readonly string[];
}
export declare class WhatsAppSender {
    #private;
    constructor(api: WhatsAppApi, instance: string, redact: Redactor, window: WindowPort, clock: () => number);
    send(request: ExecuteRequest): Promise<ExecuteOutcome>;
    /** `POST /messages` with `type: template`: the way out once the window is closed. Never checked against the window. */
    sendTemplate(request: TemplateRequest): Promise<ExecuteOutcome>;
    /**
     * The acknowledgement of a pressed button. WhatsApp wants none (no 3 s rule, no callback to answer): with no notice there is
     * nothing to send (`skipped/ACK_NOT_NEEDED`); with a `text` (masked by the connector's `Redactor`, neutralised, one paragraph of
     * at most 200 characters) it is a text message to the person who pressed, who has just written (the window is open). An origin
     * of another number (`phoneNumberId` is not this instance) is `permanent/BAD_ORIGIN`: a press of another connector is not ours.
     */
    acknowledge(origin: PressOrigin, text?: string): Promise<DeliveryResult>;
}

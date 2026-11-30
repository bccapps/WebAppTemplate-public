/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AddressingNlu } from "./AddressingNlu";
import type { IntentHit } from "./IntentHit";
/**
 * The results of the host's classification of one line, passed with it (the core has no embedding model and
 * `step` is synchronous): the host's claims about the line, like `sender.assurance`, never raised by the core.
 */
export type InboundNlu = {
    /**
     * The addressing pair (§3.8), read only under `AddressingPolicy.nlu`.
     */
    addressing?: AddressingNlu;
    /**
     * The best centroid (`util classifyIntent`, §3.10). A `certain` generic yes / no answers an open confirmation
     * (lot A4); a `command` hit is an embedding match of a command, invoked with source `embedding` (the `engaged`
     * guard applies to it).
     */
    hit?: IntentHit;
};

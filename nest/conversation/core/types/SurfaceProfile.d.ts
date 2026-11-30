/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AttachmentSupport } from "./AttachmentSupport";
import type { ButtonSupport } from "./ButtonSupport";
import type { MarkupKind } from "./MarkupKind";
import type { ProofKind } from "./ProofKind";
import type { StreamingSupport } from "./StreamingSupport";
import type { VoiceMode } from "./VoiceMode";
/**
 * The capabilities of one surface.
 */
export type SurfaceProfile = {
    /**
     * Stable id (`web`, `telegram`…): lowercase letters, digits and `-`.
     */
    id: string;
    buttons: ButtonSupport;
    /**
     * A sent message can be edited.
     */
    edit: boolean;
    /**
     * A sent message can be deleted.
     */
    delete: boolean;
    streaming: StreamingSupport;
    markup: MarkupKind;
    /**
     * Longest message the surface accepts; absent = no limit (longer text is then chunked by the host's choice).
     */
    maxLen?: number;
    /**
     * Most messages a long text may be split into before it is cut; absent = no limit. Needs `max_len`.
     */
    maxChunks?: number;
    attachments: AttachmentSupport;
    voice: VoiceMode;
    /**
     * The surface has real threads (a reply that only quotes a message is not one).
     */
    threads: boolean;
    reactions: boolean;
    /**
     * Typing indicators.
     */
    typing: boolean;
    readReceipts: boolean;
    /**
     * Cards are shown natively; otherwise a card degrades to its summary and a link.
     */
    richCards: boolean;
    proof: ProofKind;
};

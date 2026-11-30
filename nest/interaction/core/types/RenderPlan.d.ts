/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { FallbackReply } from "./FallbackReply";
import type { MarkupKind } from "./MarkupKind";
import type { RenderAttachment } from "./RenderAttachment";
import type { RenderBlock } from "./RenderBlock";
import type { RenderButton } from "./RenderButton";
import type { RenderEdits } from "./RenderEdits";
/**
 * What one surface shows of a message, a notice or a question.
 */
export type RenderPlan = {
    /**
     * The markup the texts are written in (the profile's).
     */
    markup: MarkupKind;
    /**
     * The messages to send, in order, each within the surface's `maxLen`; empty when there is nothing to send yet
     * (a stream on a surface that cannot stream, or a message without text).
     */
    chunks: Array<string>;
    /**
     * The buttons, all of them or none: a set that does not fit the surface becomes a numbered list in the text.
     */
    buttons: Array<RenderButton>;
    fallbackReplies: Array<FallbackReply>;
    edits?: RenderEdits;
    /**
     * Files the surface can carry; the others are named in the text.
     */
    attachments: Array<RenderAttachment>;
    /**
     * The same content as structured blocks, in order (contract 1.3.0): present on a surface with `richCards`
     * (it draws cards itself), absent elsewhere (the chunks are all a connector sends).
     */
    blocks?: Array<RenderBlock>;
};

/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A file to send with the message (the bytes stay with the host, the reference names them).
 */
export type RenderAttachment = {
    /**
     * An opaque id of the host, never a URL (a Telegram file URL embeds the bot token): the host resolves it.
     * Cleaned, masked of known secrets and cut to 256 characters like every text of a plan; `mime` likewise (127).
     */
    ref: string;
    mime: string;
    /**
     * The file name, cleaned and masked like any text.
     */
    name: string;
    size: number;
};

/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { NoticeCategory } from "./NoticeCategory";
import type { NoticePriority } from "./NoticePriority";
import type { Scalar } from "./Scalar";
import type { Text } from "./Text";
/**
 * A notice to one or more participants (no answer expected).
 */
export type Notice = {
    /**
     * Dotted type of the app (`mcp.credential.suspended`).
     */
    noticeType: string;
    /**
     * Emitting module of the app (`mcp-access`).
     */
    source: string;
    category: NoticeCategory;
    /**
     * Absent = `normal`.
     */
    priority?: NoticePriority;
    title: Text;
    body?: Text;
    /**
     * RELATIVE path of the app; the host makes it absolute. Checked by lot C1 (a path, no query string, so no
     * `?token=`).
     */
    url?: string;
    /**
     * Same key = at most one delivery per channel.
     */
    dedupKey?: string;
    /**
     * Non-sensitive ids for the in-app view only, never a content or personal data: the host flattens the nested
     * meta of its own notices into scalars.
     */
    data?: {
        [key in string]?: Scalar;
    };
};

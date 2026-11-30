/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Files a surface can carry (the bytes stay with the host, a part only names them).
 */
export type AttachmentSupport = {
    "type": "none";
} | {
    "type": "files";
    maxBytes?: number;
};

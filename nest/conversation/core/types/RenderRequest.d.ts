/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Text } from "./Text";
/**
 * `Render`: a text in a language.
 */
export type RenderRequest = {
    requestId: number;
    text: Text;
    lang: string;
};

/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { KeyGrammar } from "./KeyGrammar";
/**
 * A keyed mention the app uses: its prefix (`^[a-z][a-z0-9_-]{0,15}$`, compared without case) and the grammar of
 * the key after the colon.
 */
export type MentionPrefix = {
    prefix: string;
    key: KeyGrammar;
};

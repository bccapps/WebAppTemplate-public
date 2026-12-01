/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { Mentions } from './useMentions.js';
/** The open list of `@` suggestions: a listbox whose active option the field announces (`aria-activedescendant`), and a polite count. */
export declare function MentionList({ mentions }: {
    mentions: Mentions;
}): ReactElement;

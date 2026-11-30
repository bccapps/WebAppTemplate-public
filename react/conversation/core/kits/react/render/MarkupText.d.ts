/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
/**
 * A text the plan wrote, read by `plan.markup` (contract §2.3): `md` through the allow-listed renderer, everything else as it
 * is (spaces and line breaks kept). A markup this kit does not know is plain text, so a tag is never interpreted (R1, R7).
 */
export declare function MarkupText({ markup, text, typed }: {
    markup: string;
    text: string;
    typed: boolean;
}): ReactElement;

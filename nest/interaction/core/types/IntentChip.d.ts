/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A chip to show, in order: the unused ones first in the registry's order, then the used ones (shown dimmed,
 * still usable).
 */
export type IntentChip = {
    id: string;
    used: boolean;
};

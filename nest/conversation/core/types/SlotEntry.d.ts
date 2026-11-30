/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A name a slot can take (a project, a place, a character…): `name` is the app's display name (content of the
 * app), `id` opaque, given back in the invocation's `slots`.
 */
export type SlotEntry = {
    id: string;
    name: string;
};

/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// What the front plugin turned on (`createConversationPlugin` options), read by the parts mounted outside it: the auto-discovered admin tab shows only
// when the app asked for it (its back serves `routes.admin`).

export const conversationPluginState = { adminChannels: false };

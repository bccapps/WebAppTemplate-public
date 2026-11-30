/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { ConversationChannelsAdminPanel } from '../../admin/components/ConversationChannelsAdminPanel';
import { conversationPluginState } from '../../pluginState';

/** « Channels » tab of the module in the admin page (auto-discovered): every person's channel switches and the administrator's switch-off (lot CX0). */
export default function AdminChannels() {
  return <ConversationChannelsAdminPanel />;
}

/** Shown only when the app turned it on (`plugin` option `adminChannels`, with `routes.admin` on its back): an app with its own panel keeps it alone. */
export const isAvailable = (): boolean => conversationPluginState.adminChannels;

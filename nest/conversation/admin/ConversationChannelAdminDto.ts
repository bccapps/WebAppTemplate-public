/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** One person's switch of one channel, as an administrator sees it: metadata only (never an address, an endpoint, a chat id nor a secret). */
export interface ConversationChannelAdminDto {
  userId: number;
  /** The directory's display name (`ConversationDirectory.displayNames`), or null. */
  displayName: string | null;
  channel: string;
  /** The person's own switch. */
  enabled: boolean;
  /** An administrator turned it off. */
  adminDisabled: boolean;
  createdAt: number;
  updatedAt: number;
}

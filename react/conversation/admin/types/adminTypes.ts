/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The administrators' view of the per-person channel switches (lot CX0, back `routes.admin`): metadata only, mirrors the back DTO; no logic here.

export interface ConversationChannelAdminDto {
  userId: number;
  /** The app directory's display name, or null. */
  displayName: string | null;
  channel: string;
  /** The person's own switch. */
  enabled: boolean;
  /** An administrator turned it off. */
  adminDisabled: boolean;
  createdAt: number;
  updatedAt: number;
}

/** The filters of `GET /admin/conversation/channels`. */
export interface ConversationChannelAdminFilter {
  userId?: number;
  channel?: string;
}

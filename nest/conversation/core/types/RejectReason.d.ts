/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Why an input was refused. A code, never a content.
 */
export type RejectReason = "duplicate" | "unknownSender" | "notAllowed" | "notAuthor" | "editWindow" | "notRecipient" | "ambiguous" | "channelNotAllowed" | "assurance" | "freshProof" | "untrusted" | "unknownCard" | "ticketClosed" | "ticketBusy" | "invalidAnswer" | "empty" | "tooLarge" | "unknownCommand";

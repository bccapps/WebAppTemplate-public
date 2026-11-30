/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The public identifier of a ticket. The kit's `vcc_ticket` is keyed by `(conversation_id, id)`: a ticket id is unique per CONVERSATION only, so an
// id alone can name two tickets of two conversations. The routes, the DTO, the live events and the front therefore carry an opaque HANDLE that holds
// both parts: `<base64url(conversationId)>.<base64url(ticketId)>`. The handle is parsed strictly (canonical base64url, valid UTF-8, bounded, no
// control character, never only dots) and every lookup uses BOTH parts.

import { CONVERSATION_ID_MAX } from '../host/ConversationRegistry';

/** The two parts of a ticket's key. */
export interface TicketRef {
  conversationId: string;
  ticketId: string;
}

const TICKET_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const DOTS_ONLY = /^\.+$/;
/** base64url alphabet, no padding; a conversation id of 256 characters is at most 1024 UTF-8 bytes, 1366 characters once encoded. */
const SEGMENT = /^[A-Za-z0-9_-]{1,1366}$/;
/** Longest handle: 1366 + 1 + 171 (a ticket id of 128 characters), rounded up. */
export const TICKET_HANDLE_MAX = 1600;

const encode = (value: string): string => Buffer.from(value, 'utf8').toString('base64url');

/** The handle of a ticket. */
export function encodeTicketHandle(ref: TicketRef): string {
  return `${encode(ref.conversationId)}.${encode(ref.ticketId)}`;
}

/** One segment back to its text: canonical encodings only (the same text has ONE handle) and valid UTF-8. */
function decode(segment: string): string | null {
  if (!SEGMENT.test(segment)) return null;
  const bytes = Buffer.from(segment, 'base64url');
  if (bytes.toString('base64url') !== segment) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function validConversationId(value: string): boolean {
  return value.length > 0 && value.length <= CONVERSATION_ID_MAX && !CONTROL.test(value) && !DOTS_ONLY.test(value);
}

/** The ticket a handle names, or null for anything that is not exactly a handle. Never throws. */
export function parseTicketHandle(value: unknown): TicketRef | null {
  if (typeof value !== 'string' || value.length > TICKET_HANDLE_MAX) return null;
  const parts = value.split('.');
  if (parts.length !== 2) return null;
  const conversationId = decode(parts[0]);
  const ticketId = decode(parts[1]);
  if (conversationId === null || ticketId === null) return null;
  return validConversationId(conversationId) && TICKET_ID.test(ticketId) && !DOTS_ONLY.test(ticketId) ? { conversationId, ticketId } : null;
}

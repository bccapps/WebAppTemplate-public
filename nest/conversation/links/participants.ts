/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { conversationParticipantId } from '../tickets/ticketPorts';

/**
 * The DEFAULT participant id the core names a user by (`PendingLink.participantId`, `DeliverRequest.recipient`): `u:<userId>`
 * (`conversationParticipantId`, the same one the tickets use), an opaque id that holds no personal data. The services read the module's
 * `participants` option (`CONVERSATION_OPTIONS.participants`, this rule unless the app gave its own): these two helpers are the default rule's
 * spelling, for apps and specs that build the default ids by hand.
 */
export const participantOfUser = conversationParticipantId;

/** The user id behind a participant id of `participantOfUser`, or null for any other shape. */
export function userOfParticipant(participantId: string): number | null {
  const match = /^u:([1-9][0-9]{0,14})$/.exec(participantId);
  return match === null ? null : Number(match[1]);
}

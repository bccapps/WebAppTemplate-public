/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { ConversationTicketError } from './ConversationTicketError';
import { parseTicketHandle, type TicketRef } from './ticketHandle';

// Validation of what the routes read from the client: a ticket handle, the answer body. Nothing is trusted, nothing is echoed back.

const ACTION_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const SURFACE = /^[a-z0-9-]{1,32}$/;

function invalid(field: string): never {
  throw new ConversationTicketError('INVALID_INPUT', { field });
}

/** The ticket a path's handle names (`ticketHandle.ts`): anything that is not exactly a handle is `NOT_FOUND`, so a malformed one tells nothing. */
export function parseTicketRef(value: unknown): TicketRef {
  const ref = parseTicketHandle(value);
  if (ref === null) throw new ConversationTicketError('NOT_FOUND');
  return ref;
}

/** `?open=1` (or no query): the only filter of the list. Anything else is refused. */
export function parseOpenQuery(value: unknown): void {
  if (value !== undefined && value !== '1') invalid('open');
}

export interface AnswerBody {
  actionId: string;
  stepUpProof: string | null;
  surface: string | null;
}

function record(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) invalid('body');
  return body as Record<string, unknown>;
}

/** `POST /me/tickets/:id/answer`: `{ actionId, stepUpProof?, surface? }`. Unknown fields are ignored; a malformed known one is refused. */
export function parseAnswerBody(body: unknown): AnswerBody {
  const input = record(body);
  if (typeof input.actionId !== 'string' || !ACTION_ID.test(input.actionId)) invalid('actionId');
  const proof = input.stepUpProof;
  if (proof !== undefined && proof !== null && (typeof proof !== 'string' || proof.length === 0 || proof.length > 128)) invalid('stepUpProof');
  const surface = input.surface;
  if (surface !== undefined && surface !== null && (typeof surface !== 'string' || !SURFACE.test(surface))) invalid('surface');
  return { actionId: input.actionId, stepUpProof: typeof proof === 'string' ? proof : null, surface: typeof surface === 'string' ? surface : null };
}

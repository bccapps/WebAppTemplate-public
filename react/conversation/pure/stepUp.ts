/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Answering a question that needs a recent proof of identity: the server tells which methods the account has only in its
// `STEP_UP_REQUIRED { methods, purpose }` rejection, so the first attempt goes without a proof and the registered handler is asked once, with the
// server's methods, before the answer is sent again. Same flow whatever the surface (web card, modal, Quest dialogue).
import type { ConversationApiError, ConversationTicketHandle } from '../types/conversationTypes';

/** A pluggable step-up UI (the app's, or `user`'s): returns a proof id bound to `purpose`, or null when the person gave up. */
export type ConversationStepUpHandler = (request: { handle: ConversationTicketHandle; purpose: string; methods: string[] }) => Promise<string | null>;

export interface StepUpRequest {
  methods: string[];
  purpose: string | null;
}

/** The methods and purpose carried by a `STEP_UP_REQUIRED` rejection, null for any other failure. */
export function stepUpRequestOf(error: unknown): StepUpRequest | null {
  const failure = error as Partial<ConversationApiError> | null;
  if (!failure || failure.code !== 'STEP_UP_REQUIRED') return null;
  const details = failure.details ?? {};
  const methods = Array.isArray(details.methods) ? details.methods.filter((method): method is string => typeof method === 'string') : [];
  return { methods, purpose: typeof details.purpose === 'string' && details.purpose ? details.purpose : null };
}

export interface AnswerFlowInput {
  /** The question's handle. */
  handle: ConversationTicketHandle;
  /** The purpose of the ticket, when the rejection does not carry one. */
  fallbackPurpose: string | null;
  /** A proof the caller already holds (no handler is asked then). */
  proof?: string;
  handler: ConversationStepUpHandler | null;
  send: (proof?: string) => Promise<unknown>;
}

/**
 * Sends the answer; on `STEP_UP_REQUIRED` asks the handler (with the server's methods) and sends it again with the proof.
 * `cancelled`: the person gave up the step-up (nothing sent, no error). Any other failure, a missing handler and a rejected proof rethrow the API error.
 */
export async function answerWithStepUp(input: AnswerFlowInput): Promise<'answered' | 'cancelled'> {
  try {
    await input.send(input.proof);
    return 'answered';
  } catch (caught) {
    const request = input.proof ? null : stepUpRequestOf(caught);
    const purpose = request?.purpose ?? input.fallbackPurpose;
    if (!request || !input.handler || !purpose) throw caught;
    const proof = await input.handler({ handle: input.handle, purpose, methods: request.methods });
    if (!proof) return 'cancelled';
    await input.send(proof);
    return 'answered';
  }
}

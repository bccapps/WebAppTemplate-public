/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { HandlerContext, ProofRequest } from '../core/kits/nest';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, CONVERSATION_STEP_UP, stepUpPurposeOf, type ConversationLog, type ConversationStepUp } from '../ports';
import type { TicketRef } from './ticketHandle';

/** The step-up port waits at most this long, and never past the core's claim on the ticket (`ProofRequest.until`, minus the margin below): later is an invalid proof. */
const CONSUME_TIMEOUT_MS = 10_000;
/** What is kept of the claim for the core to hear the answer and write: a proof spent with less than this left is not asked for at all. */
const CLAIM_MARGIN_MS = 1000;
/** Proofs waiting at once (each lives for the length of ONE request, so this only bounds concurrent answers). */
const MAX_PENDING = 1000;

/** A proof carried by an answer in flight: kept in memory for the length of the request that carries it. */
export interface PendingProof {
  proofId: string;
  userId: number;
  participantId: string;
  /** The ticket the proof was sent for: its key is `(conversationId, ticketId)`, the id alone is only unique per conversation. */
  conversationId: string;
  ticketId: string;
  /** The answering request: the step-up port binds a proof to the session that sends it. */
  request: unknown;
}

/**
 * Where a step-up proof waits between the route that received it and the kit's `consumeProof` handler that spends it. The core asks the host to
 * consume the proof ONLY once its claim on the ticket is confirmed (never for the loser of a race), naming the answer by its `updateRef`: the
 * route stashes the proof under that `updateRef` for the length of its own `submit` (the cycle runs inside it, in this process) and always clears
 * it. `consume` is the module's default `consumeProof` (an app whose handlers define their own calls it too): single use, fail closed, and only
 * for the participant the proof was given for. Nothing is stored, logged or traced of the proof.
 */
@Injectable()
export class ConversationAnswerProofs {
  private readonly pending = new Map<string, PendingProof>();

  constructor(
    @Inject(CONVERSATION_STEP_UP) private readonly stepUp: ConversationStepUp | null,
    @Inject(CONVERSATION_OPTIONS) private readonly options: ConversationRuntimeOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  /** False when the table is full (the route refuses the answer: nothing was stashed). */
  stash(updateRef: string, proof: PendingProof): boolean {
    if (this.pending.size >= MAX_PENDING) return false;
    this.pending.set(updateRef, proof);
    return true;
  }

  clear(updateRef: string): void {
    this.pending.delete(updateRef);
  }

  /**
   * `HostHandlers.consumeProof`: true ONCE for a valid proof of the answering participant, sent for exactly this ticket (conversation AND id);
   * false otherwise. Never throws. An app that defines its own `consumeProof` forwards the handler's `(request, context)`.
   */
  async consume(request: ProofRequest, context: HandlerContext): Promise<boolean> {
    const ref = { conversationId: context.conversationId, ticketId: request.ticketId };
    const proof = this.pending.get(request.updateRef);
    this.pending.delete(request.updateRef);
    const refusal = this.refusalOf(proof, request, ref.conversationId);
    if (refusal !== null || proof === undefined) return this.refused(ref, refusal ?? 'NO_PROOF');
    const budget = Math.min(CONSUME_TIMEOUT_MS, request.until - Date.now() - CLAIM_MARGIN_MS);
    if (budget <= 0) return this.refused(ref, 'CLAIM_EXPIRED');
    const methods = this.options.tickets?.freshProofMethods ?? [];
    const valid = await this.consumeBounded(proof, ref, methods, budget);
    if (!valid) return this.refused(ref, 'INVALID_PROOF');
    this.log.trace('conversation.ticket.stepup', 'ok', { ...ref, state: 'consumed' });
    return true;
  }

  private refusalOf(proof: PendingProof | undefined, request: ProofRequest, conversationId: string): string | null {
    if (proof === undefined) return 'NO_PROOF';
    if (this.stepUp === null) return 'NO_STEP_UP_PORT';
    if (proof.conversationId !== conversationId || proof.ticketId !== request.ticketId) return 'WRONG_TICKET';
    return proof.participantId === request.participantId ? null : 'WRONG_PARTICIPANT';
  }

  private async consumeBounded(proof: PendingProof, ref: TicketRef, methods: readonly string[], budgetMs: number): Promise<boolean> {
    const stepUp = this.stepUp;
    if (stepUp === null) return false;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), budgetMs);
      timer.unref?.();
    });
    try {
      const consumed = stepUp.consume(proof.proofId, stepUpPurposeOf(ref.conversationId, ref.ticketId), proof.userId, { methods, request: proof.request }).catch(() => false);
      return (await Promise.race([consumed, timeout])) === true;
    } finally {
      clearTimeout(timer);
    }
  }

  private refused(ref: TicketRef, code: string): false {
    this.log.trace('conversation.ticket.stepup', 'info', { ...ref, state: 'refused', code });
    return false;
  }
}

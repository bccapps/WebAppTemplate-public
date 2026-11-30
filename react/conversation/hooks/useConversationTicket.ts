/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Server data is read over REST and kept fresh by the `conversation.tickets` stream (`useLiveResource`: invalidations only, polling only while the
// stream is unavailable).
import { useCallback, useState } from 'react';
import { useLiveResource } from '../../common/core/events/useLiveResource';
import { answerWithStepUp } from '../pure/stepUp';
import { conversationApi } from '../services/conversationApi';
import type { ConversationApiError, ConversationErrorCode, ConversationTicketDto, ConversationTicketHandle } from '../types/conversationTypes';
import { conversationStepUpHandler } from './stepUpRegistry';

export const TICKETS_TOPIC = 'conversation.tickets';
const FALLBACK_POLL_MS = 30_000;

const codeOf = (error: unknown): ConversationErrorCode => (error as ConversationApiError | null)?.code ?? 'UNKNOWN';

export interface ConversationTicketState {
  ticket: ConversationTicketDto | null;
  answer: (actionId: string, stepUpProof?: string) => Promise<boolean>;
  answering: boolean;
  error: ConversationErrorCode | null;
  reload: () => void;
}

/** One question by its handle: its live state and the answer (with the step-up flow). `surface`: `web` (default) or `quest`. */
export function useConversationTicket(handle: ConversationTicketHandle | null, surface?: string): ConversationTicketState {
  const live = useLiveResource(() => (handle ? conversationApi.ticket(handle) : Promise.resolve(null)), { topics: handle ? [TICKETS_TOPIC] : [], match: (event) => event.id === handle, fallbackPollMs: FALLBACK_POLL_MS });
  const [answering, setAnswering] = useState(false);
  const [error, setError] = useState<ConversationErrorCode | null>(null);
  const { refetch } = live;
  const answer = useCallback(
    async (actionId: string, stepUpProof?: string): Promise<boolean> => {
      const ticket = live.data;
      if (!handle || !ticket) return false;
      setAnswering(true);
      setError(null);
      try {
        const outcome = await answerWithStepUp({ handle, fallbackPurpose: ticket.stepUpPurpose, proof: stepUpProof, handler: conversationStepUpHandler(), send: (proof) => conversationApi.answer(handle, actionId, proof, surface) });
        if (outcome === 'cancelled') return false;
        await refetch();
        return true;
      } catch (caught) {
        setError(codeOf(caught));
        await refetch();
        return false;
      } finally {
        setAnswering(false);
      }
    },
    [handle, live.data, refetch, surface],
  );
  return { ticket: live.data ?? null, answer, answering, error, reload: () => void refetch() };
}

export interface ConversationOpenTickets {
  tickets: ConversationTicketDto[];
  loading: boolean;
  refetch: () => void;
}

/** The person's open questions, live. */
export function useConversationOpenTickets(): ConversationOpenTickets {
  const live = useLiveResource(() => conversationApi.tickets(), { topics: [TICKETS_TOPIC], fallbackPollMs: FALLBACK_POLL_MS });
  const { refetch } = live;
  return { tickets: live.data ?? [], loading: live.loading, refetch: () => void refetch() };
}

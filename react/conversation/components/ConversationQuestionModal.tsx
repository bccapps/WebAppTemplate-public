/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useHasConversationStepUp } from '../hooks/stepUpRegistry';
import { useConversationTicket } from '../hooks/useConversationTicket';
import type { ConversationTicketHandle } from '../types/conversationTypes';
import { ConversationQuestionView } from './ConversationQuestionView';

export interface ConversationQuestionModalProps {
  /** The question's handle (`ConversationTicketDto.id`): the ticket id of the app alone names nothing (ids are unique per conversation). */
  handle: ConversationTicketHandle;
  onClose: () => void;
  /** The surface the answer claims: `web` (default) or `quest`. */
  surface?: string;
}

/** Ticks once a second while mounted. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * A question of the conversation module in a modal, with the step-up flow (`STEP_UP_REQUIRED` → the app's registered step-up UI → the answer sent
 * again with the proof). Its props are `{ handle, onClose, surface? }`: the HANDLE of the question (a ticket id is only unique per conversation, so the
 * server names a ticket by an opaque handle holding both), NOT the `{ ticketId, onClose }` of `InteractionQuestionModal` (`interaction`): a module that
 * opens a question modal optionally (`mcp-access`) resolves each with its own prop. Nothing of the WASM core is loaded: the server worded the question.
 */
export function ConversationQuestionModal({ handle, onClose, surface }: ConversationQuestionModalProps) {
  const { ticket, answer, answering, error } = useConversationTicket(handle, surface);
  const hasStepUp = useHasConversationStepUp();
  const now = useNow();
  if (!ticket) return null;
  return createPortal(
    <ConversationQuestionView ticket={ticket} now={now} hasStepUp={hasStepUp} answering={answering} error={error} onAnswer={(actionId) => void answer(actionId)} onClose={() => (answering ? undefined : onClose())} />,
    document.body,
  );
}

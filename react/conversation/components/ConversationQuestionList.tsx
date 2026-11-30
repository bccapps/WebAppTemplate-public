/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useEffect, useState } from 'react';
import { useConversationOpenTickets } from '../hooks/useConversationTicket';
import { formatCountdown, secondsLeft } from '../pure/text';
import type { ConversationTicketDto, ConversationTicketHandle } from '../types/conversationTypes';
import { CqLabel, CqText } from './ConversationText';
import { ConversationQuestionModal } from './ConversationQuestionModal';
import '../styles/tokens.css';
import '../styles/conversation.css';

export interface ConversationQuestionListViewProps {
  tickets: ConversationTicketDto[];
  now: number;
  onOpen: (handle: ConversationTicketHandle) => void;
}

/** The person's open questions: title, category, time left, and a button that opens the question. Pure. */
export function ConversationQuestionListView({ tickets, now, onOpen }: ConversationQuestionListViewProps) {
  if (tickets.length === 0) {
    return (
      <p className="cq-muted" role="status">
        <CqLabel id="conversation.ticket.list.empty" />
      </p>
    );
  }
  return (
    <ul className="cq-list">
      {tickets.map((ticket) => (
        <li key={ticket.id} className="cq-list-item" data-category={ticket.category}>
          <span className="cq-list-title">
            <CqText text={ticket.summary.title} />
          </span>
          <span className="cq-countdown">{formatCountdown(secondsLeft(ticket.expiresAt, now))}</span>
          <button type="button" className="cq-action cq-action--neutral" onClick={() => onOpen(ticket.id)}>
            <CqLabel id="conversation.ticket.list.open" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The open questions of the signed-in person, live, each opening `ConversationQuestionModal`. */
export function ConversationQuestionList({ surface }: { surface?: string }) {
  const { tickets, refetch } = useConversationOpenTickets();
  const [openHandle, setOpenHandle] = useState<ConversationTicketHandle | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <ConversationQuestionListView tickets={tickets} now={now} onOpen={setOpenHandle} />
      {openHandle ? (
        <ConversationQuestionModal
          handle={openHandle}
          surface={surface}
          onClose={() => {
            setOpenHandle(null);
            refetch();
          }}
        />
      ) : null}
    </>
  );
}

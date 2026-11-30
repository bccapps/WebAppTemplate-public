/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { errorLabelKey, viewOf, type TicketView } from '../pure/ticketView';
import { formatCountdown } from '../pure/text';
import type { ConversationTicketDto } from '../types/conversationTypes';
import { CqLabel, CqText, cqLabel } from './ConversationText';
import '../styles/tokens.css';
import '../styles/conversation.css';

export interface ConversationQuestionViewProps {
  ticket: ConversationTicketDto;
  /** The clock (ms): the view is a pure function of the ticket and of it. */
  now: number;
  /** A step-up UI is registered (a `freshProof` question cannot be answered without one). */
  hasStepUp: boolean;
  answering: boolean;
  /** The code of the last failure, or null. */
  error: string | null;
  onAnswer: (actionId: string) => void;
  onClose: () => void;
}

function Summary({ ticket }: { ticket: ConversationTicketDto }) {
  return (
    <>
      {ticket.summary.body ? (
        <p className="cq-modal-body">
          <CqText text={ticket.summary.body} />
        </p>
      ) : null}
      {ticket.summary.fields.length > 0 ? (
        <dl className="cq-modal-fields">
          {ticket.summary.fields.map((field, index) => (
            <div key={index}>
              <dt>
                <CqText text={field.label} />
              </dt>
              <dd>{field.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
}

function Actions({ ticket, view, answering, onAnswer }: { ticket: ConversationTicketDto; view: TicketView; answering: boolean; onAnswer: (actionId: string) => void }) {
  const elsewhere = ticket.answerableFrom.join(', ');
  return (
    <>
      <div className="cq-modal-actions">
        {ticket.actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className={`cq-action cq-action--${action.style}`}
            disabled={answering || !action.allowedHere || view.stepUpMissing}
            title={action.allowedHere ? undefined : cqLabel('conversation.ticket.modal.answerElsewhere', { channels: elsewhere })}
            onClick={() => onAnswer(action.id)}
          >
            <CqText text={action.label} />
          </button>
        ))}
      </div>
      {view.hasForeignAction ? (
        <p className="cq-modal-hint">
          <CqLabel id="conversation.ticket.modal.answerElsewhere" params={{ channels: elsewhere }} />
        </p>
      ) : null}
      {answering ? (
        <p className="cq-modal-hint" role="status">
          <CqLabel id="conversation.ticket.modal.sending" />
        </p>
      ) : null}
    </>
  );
}

/** What an open question adds to its summary: the countdown, the step-up notes, the actions. */
function OpenPart({ ticket, view, answering, onAnswer }: { ticket: ConversationTicketDto; view: TicketView; answering: boolean; onAnswer: (actionId: string) => void }) {
  return (
    <>
      <p className={view.urgent ? 'cq-countdown cq-countdown--urgent' : 'cq-countdown'}>
        <CqLabel id="conversation.ticket.modal.expiresIn" params={{ time: formatCountdown(view.secondsLeft) }} />
      </p>
      {ticket.freshProofRequired ? (
        <p className="cq-modal-hint">
          <CqLabel id="conversation.ticket.modal.freshProof" />
        </p>
      ) : null}
      {view.stepUpMissing ? (
        <p className="cq-modal-error" role="alert">
          <CqLabel id="conversation.ticket.modal.stepUpUnavailable" />
        </p>
      ) : null}
      <Actions ticket={ticket} view={view} answering={answering} onAnswer={onAnswer} />
    </>
  );
}

/**
 * A question: summary, fields, actions (an action this channel may not answer is shown disabled with the channels that can), countdown to the
 * expiry. While an answer is sent: loading, close blocked, background blurred (`aria-busy`). Once closed elsewhere (another tab, Telegram, expiry),
 * the outcome is shown instead of the actions. Pure: no hook, no portal (`ConversationQuestionModal` wraps it).
 */
export function ConversationQuestionView({ ticket, now, hasStepUp, answering, error, onAnswer, onClose }: ConversationQuestionViewProps) {
  const view = viewOf(ticket, now, hasStepUp);
  return (
    <div className="cq-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cq-modal-title" aria-busy={answering}>
      <div className="cq-modal">
        <div className="cq-modal-header">
          <h3 id="cq-modal-title">
            <CqText text={ticket.summary.title} />
          </h3>
          <button type="button" className="cq-modal-close" onClick={onClose} disabled={answering} aria-label={cqLabel('conversation.ticket.modal.close')}>
            ×
          </button>
        </div>
        <Summary ticket={ticket} />
        {view.open ? (
          <OpenPart ticket={ticket} view={view} answering={answering} onAnswer={onAnswer} />
        ) : (
          <p className="cq-modal-outcome" role="status">
            <CqLabel id={view.outcomeKey} params={{ via: ticket.answeredVia ?? '' }} />
          </p>
        )}
        {error ? (
          <p className="cq-modal-error" role="alert">
            <CqLabel id={errorLabelKey(error)} />
          </p>
        ) : null}
      </div>
    </div>
  );
}

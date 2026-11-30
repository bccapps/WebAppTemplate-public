/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The decisions of `<ConversationHost />` (lot CX0), without React: a new notice is read and shown (unless it is a question's box entry: the question opens
// its modal instead), a new question opens its modal when the tab is visible and no modal is open, a resync re-reads the box and offers a question missed
// meanwhile. Every dependency is injected, so the rules are tested without a DOM.

import type { ConversationNoticeDto, InappDisplay } from '../../notify/types/notifyTypes';
import { QUESTION_NOTICE_TYPE } from '../../notify/types/notifyTypes';

/** An event of the module's live topics (`conversation.notices`, `conversation.tickets`). */
export interface HostEvent {
  type: string;
  id?: string | number;
}

export interface ConversationHostDeps {
  /** The person's open questions (handles), soonest expiry first. */
  openTickets(): Promise<Array<{ id: string; status: string }>>;
  notice(id: string): Promise<ConversationNoticeDto>;
  display(): Promise<InappDisplay>;
  isVisible(): boolean;
  /** The handle of the question on screen, null when none. */
  current(): string | null;
  openTicket(handle: string): void;
  showNotice(notice: ConversationNoticeDto, wanted: InappDisplay): Promise<void>;
}

export interface ConversationHostRules {
  /** First read when the host mounts; `explicit` (`?conversation=inbox`, a link of an external channel) opens the first open question. */
  start(explicit: boolean): Promise<void>;
  /** The stream asked to reload, or came back from a failure: re-reads the display and the questions, offers one missed meanwhile. */
  resync(): Promise<void>;
  onEvent(event: HostEvent): void;
  /** The person closed the modal of `handle`: a later resync does not offer it again. */
  dismissed(handle: string): void;
}

/** The first open question of `tickets` not in `exclude` (the list comes soonest expiry first). */
export function firstOpenHandle(tickets: ReadonlyArray<{ id: string; status: string }>, exclude: ReadonlySet<string> = new Set()): string | null {
  return tickets.find((ticket) => ticket.status === 'open' && !exclude.has(ticket.id))?.id ?? null;
}

export function createConversationHostRules(deps: ConversationHostDeps): ConversationHostRules {
  let display: InappDisplay = 'toast';
  /** Questions this tab already knows (shown, closed by the person, or there at mount): a resync offers only the others. */
  const seen = new Set<string>();
  const loadDisplay = (): Promise<void> => deps.display().then((value) => void (display = value), () => undefined);
  const readTickets = (): Promise<Array<{ id: string; status: string }>> => deps.openTickets().catch(() => []);
  const open = (handle: string): void => {
    seen.add(handle);
    deps.openTicket(handle);
  };
  const showNotice = (id: string): void => {
    void deps.notice(id).then((notice) => (notice.noticeType === QUESTION_NOTICE_TYPE ? undefined : deps.showNotice(notice, display)), () => undefined);
  };

  return {
    async start(explicit) {
      void loadDisplay();
      const tickets = await readTickets();
      if (!explicit) {
        for (const ticket of tickets) seen.add(ticket.id);
        return;
      }
      const first = firstOpenHandle(tickets);
      if (first !== null && deps.current() === null) open(first);
    },
    async resync() {
      void loadDisplay();
      const tickets = await readTickets();
      if (deps.current() !== null || !deps.isVisible()) return;
      const missed = firstOpenHandle(tickets, seen);
      if (missed !== null) open(missed);
    },
    onEvent(event) {
      const id = typeof event.id === 'string' ? event.id : null;
      if (id === null) return;
      if (event.type === 'notice.created') showNotice(id);
      else if (event.type === 'ticket.opened' && deps.current() === null && deps.isVisible()) open(id);
      // `ticket.closed`: the modal on screen follows its question (`useConversationTicket`) and shows the outcome.
    },
    dismissed(handle) {
      seen.add(handle);
    },
  };
}

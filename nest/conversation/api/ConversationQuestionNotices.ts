/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { EventStreamService } from '../../common/event-stream/EventStreamService';
import { LocaleService } from '../../common/services/LocaleService';
import type { Notice, Question } from '../core/types';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConversationNoticeInbox } from '../notify/ConversationNoticeInbox';
import { ConversationNotifier } from '../notify/ConversationNotifier';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationLog } from '../ports';
import { CONVERSATION_TICKETS_TOPIC } from '../tickets/ticketDto';
import type { AnswerBinding } from './ConversationAnswerBindings';
import type { QuestionNoticeReason } from './apiTypes';
import { QUESTION_NOTICE_TYPE, questionNoticeKey } from './questionKeys';

/** The keys of the default box entry of a question (module locales, `conversation.{en,fr}.json`); the app's translations of them win. */
export const QUESTION_NOTICE_KEYS = { title: 'conversation_questionPendingTitle', body: 'conversation_questionPendingBody' } as const;
const LANGS = ['en', 'fr'] as const;

/** The default box entry of a question: a fixed « a question awaits your answer », its link, the handle; never its summary (it stays in the app). */
export function defaultQuestionNotice(question: Question, handle: string, reason: QuestionNoticeReason, now: number): Notice {
  return {
    noticeType: QUESTION_NOTICE_TYPE,
    source: question.source,
    category: question.category,
    title: { key: QUESTION_NOTICE_KEYS.title },
    body: { key: QUESTION_NOTICE_KEYS.body },
    ...(question.summary.url === undefined ? {} : { url: question.summary.url }),
    dedupKey: questionNoticeKey(handle, reason, now),
    data: { ticket: handle, kind: question.kind },
  };
}

/**
 * Tells the recipients of the questions `ConversationApi` asks (the default handlers' `notifyTicket`): opened (and reopened, reminded) → the live
 * `ticket.opened` event (`conversation.tickets`, the handle only) and the question's box entry through the notifier (its external channels follow the
 * person's preferences and the core's rules: `approval` and `security` are never muted); closed → `ticket.closed` and the box entries of the question read.
 * Work runs in the background (the core's cycle never waits for a delivery): `idle()` waits for it. Failures are traced, never thrown.
 */
@Injectable()
export class ConversationQuestionNotices {
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly notifier: ConversationNotifier,
    private readonly inbox: ConversationNoticeInbox,
    @Inject(CONVERSATION_OPTIONS) private readonly options: ConversationRuntimeOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Optional() private readonly events?: EventStreamService,
    @Optional() private readonly locales?: LocaleService,
  ) {}

  /** Queues the work for one `notifyTicket`; never throws. */
  tell(binding: AnswerBinding, question: Question, handle: string, recipients: readonly string[], reason: QuestionNoticeReason | 'closed', status?: string): void {
    const userIds = recipients.flatMap((participant) => {
      const userId = this.options.participants.userOf(participant);
      return userId === null ? [] : [userId];
    });
    const work = (reason === 'closed' ? this.closed(handle, userIds, status ?? 'closed') : this.opened(binding, question, handle, userIds, reason)).catch(() => {
      this.log.trace('conversation.api.notice', 'violation', { reason, code: 'NOTICE_FAILED' });
    });
    this.pending.add(work);
    void work.finally(() => this.pending.delete(work));
  }

  /** Resolves once every queued notice is done (specs, a graceful stop). */
  async idle(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  private async opened(binding: AnswerBinding, question: Question, handle: string, userIds: number[], reason: QuestionNoticeReason): Promise<void> {
    for (const userId of userIds) this.publish(userId, { type: 'ticket.opened', id: handle });
    const notice = binding.notice === null ? defaultQuestionNotice(question, handle, reason, Date.now()) : binding.notice(question, reason);
    if (notice === null || userIds.length === 0) {
      this.log.trace('conversation.api.notice', 'ok', { reason, recipients: userIds.length, notice: false });
      return;
    }
    const translations = binding.notice === null ? await this.moduleTexts() : undefined;
    const results = await this.notifier.notify(notice, userIds, translations === undefined ? {} : { translations });
    this.log.trace('conversation.api.notice', 'ok', { reason, recipients: userIds.length, stored: results.filter((result) => result.inbox === 'stored').length, notice: true });
  }

  private async closed(handle: string, userIds: number[], status: string): Promise<void> {
    let read = 0;
    for (const userId of userIds) {
      this.publish(userId, { type: 'ticket.closed', id: handle, data: { status } });
      read += await this.inbox.markReadByData(userId, QUESTION_NOTICE_TYPE, 'ticket', handle);
    }
    this.log.trace('conversation.api.notice', 'ok', { reason: 'closed', recipients: userIds.length, read });
  }

  /** The module's words of the default entry, per language (`LocaleService` of `common`); none without it (the app's translations, else the key). */
  private async moduleTexts(): Promise<Record<string, Record<string, string>> | undefined> {
    const locales = this.locales;
    if (locales === undefined) return undefined;
    const texts: Record<string, Record<string, string>> = {};
    for (const lang of LANGS) {
      const entries = await Promise.all(Object.values(QUESTION_NOTICE_KEYS).map(async (key) => [key, await locales.translate(key, lang).catch(() => key)] as const));
      texts[lang] = Object.fromEntries(entries.filter(([key, text]) => text !== key));
    }
    return texts;
  }

  private publish(userId: number, event: { type: string; id: string; data?: Record<string, string> }): void {
    try {
      this.events?.publish(CONVERSATION_TICKETS_TOPIC, event, { userId });
    } catch {
      // A courtesy: the next read tells the truth.
    }
  }
}

/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Logger, Optional, type Type } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { ConversationHost, VccTicketEntity, type Ticket } from '../core/kits/nest';
import type { Notice, Question } from '../core/types';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConversationAccountErasure } from '../host/ConversationAccountErasure';
import { ConversationRegistry } from '../host/ConversationRegistry';
import { ConversationLinkErasure } from '../links/ConversationLinkErasure';
import { ConversationNotifier, type NotifyRecipientResult } from '../notify/ConversationNotifier';
import { ConversationNotifyErasure } from '../notify/ConversationNotifyErasure';
import {
  CONVERSATION_DIRECTORY,
  CONVERSATION_HANDLERS_CLASS,
  CONVERSATION_LOG,
  CONVERSATION_OPTIONS,
  CONVERSATION_STEP_UP,
  type ConversationDirectory,
  type ConversationLog,
  type ConversationStepUp,
} from '../ports';
import { encodeTicketHandle, parseTicketHandle } from '../tickets/ticketHandle';
import { ConversationApiError, type ConversationAnswerHandler, type ConversationAnswerOptions, type ConversationAskedTicket, type ConversationNotifyReport } from './apiTypes';
import { ConversationAnswerBindings } from './ConversationAnswerBindings';
import { ConversationApiHandlers, parseStoredTicket } from './ConversationApiHandlers';
import { ConversationQuestionNotices } from './ConversationQuestionNotices';
import { checkedQuestion, recipientsOf } from './questionChecks';
import { QUESTION_TICKET_ID, questionConfig, questionConversationId, sourceOfQuestionConversation } from './questionKeys';

/** Most administrators one `notifyAdmins` reaches. */
export const NOTIFY_ADMINS_MAX = 1000;
const CANCEL_REASON = /^[A-Za-z0-9_.:-]{1,64}$/;
const validUser = (userId: unknown): userId is number => typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0;

/**
 * The kit's handlers class serves the questions of `ConversationApi`: the module's own `ConversationApiHandlers` (or a subclass), or an app class that
 * injects it (a constructor parameter: how a class delegates its `q:` conversations to it). A class that reaches it another way is not seen (inject it).
 */
export function delegatesToApiHandlers(handlersClass: Type<unknown>): boolean {
  if (handlersClass === ConversationApiHandlers || handlersClass.prototype instanceof ConversationApiHandlers) return true;
  const reflect = Reflect as unknown as { getMetadata?: (key: string, target: object) => unknown };
  const params = reflect.getMetadata?.('design:paramtypes', handlersClass);
  return Array.isArray(params) && params.includes(ConversationApiHandlers);
}

/** An approval, a security or a `freshProof` question becomes effective only through its kind's gate. */
function needsGate(question: Question): boolean {
  return question.category === 'approval' || question.category === 'security' || question.freshProof === true;
}

function outcomeOf(result: NotifyRecipientResult): ConversationNotifyReport['outcome'] {
  if (result.inbox === 'failed') return 'failed';
  if (result.inbox === 'skipped') return 'inactive';
  return result.external.some((entry) => entry.status === 'sent') ? 'delivered' : 'inapp_only';
}

/** A recipient's notifier result with its summary (a failure is `failed`, never `inactive`). */
export function reportOf(result: NotifyRecipientResult): ConversationNotifyReport {
  return { ...result, outcome: outcomeOf(result) };
}

/**
 * The server API of the module for an app's code (lot CX0): notices (`notify`, `notifyMany`, `notifyAdmins`, on `ConversationNotifier`), questions (`ask`,
 * `cancel`, `getTicket`, `onAnswer`, on the kit's tickets: one conversation per question, registered for its accounts so their erasure finds it) and the
 * erasure of an account (`forgetUser`). The intent of the former `interaction` module (deleted)'s `UserInteractionService`, with the core's own types. Questions need
 * the kit's ticket table (an app `ticketStore` refuses them, `ASK_REFUSED`) and the module's default gate handlers (the app gives no `handlers` class, or
 * delegates its `q:` conversations to `ConversationApiHandlers`).
 */
@Injectable()
export class ConversationApi {
  private readonly logger = new Logger('ConversationApi');
  private delegationChecked = false;

  constructor(
    private readonly notifier: ConversationNotifier,
    private readonly registry: ConversationRegistry,
    private readonly bindings: ConversationAnswerBindings,
    private readonly notices: ConversationQuestionNotices,
    private readonly accountErasure: ConversationAccountErasure,
    private readonly notifyErasure: ConversationNotifyErasure,
    private readonly linkErasure: ConversationLinkErasure,
    private readonly moduleRef: ModuleRef,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_STEP_UP) private readonly stepUp: ConversationStepUp | null,
    @Inject(CONVERSATION_OPTIONS) private readonly options: ConversationRuntimeOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    @Optional() @InjectRepository(VccTicketEntity) private readonly tickets?: Repository<VccTicketEntity>,
    @Optional() @Inject(CONVERSATION_HANDLERS_CLASS) private readonly handlersClass?: Type<unknown> | null,
  ) {}

  /** Notifies one person (box always, external channels per their preferences and the core's rules). A malformed notice throws `ConversationNotifyError`. */
  async notify(userId: number, notice: Notice, options: { excludeKinds?: readonly string[] } = {}): Promise<ConversationNotifyReport> {
    if (!validUser(userId)) throw new ConversationApiError('INVALID_INPUT', 'userId');
    const [result] = await this.notifier.notify(notice, [userId], options);
    return reportOf(result);
  }

  /** Notifies several people (distinct, at most 1000), one report each. */
  async notifyMany(userIds: readonly number[], notice: Notice, options: { excludeKinds?: readonly string[] } = {}): Promise<ConversationNotifyReport[]> {
    if (!Array.isArray(userIds) || !userIds.every(validUser)) throw new ConversationApiError('INVALID_INPUT', 'userIds');
    return (await this.notifier.notify(notice, userIds, options)).map(reportOf);
  }

  /**
   * Notifies the app's administrators: the ids the directory lists (`adminUserIds`), each one checked again (`isAdmin` and `isActive`, read now) so a listing
   * that went stale or wrong never notifies a person who is not an administrator. A directory without `adminUserIds` is a setup error (`ADMIN_DIRECTORY_MISSING`);
   * a listing that fails is never taken for « no administrator » (`ADMIN_DIRECTORY_FAILED`, a violation); administrators listed but none active is an `info`.
   */
  async notifyAdmins(notice: Notice): Promise<ConversationNotifyReport[]> {
    const listed = (await this.listedAdmins()).slice(0, NOTIFY_ADMINS_MAX);
    const admins: number[] = [];
    for (const userId of listed) if (await this.isActiveAdmin(userId)) admins.push(userId);
    const none = listed.length > 0 && admins.length === 0;
    this.log.trace('conversation.api.notify-admins', none ? 'info' : 'ok', { listed: listed.length, notified: admins.length, ...(none ? { code: 'NO_ACTIVE_ADMIN' } : {}) });
    return admins.length === 0 ? [] : this.notifyMany(admins, notice);
  }

  /** The directory's listing of the administrators, distinct valid ids; throws `ADMIN_DIRECTORY_MISSING` / `ADMIN_DIRECTORY_FAILED` (traced violations). */
  private async listedAdmins(): Promise<number[]> {
    const list = this.directory.adminUserIds?.bind(this.directory);
    if (list === undefined) return this.adminDirectoryError('ADMIN_DIRECTORY_MISSING');
    let ids: unknown;
    try {
      ids = await list();
    } catch {
      return this.adminDirectoryError('ADMIN_DIRECTORY_FAILED');
    }
    if (!Array.isArray(ids)) return this.adminDirectoryError('ADMIN_DIRECTORY_FAILED');
    return [...new Set(ids.filter(validUser))];
  }

  private adminDirectoryError(code: 'ADMIN_DIRECTORY_MISSING' | 'ADMIN_DIRECTORY_FAILED'): never {
    this.log.trace('conversation.api.notify-admins', 'violation', { code });
    throw new ConversationApiError(code);
  }

  /**
   * Asks a question of `recipients` (1 to 20 accounts; the inactive ones are left out, none left: `NO_RECIPIENT`). Its kind must be bound to its source
   * (`onAnswer`) with a gate for an approval, a security or a `freshProof` question (`GATE_REQUIRED`: nothing else makes an answer effective), a `freshProof`
   * question needs the step-up port; the core validates the rest (`INVALID_QUESTION`). One conversation per `(source, correlationId)`: asking again returns
   * the existing ticket, registering nobody (other recipients are never added to an asked question). The recipients are told in the background
   * (`ticket.opened`, their box, their channels).
   */
  async ask(recipients: number | readonly number[], question: Question, options: { retainUntil?: number | null } = {}): Promise<ConversationAskedTicket> {
    const tickets = this.requireTickets();
    const checked = checkedQuestion(question, Date.now());
    const binding = this.bindings.of(checked.kind, checked.source);
    if (binding === null) return this.refuseAsk('UNKNOWN_QUESTION_KIND', checked.kind);
    if (binding.gate === null && needsGate(checked)) return this.refuseAsk('GATE_REQUIRED', checked.kind);
    if (checked.freshProof === true && this.stepUp === null) return this.refuseAsk('STEP_UP_UNAVAILABLE', checked.kind);
    const active: number[] = [];
    for (const userId of recipientsOf(recipients)) if (await this.directory.isActive(userId).catch(() => false)) active.push(userId);
    if (active.length === 0) return this.refuseAsk('NO_RECIPIENT', checked.kind);
    const conversationId = questionConversationId(checked.source, checked.correlationId) as string;
    const existing = await this.read(tickets, conversationId, QUESTION_TICKET_ID);
    if (existing !== null) return this.asked(conversationId, existing, checked, true);
    const participants = active.map((userId) => this.options.participants.idOf(userId));
    const who = { userIds: active, retainUntil: options.retainUntil ?? null };
    await this.registry.open(questionConfig(conversationId, participants), who);
    const gate = binding.gate === null ? {} : { gate: { timeoutMs: binding.gateTimeoutMs } };
    await this.registry.ask(conversationId, { type: 'ask', t: Date.now(), ticketId: QUESTION_TICKET_ID, question: checked, recipients: participants, fallbackReplies: {}, ...gate }, who);
    const stored = await this.read(tickets, conversationId, QUESTION_TICKET_ID);
    if (stored === null) return this.refuseAsk('ASK_REFUSED', checked.kind);
    return this.asked(conversationId, stored, checked, false);
  }

  /** Withdraws the open question `(source, correlationId)` with a reason code; false when there is none open. The outcome `cancelled` reaches the handler. */
  async cancel(source: string, correlationId: string, reason: string): Promise<boolean> {
    if (typeof reason !== 'string' || !CANCEL_REASON.test(reason)) throw new ConversationApiError('INVALID_INPUT', 'reason');
    const conversationId = questionConversationId(source, correlationId);
    if (conversationId === null) throw new ConversationApiError('INVALID_INPUT', 'source');
    const tickets = this.requireTickets();
    const before = await this.read(tickets, conversationId, QUESTION_TICKET_ID);
    if (before === null || before.status !== 'open') return false;
    await this.moduleRef.get(ConversationHost, { strict: false }).submit(conversationId, [{ type: 'cancel', t: Date.now(), ticketId: QUESTION_TICKET_ID, reason }]);
    const cancelled = (await this.read(tickets, conversationId, QUESTION_TICKET_ID))?.status === 'cancelled';
    this.log.trace('conversation.api.cancel', cancelled ? 'ok' : 'info', { conversationId, cancelled });
    return cancelled;
  }

  /**
   * A question by its handle (what `ask` returned), `null` when there is none. Only the tickets of a question's conversation (`q:<source>:…`, the ticket's own
   * source the same): never another ticket of the kit a handle may name. `source`, when given, must be the question's (a module reads its own questions only).
   */
  async getTicket(handle: string, source?: string): Promise<ConversationAskedTicket | null> {
    const ref = parseTicketHandle(handle);
    const owner = ref === null ? null : sourceOfQuestionConversation(ref.conversationId);
    if (ref === null || owner === null || (source !== undefined && source !== owner)) return null;
    const stored = await this.read(this.requireTickets(), ref.conversationId, ref.ticketId);
    return stored === null || stored.question.source !== owner ? null : this.askedOf(ref.conversationId, stored);
  }

  /**
   * Binds the answers of `kind` to ONE source (`options.source`): its gate (`check` / `apply`, the only way an answer becomes effective) and its outcome
   * handler (answered, expired, cancelled; at least once: idempotent by `ticketId`). Returns the unbinding. A second binding of a kind throws `KIND_TAKEN`.
   */
  onAnswer(kind: string, handler: ConversationAnswerHandler, options: ConversationAnswerOptions): () => void {
    const unbind = this.bindings.bind(kind, handler, options);
    this.warnIfNotDelegating();
    return unbind;
  }

  /**
   * Once, at the first binding: the app gave its own `handlers` class and it does not delegate to `ConversationApiHandlers` (it neither is one nor injects
   * it), so the answers and outcomes of the questions `ask` opens would never reach their gate and handler. A warning and a violation, never a refusal.
   */
  private warnIfNotDelegating(): void {
    if (this.delegationChecked) return;
    this.delegationChecked = true;
    if (!this.handlersClass || delegatesToApiHandlers(this.handlersClass)) {
      this.log.trace('conversation.api.handlers', 'ok', { delegates: true });
      return;
    }
    this.logger.warn('the app\'s handlers class does not delegate to ConversationApiHandlers: the questions of ConversationApi.ask will not reach their gate (HANDLERS_NOT_DELEGATING)');
    this.log.trace('conversation.api.handlers', 'violation', { code: 'HANDLERS_NOT_DELEGATING' });
  }

  /**
   * Erases everything of an account the module holds: deliveries, card handles, channel switches, its conversations of the kit (a shared one keeps the others,
   * the person revoked from its open tickets), the box, preferences, Web Push subscriptions, notify targets, Telegram links, link codes, message refs. Idempotent.
   * With the `user` module, the same runs on its own at account closure (erasure participants): call this without it.
   */
  async forgetUser(userId: number): Promise<void> {
    if (!validUser(userId)) throw new ConversationApiError('INVALID_INPUT', 'userId');
    await this.accountErasure.onAccountErased(userId);
    await this.notifyErasure.onAccountErased(userId);
    await this.linkErasure.onAccountErased(userId);
    this.log.trace('conversation.api.forget', 'ok', { done: true });
  }

  /** Resolves once the background notices of the questions are done (specs, a graceful stop). */
  idle(): Promise<void> {
    return this.notices.idle();
  }

  private async isActiveAdmin(userId: number): Promise<boolean> {
    const [admin, active] = await Promise.all([this.directory.isAdmin(userId).catch(() => false), this.directory.isActive(userId).catch(() => false)]);
    return admin === true && active === true;
  }

  private requireTickets(): Repository<VccTicketEntity> {
    if (this.tickets === undefined) throw new ConversationApiError('ASK_REFUSED', 'ticketStore');
    return this.tickets;
  }

  private async read(tickets: Repository<VccTicketEntity>, conversationId: string, ticketId: string): Promise<Ticket | null> {
    const row = await tickets.findOne({ where: { conversationId, id: ticketId } });
    return row === null ? null : parseStoredTicket(row.body);
  }

  /** The asked ticket, traced (`existing`: asked before, returned as it is). */
  private asked(conversationId: string, stored: Ticket, checked: Question, existing: boolean): ConversationAskedTicket {
    const ticket = this.askedOf(conversationId, stored);
    this.log.trace('conversation.api.ask', 'ok', { conversationId, kind: checked.kind, recipients: ticket.recipients.length, freshProof: checked.freshProof === true, status: stored.status, existing });
    return ticket;
  }

  private askedOf(conversationId: string, ticket: Ticket): ConversationAskedTicket {
    const { kind, source, correlationId } = ticket.question;
    const recipients = ticket.recipients.flatMap((participant) => {
      const userId = this.options.participants.userOf(participant);
      return userId === null ? [] : [userId];
    });
    return { id: encodeTicketHandle({ conversationId, ticketId: ticket.id }), conversationId, kind, source, correlationId, status: ticket.status, expiresAt: ticket.expiresAt, recipients };
  }

  private refuseAsk(code: 'UNKNOWN_QUESTION_KIND' | 'GATE_REQUIRED' | 'STEP_UP_UNAVAILABLE' | 'NO_RECIPIENT' | 'ASK_REFUSED', kind: string): never {
    this.log.trace('conversation.api.ask', 'info', { kind, code });
    throw new ConversationApiError(code);
  }
}

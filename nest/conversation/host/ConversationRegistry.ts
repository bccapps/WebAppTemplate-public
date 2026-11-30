/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import type { CoreConfig, CycleResult, EngineEvent } from '../core/kits/nest';
import { ConversationHost } from '../core/kits/nest';
import { ConversationAnswerBindings } from '../api/ConversationAnswerBindings';
import { sourceOfQuestionConversation } from '../api/questionKeys';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConvConversationAccountEntity } from '../entities/ConvConversationAccountEntity';
import { ConvConversationEntity } from '../entities/ConvConversationEntity';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationDirectory, type ConversationLog } from '../ports';

/** Longest conversation key (the kit's `conversation_id` column is `varchar(256)`). */
export const CONVERSATION_ID_MAX = 256;
/** Most accounts one conversation is registered with. */
export const CONVERSATION_ACCOUNTS_MAX = 100;

export type ConversationRegistryErrorCode = 'INVALID_CONVERSATION' | 'INVALID_ACCOUNTS' | 'ACCOUNT_INACTIVE';

/** What `register` refuses with: a code, never a value of the request. */
export class ConversationRegistryError extends Error {
  constructor(readonly code: ConversationRegistryErrorCode) {
    super(code);
    this.name = 'ConversationRegistryError';
  }
}

/** A conversation and the accounts it involves, as the app knows them. */
export interface RegisterConversation {
  /** The key the host chose for the conversation (`q:<source>:<correlationId>`, `msg:<uuid>`): never a personal identifier. */
  conversationId: string;
  /** The accounts it involves (a ticket's recipients, a message conversation's people): what the erasure of an account finds it by. */
  userIds: readonly number[];
  /** Host ms after which an IDLE conversation with no ticket is purged whatever its activity; absent = the idle rule of the configuration. */
  retainUntil?: number | null;
}

/** The core's `ask` event: a question to some participants. */
export type AskEvent = Extract<EngineEvent, { type: 'ask' }>;

/**
 * The index that makes the kit's tables erasable. The kit's `vcc_conversation_snapshot` and `vcc_ticket` carry no account and no retention date;
 * an app REGISTERS each conversation here BEFORE the core opens it (`open` does both, in that order), so that the erasure of an account finds
 * every snapshot and ticket body that involves it (`ConversationErasure`) and the purge can retire a conversation with no ticket
 * (`retain_until` or idle time). Registering twice is a no-op; a refused account (inactive: erased, closed, unknown) registers nothing.
 * A question is asked through `ask` (it registers the recipients' accounts, then submits the event): an `ask` submitted to the host directly leaves
 * its recipients unregistered, which the daily purge reports (`conversation.recipients.unregistered`).
 */
@Injectable()
export class ConversationRegistry {
  constructor(
    @InjectRepository(ConvConversationEntity) private readonly conversations: Repository<ConvConversationEntity>,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    private readonly moduleRef: ModuleRef,
    @Inject(CONVERSATION_OPTIONS) private readonly options: ConversationRuntimeOptions,
    // The kinds bound by `ConversationApi.onAnswer`: a question of a gated kind always gets its gate (`gated`).
    @Optional() private readonly bindings?: ConversationAnswerBindings,
  ) {}

  /** Indexes the conversation and its accounts in ONE transaction (insert or ignore). Throws `ConversationRegistryError`, writing nothing. */
  async register(input: RegisterConversation, now = Date.now()): Promise<void> {
    const userIds = await this.validated(input);
    await this.conversations.manager.transaction(async (manager) => {
      await manager.createQueryBuilder().insert().into(ConvConversationEntity).values({ conversationId: input.conversationId, retainUntil: input.retainUntil ?? null, createdAt: now }).orIgnore().execute();
      for (const userId of userIds) await insertAccount(manager, input.conversationId, userId, now);
    });
  }

  /**
   * The ONE way an app opens a conversation of the kit: registers it (its accounts), then `ConversationHost.open(config)`. False when it already
   * existed. A crash between the two leaves an index row without a snapshot, which the purge removes.
   */
  async open(config: CoreConfig, who: Omit<RegisterConversation, 'conversationId'>): Promise<boolean> {
    await this.register({ ...who, conversationId: config.conversation.id });
    return this.moduleRef.get(ConversationHost, { strict: false }).open(config);
  }

  /**
   * Asks a question in an OPEN conversation: registers the accounts its recipients name (participant ids mapped to accounts by the module's
   * `participants` rule; a recipient that names no account is skipped) BEFORE `ConversationHost.submit`, so the erasure of any of them finds the
   * ticket. An inactive account refuses the whole question (`ConversationRegistryError`, nothing submitted). Apps ask through this, never through
   * `submit` directly. A question's conversation (`q:<source>:…`) whose kind is bound with a gate (`ConversationApi.onAnswer`) is always asked WITH that
   * gate (`gated`): an in-process `ask` that leaves it out cannot have an answer accepted without the gate's `check` and `apply`.
   */
  async ask(conversationId: string, event: AskEvent, who: { retainUntil?: number | null } = {}): Promise<CycleResult> {
    const userIds = event.recipients.flatMap((participantId) => {
      const userId = this.options.participants.userOf(participantId);
      return userId === null ? [] : [userId];
    });
    await this.register({ conversationId, userIds, retainUntil: who.retainUntil });
    return this.moduleRef.get(ConversationHost, { strict: false }).submit(conversationId, [this.gated(conversationId, event)]);
  }

  /**
   * The event with the gate of its kind's binding, for a question's conversation: the binding of the kind to the conversation's source (or to the
   * question's, which the handlers then refuse: a mismatch never skips the gate); the binding's bound, whatever the event said. Other events unchanged.
   */
  private gated(conversationId: string, event: AskEvent): AskEvent {
    const source = sourceOfQuestionConversation(conversationId);
    if (source === null || this.bindings === undefined) return event;
    const { kind } = event.question;
    const binding = this.bindings.of(kind, source) ?? this.bindings.of(kind, event.question.source);
    if (binding === null || binding.gate === null) return event;
    if (event.gate === undefined) this.log.trace('conversation.registry', 'info', { code: 'GATE_ADDED' });
    return { ...event, gate: { timeoutMs: binding.gateTimeoutMs } };
  }

  /** The accounts a registered conversation involves, ascending. */
  async accountsOf(conversationId: string): Promise<number[]> {
    const rows = await this.conversations.manager.getRepository(ConvConversationAccountEntity).find({ where: { conversationId }, order: { userId: 'ASC' } });
    return rows.map((row) => row.userId);
  }

  private async validated(input: RegisterConversation): Promise<number[]> {
    const { conversationId, userIds } = input;
    if (typeof conversationId !== 'string' || conversationId === '' || conversationId.length > CONVERSATION_ID_MAX) throw new ConversationRegistryError('INVALID_CONVERSATION');
    const unique = [...new Set(userIds)];
    if (unique.length > CONVERSATION_ACCOUNTS_MAX || unique.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new ConversationRegistryError('INVALID_ACCOUNTS');
    for (const userId of unique) {
      if (!(await this.directory.isActive(userId).catch(() => false))) {
        this.log.trace('conversation.registry', 'info', { code: 'ACCOUNT_INACTIVE' });
        throw new ConversationRegistryError('ACCOUNT_INACTIVE');
      }
    }
    return unique;
  }
}

async function insertAccount(manager: EntityManager, conversationId: string, userId: number, createdAt: number): Promise<void> {
  await manager.createQueryBuilder().insert().into(ConvConversationAccountEntity).values({ conversationId, userId, createdAt }).orIgnore().execute();
}

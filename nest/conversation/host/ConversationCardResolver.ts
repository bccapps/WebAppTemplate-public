/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { timingSafeEqual } from 'node:crypto';
import { MoreThan, type Repository } from 'typeorm';
import type { CardAddress, CardResolver, PressOrigin, ResolvedCard } from '../core/connectors/core/cjs';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConversationKeyService } from './ConversationKeyService';
import { PressBindings } from './pressBindings';

const sameRef = (left: string, right: string): boolean => {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
};

const messageRefsOf = (text: string): string[] => {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

function cardOf(row: ConvCardHandleEntity): CardAddress {
  return row.kind === 'part'
    ? { conversationId: row.conversationId, kind: 'part', cardRef: row.cardRef, partIndex: row.partIndex ?? 0 }
    : { conversationId: row.conversationId, kind: 'question', cardRef: row.cardRef };
}

/**
 * The host's lookup `handle → card` for `resolvePress` (called after the signature and the expiry of the button were checked). The card is
 * handed back ONLY when the press comes from where the card was sent: the same account, the same discussion, one of the messages it was
 * sent as (all compared as keyed references; the channel's own `PressBindingRule` says which facts of the origin to read), and the row has not
 * expired (`expires_at > now`: the signed button has its own expiry, but a row the purge has not reached yet must not open a card either). Anything else,
 * and any channel without a rule, is `undefined`: a stranger learns nothing about whether a card exists.
 */
@Injectable()
export class ConversationCardResolver {
  constructor(
    @InjectRepository(ConvCardHandleEntity) private readonly handles: Repository<ConvCardHandleEntity>,
    private readonly keys: ConversationKeyService,
    private readonly bindings: PressBindings,
  ) {}

  /** The resolver of one connector instance (`resolvePress(connector, press, { resolver })`). */
  forChannel(channel: string, instance: string): CardResolver {
    return { resolve: (handle, _index, origin) => this.resolve(channel, instance, handle, origin) };
  }

  async resolve(channel: string, instance: string, handle: string, origin: PressOrigin): Promise<ResolvedCard | undefined> {
    const rule = this.bindings.ruleOf(channel);
    if (rule === undefined) return undefined;
    const account = origin[rule.accountFact];
    const chat = origin[rule.chatFact];
    const message = origin[rule.messageFact];
    if (![account, chat, message].every((fact) => typeof fact === 'string' && fact !== '')) return undefined;
    const hasher = this.keys.refHasher();
    const row = await this.handles.findOne({ where: { handle, channel, instance, accountRef: hasher.ref(channel, rule.accountRawId?.(account) ?? account), chatRef: hasher.ref(channel, chat), expiresAt: MoreThan(Date.now()) } });
    if (row === null) return undefined;
    const messageRef = hasher.ref(channel, rule.messageRawId(instance, chat, message));
    return messageRefsOf(row.messageRefs).some((ref) => sameRef(ref, messageRef)) ? { card: cardOf(row) } : undefined;
  }
}

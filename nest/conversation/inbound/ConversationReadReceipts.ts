/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { IngestedUpdate } from '../core/connectors/core/cjs';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { ConversationMessageRefs } from '../links/ConversationMessageRefs';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, type ConversationDirectory, type ConversationLog } from '../ports';
import { traceChannel, type InboundChannel } from './inboundConstants';

export type InboundReceipt = Extract<IngestedUpdate, { type: 'receipt' }>;

/**
 * What one person read on a channel: per conversation of the app, the opaque ids (`MessageRefInput.subject`) of the messages the hub sent THEM there, the newest first. These
 * and no other: a message that was not sent there, or was recorded without an id, is not in the list, so an app with a « read up to » mark must stop before it.
 */
export interface ChannelReadEvent {
  userId: number;
  channel: InboundChannel;
  instance: string;
  read: ReadonlyArray<{ conversationId: string; subjects: readonly string[] }>;
}

export type ChannelReadListener = (event: ChannelReadEvent) => Promise<void> | void;

/** The channels whose receipt also covers everything sent before the message it names (Matrix's read marker); the others name each message read. */
const READ_UP_TO: ReadonlySet<InboundChannel> = new Set(['matrix']);

/**
 * The read receipts of the channels that give them (Matrix, WhatsApp, Signal), told to the app: never through the update handlers (a receipt is no message). The reader is the
 * code link of THIS instance (DP-1), an active account; only messages the hub sent that very person through that instance count (`conv_message_ref`), so a receipt can say
 * nothing about anyone else's. Idempotent: the same receipt twice tells the same thing twice. Traced under `conversation.channel.<channel>.inbound` (`RECEIPT`, a count).
 */
@Injectable()
export class ConversationReadReceipts {
  private readonly listeners = new Set<ChannelReadListener>();

  constructor(
    private readonly links: ConversationLinkService,
    private readonly refs: ConversationMessageRefs,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  /** Adds a listener; returns the function that removes it. */
  register(listener: ChannelReadListener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** One receipt. A listener that throws makes it throw (the router isolates and traces it). */
  async handle(update: InboundReceipt, channel: InboundChannel, instance: string): Promise<void> {
    if (this.listeners.size === 0) return;
    const link = await this.links.linkOfSender(channel, instance, update.envelope.sender.ref);
    if (link === null || !(await this.directory.isActive(link.userId))) return this.trace(channel, instance, 'RECEIPT_UNKNOWN', 0);
    const read = await this.refs.readBy({ channel, instance, userId: link.userId, refs: update.messageRefs, upTo: READ_UP_TO.has(channel) });
    this.trace(channel, instance, 'RECEIPT', read.length);
    if (read.length === 0) return;
    for (const listener of [...this.listeners]) await listener({ userId: link.userId, channel, instance, read });
  }

  private trace(channel: InboundChannel, instance: string, code: 'RECEIPT' | 'RECEIPT_UNKNOWN', count: number): void {
    traceChannel(this.log, channel, 'inbound', code === 'RECEIPT' ? 'ok' : 'info', { code, instance, count });
  }
}

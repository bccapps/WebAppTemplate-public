/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { resolvePress, type IngestedUpdate, type PressResult } from '../core/connectors/core/cjs';
import type { TelegramConnector } from '../core/connectors/telegram/cjs';
import type { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConversationCardResolver } from '../host/ConversationCardResolver';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { connectorTracerOf } from './connectorTracer';
import { TelegramLinkStartHandler } from './TelegramLinkStartHandler';
import { TELEGRAM_CHANNEL } from './telegramConstants';

export type PressUpdate = Extract<IngestedUpdate, { type: 'press' }>;

/** What a handler gets with an update: the bot it came through and the host's helpers, bound to THAT bot. */
export interface TelegramUpdateContext {
  /** The bot's public id. */
  readonly instance: string;
  /** The connector of the bot: reply (`execute`), answer a press (`acknowledge`), download a voice note (`fetchAttachment`). */
  readonly connector: TelegramConnector;
  /** Host ms when the batch was received. */
  readonly now: number;
  /** The link (code link) of the update's sender on this bot, or null: who is this account. */
  linkOf(update: IngestedUpdate): Promise<ConvChannelLinkEntity | null>;
  /** The card a button press names, resolved for THIS bot (signature, expiry, account, discussion and message all checked); `{ ok: false, code }` otherwise. */
  resolvePress(update: PressUpdate): Promise<PressResult>;
}

/**
 * An app's reaction to an update (`/start`, `/stop`, a text, a voice note, a press…). Return true when the update is handled: the chain stops. A throw
 * is isolated (the update counts as failed, the poll goes on). The module hands over what the connector parsed; routing it to a conversation, the
 * identity (`withIdentity`), the kit's `submit` are the app's.
 */
export interface TelegramUpdateHandler {
  handle(update: IngestedUpdate, context: TelegramUpdateContext): Promise<boolean> | boolean;
}

export type UpdateVerdict = 'handled' | 'unhandled' | 'failed';

/** The keyed reference of the person behind an update, when it has one. */
export function senderRefOf(update: IngestedUpdate): string | undefined {
  if (update.type === 'inbound') return update.inbound.sender.ref;
  if (update.type === 'press') return update.envelope.sender.ref;
  return undefined;
}

/** The update's reference (`telegram:<bot>:<update_id>`), when it has one. */
export function updateRefOf(update: IngestedUpdate): string | undefined {
  if (update.type === 'inbound') return update.inbound.updateRef;
  if (update.type === 'press') return update.envelope.updateRef;
  return update.type === 'ignored' ? update.updateRef : undefined;
}

/**
 * The handlers the app registered, behind the module's own: the link-code handler (`/start <code>`) always runs first, so a code is never
 * mistaken for a command argument by an app handler. Updates arrive in `update_id` order from the fleet.
 */
@Injectable()
export class TelegramUpdateRouter {
  private readonly handlers: TelegramUpdateHandler[] = [];

  constructor(
    linkStart: TelegramLinkStartHandler,
    private readonly links: ConversationLinkService,
    private readonly connectors: ConversationConnectors,
    private readonly cards: ConversationCardResolver,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {
    this.handlers.push(linkStart);
  }

  /** Adds an app handler after the module's; returns the function that removes it. */
  register(handler: TelegramUpdateHandler): () => void {
    this.handlers.push(handler);
    return () => {
      const at = this.handlers.indexOf(handler);
      if (at > 0) this.handlers.splice(at, 1);
    };
  }

  contextFor(connector: TelegramConnector, now: number): TelegramUpdateContext {
    const { instance } = connector;
    const tracer = connectorTracerOf(this.log);
    return {
      instance,
      connector,
      now,
      linkOf: async (update) => {
        const ref = senderRefOf(update);
        return ref === undefined ? null : this.links.linkOfSender(TELEGRAM_CHANNEL, instance, ref);
      },
      resolvePress: async (update) => {
        const result = await resolvePress(connector, { envelope: update.envelope, data: update.data, origin: update.origin }, { codec: this.connectors.codec, resolver: this.cards.forChannel(TELEGRAM_CHANNEL, instance), now, tracer });
        if (result.ok === false) this.log.trace('conversation.press', 'info', { instance, code: result.code });
        else this.log.trace('conversation.press', 'ok', { instance });
        return result;
      },
    };
  }

  /** Runs the chain on one update. A handler that throws ends it as `failed` (traced by code, never by message). */
  async dispatch(update: IngestedUpdate, context: TelegramUpdateContext): Promise<UpdateVerdict> {
    for (const handler of [...this.handlers]) {
      try {
        if (await handler.handle(update, context)) return 'handled';
      } catch {
        this.log.trace('conversation.telegram.update', 'violation', { instance: context.instance, code: 'HANDLER_FAILED' });
        return 'failed';
      }
    }
    return 'unhandled';
  }
}

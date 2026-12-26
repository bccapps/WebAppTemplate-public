/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';

/**
 * How a channel names where a press comes from, and how its message ids are hashed: the conventions of the connector (a press origin is
 * a bag of channel-specific string facts; `ExecuteOutcome.sent` is the connector's own id of what it sent). Registered, per channel, by
 * the code that registers the connector (the lot that vendors it), never guessed here. The `instance` the two raw-id methods receive is the
 * connector instance (`Connector.instance`: a bot id) that sent the card, or received the press: raw ids of two instances never collide.
 */
export interface PressBindingRule {
  /** Name of the origin fact holding the pressing person's own id on the channel (Telegram `from`). */
  readonly accountFact: string;
  /** Name of the origin fact holding the discussion (Telegram `chat`). */
  readonly chatFact: string;
  /** Name of the origin fact holding the message the button is on (Telegram `message`). */
  readonly messageFact: string;
  /** The raw id of the message a press names, as `refOf` hashes it (Telegram `messageRawId(instance, chat, message)`). */
  messageRawId(instance: string, chat: string, message: string): string;
  /** The raw id of a message the connector reported sent to `chat` (`ExecuteOutcome.sent` entry), the same convention. */
  sentRawId(instance: string, chat: string, sent: string): string;
  /**
   * Who and where a press on the sent card will name, when the delivery's own address is not that (Discord: a card goes to `user:<id>`, its press names the bare user id
   * and the channel of the direct message, which only the sent refs tell). Default: the delivery's account and address, as they are.
   */
  /**
   * The raw id the channel's connector hashes for a SENDER (a link's `sender_ref`), from the account a press names, when it is not that account as written:
   * a card is then kept under the very reference unlinking revokes by. Applied to the account of a press and to `sentPlace`'s alike.
   */
  accountRawId?(account: string): string;
  sentPlace?(account: string, chat: string, sent: readonly string[]): { readonly account: string; readonly chat: string };
  /**
   * Whether `conv_delivery.sent_refs` may keep the connector's own ids of what it sent (default: yes, they serve an `edit`). `false` for a channel whose
   * message ids embed personal data (WhatsApp: a `wamid` carries the recipient's phone number in base64) and which cannot edit a message: the row then keeps
   * `[]` (it still says « delivered », so a resend is a duplicate), and the reply routing rests on the KEYED references of `conv_message_ref` alone.
   */
  readonly keepsSentIds?: boolean;
}

/** The rules by channel kind. A channel with no rule has no resolvable press: its cards store no handle and every press is refused. */
@Injectable()
export class PressBindings {
  private readonly rules = new Map<string, PressBindingRule>();

  register(channel: string, rule: PressBindingRule): this {
    this.rules.set(channel, rule);
    return this;
  }

  ruleOf(channel: string): PressBindingRule | undefined {
    return this.rules.get(channel);
  }
}

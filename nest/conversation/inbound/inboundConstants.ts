/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { timingSafeEqual } from 'node:crypto';
import { messageRawId as discordMessageRawId, parseAddress as parseDiscordAddress, parseSentRef as parseDiscordSentRef, userRawId as discordUserRawId } from '../core/connectors/discord/cjs';
import { mailRawId } from '../core/connectors/email/cjs';
import { eventRawId as matrixEventRawId } from '../core/connectors/matrix/cjs';
import { isInstanceLabel as isSignalInstanceLabel, messageRawId as signalMessageRawId } from '../core/connectors/signal/cjs';
import { messageRawId as slackMessageRawId, parseSentRef } from '../core/connectors/slack/cjs';
import { messageRawId as whatsappMessageRawId } from '../core/connectors/whatsapp/cjs';
import type { PressBindingRule } from '../host/pressBindings';
import type { ConversationLog, ConversationTraceOutcome } from '../ports';

/**
 * The channels of the generic inbound infrastructure (lots C9.1, C9.2, C9.3, C9.4, C9.5, C9.6): each webhook one received on
 * `/api/v1/conversation/raw-webhooks/<channel>/<instance>[/<route>]`; Matrix, Signal (C9.6, EXPERIMENTAL) and Discord (its Gateway) are POLLED instead (no route:
 * `MatrixFleet`, `SignalFleet`, `DiscordFleet`), but share the instances, the router, the links and the deliveries.
 */
export const INBOUND_CHANNELS = ['email', 'slack', 'discord', 'matrix', 'whatsapp', 'signal'] as const;
export type InboundChannel = (typeof INBOUND_CHANNELS)[number];

export const isInboundChannel = (value: unknown): value is InboundChannel => typeof value === 'string' && (INBOUND_CHANNELS as readonly string[]).includes(value);

/**
 * The routes of each channel: Slack has one endpoint per kind of call (N4 arbitration: the HOST declares the route, never a header); e-mail one;
 * WhatsApp one (its « Callback URL »: the `GET` handshake and the signed
 * `POST` notifications share it, only the method differs).
 */
export const INBOUND_ROUTES: Readonly<Record<InboundChannel, readonly string[]>> = Object.freeze({ email: ['mail'], slack: ['events', 'interactivity', 'commands'], discord: [], matrix: [], whatsapp: ['webhook'], signal: [] });

/**
 * The channels whose endpoint is first checked by an UNSIGNED `GET` handshake (lot C9.5: Meta's `hub.mode` / `hub.verify_token` / `hub.challenge`, made when the
 * callback URL is saved). A generic switch: the route only lets a `GET` through for these channels, the CONNECTOR decides whether it answers (its own verify
 * token, in constant time); every other channel accepts `POST` alone.
 */
export const HANDSHAKE_CHANNELS: ReadonlySet<InboundChannel> = new Set<InboundChannel>(['whatsapp']);

/**
 * The channels whose connector leaves the dedupe of a redelivered update to the host (`InboundUpdateRouter`, `SeenUpdates`): WhatsApp — Meta redelivers a
 * notification until it gets a 2xx — and Signal (lot C9.6: the connector keeps no memory of what it handed on, a batch read twice gives the same `updateRef`s) —
 * and Discord (a resumed session replays what came after the stored position, a message handled just before a crash included).
 * A redelivered update is acknowledged without running the chain again.
 */
export const REDELIVERY_DEDUPED_CHANNELS: ReadonlySet<InboundChannel> = new Set<InboundChannel>(['whatsapp', 'signal', 'discord']);

/** Whether a call of `method` may reach the channel's connector at all: `POST` always, `GET` only on a handshake channel (anything else is refused unread). */
export const acceptsMethod = (channel: InboundChannel, method: string): boolean => method === 'POST' || (method === 'GET' && HANDSHAKE_CHANNELS.has(channel));

/** The route a call names (the path's third segment; absent = the channel's only route), or null when the channel has no such route. */
export function routeOf(channel: InboundChannel, route: string | undefined): string | null {
  const routes = INBOUND_ROUTES[channel];
  if (route === undefined) return routes.length === 1 ? routes[0] : null;
  return routes.includes(route) ? route : null;
}

/**
 * The shape of an instance, per channel: Slack's workspace id, Discord's application id (a snowflake), the e-mail connector's mailbox name, Matrix's bot
 * account without its `@` (`<localpart>:<server>`, 64 characters at most: the key columns' width; the server may carry a port), WhatsApp's `phone_number_id`
 * of the business number (digits: the connector's own shape, not the phone number people dial), Signal's label (the host's name for the dedicated account:
 * the connector's own `isInstanceLabel`, never a run of 7 digits — see `isInstanceOf`).
 */
const INSTANCE_SHAPES: Readonly<Record<InboundChannel, RegExp>> = Object.freeze({
  slack: /^[TE][A-Z0-9]{2,31}$/,
  discord: /^\d{17,20}$/,
  email: /^[A-Za-z0-9_.-]{1,64}$/,
  matrix: /^(?=.{3,64}$)[A-Za-z0-9_.-]+:[a-z0-9.-]+(?::\d{1,5})?$/,
  whatsapp: /^\d{5,20}$/,
  signal: /^[A-Za-z0-9_.:-]{1,64}$/,
});

/** The instance of a path, of the channel's shape (`INSTANCE_SHAPES`). Anything else is refused before a lookup. */
export function isInstanceOf(channel: InboundChannel, instance: unknown): instance is string {
  return typeof instance === 'string' && INSTANCE_SHAPES[channel]?.test(instance) === true && (channel !== 'signal' || isSignalInstanceLabel(instance));
}

/**
 * Slack's press and reply conventions: a press names the workspace, the conversation (`channel`), the person (`user`) and the message (`ts`); a sent
 * message is `<conversation>:<ts>` (`ExecuteOutcome.sent`) and its raw id `msg:<conversation>:<ts>`, the one an inbound thread reply's `replyToRef` hashes.
 */
export const SLACK_PRESS_RULE: PressBindingRule = {
  accountFact: 'user',
  chatFact: 'channel',
  messageFact: 'message',
  messageRawId: (_instance, chat, message) => slackMessageRawId(chat, message),
  sentRawId: (_instance, chat, sent) => {
    const parsed = parseSentRef(sent);
    return parsed === null ? slackMessageRawId(chat, sent) : slackMessageRawId(parsed.channel, parsed.ts);
  },
};

/**
 * E-mail's conventions: a sent mail is its Message-ID (`ExecuteOutcome.sent`), its raw id `mailRawId(<Message-ID>)`, the one an inbound reply's
 * `replyToRef` (`In-Reply-To`, else the last `References`) hashes. A mail has no button press (links): the account and chat facts are never read.
 */
export const EMAIL_PRESS_RULE: PressBindingRule = {
  accountFact: 'from',
  chatFact: 'from',
  messageFact: 'message',
  messageRawId: (_instance, _chat, message) => mailRawId(message),
  sentRawId: (_instance, _chat, sent) => mailRawId(sent),
};

/**
 * Discord's press and reply conventions (lot C9.3): a press names the application, the conversation (`channel`), the person (`user`) and the message; a
 * sent message is `<channel>:<message>` (`ExecuteOutcome.sent`) and its raw id `msg:<channel>:<message>` (the connector's `messageRawId`). The `chat` a
 * delivery names may be `user:<id>` (the connector opens the direct message): the sent ref carries the real channel, which is the one used — for the message and,
 * through `sentPlace`, for where a press on the card must come from (the bare user id, that channel). `accountRawId`: the raw id of a sender's link, so unlinking revokes her cards.
 */
export const DISCORD_PRESS_RULE: PressBindingRule = {
  accountFact: 'user',
  chatFact: 'channel',
  messageFact: 'message',
  accountRawId: discordUserRawId,
  messageRawId: (_instance, chat, message) => discordMessageRawId(chat, message),
  sentRawId: (_instance, chat, sent) => {
    const parsed = parseDiscordSentRef(sent);
    return parsed === null ? discordMessageRawId(chat, sent) : discordMessageRawId(parsed.channel, parsed.message);
  },
  sentPlace: (account, chat, sent) => {
    const person = parseDiscordAddress(account);
    const first = sent.map(parseDiscordSentRef).find((parsed) => parsed !== null);
    return { account: person?.kind === 'user' ? person.id : account, chat: first?.channel ?? chat };
  },
};

/**
 * Matrix's reply conventions (lot C9.4): a sent message is its event id (`ExecuteOutcome.sent`), its raw id the connector's `eventRawId(<room it was sent to>,
 * <event>)`, the one an inbound reply's `replyToRef` (`m.in_reply_to`) hashes: the room is part of it, so a reply naming an event of ANOTHER room never finds
 * a message sent elsewhere. A Matrix room has no button (the profile has none): the account, chat and message facts are never read.
 */
export const MATRIX_PRESS_RULE: PressBindingRule = {
  accountFact: 'user',
  chatFact: 'room',
  messageFact: 'event',
  messageRawId: (_instance, chat, message) => matrixEventRawId(chat, message),
  sentRawId: (_instance, chat, sent) => matrixEventRawId(chat, sent),
};

/**
 * WhatsApp's reply conventions (lot C9.5): a sent message is its `wamid` (`ExecuteOutcome.sent`), its raw id the connector's `messageRawId(<wamid>)`, the one an
 * inbound reply's `replyToRef` (`context.id`, the message the person's « Reply » names) hashes. The `wamid` itself carries the recipient's number, so one
 * message belongs to one person's conversation. The hub sends no button: the account, chat and message facts are never read. For the same reason a delivery
 * row keeps NO `wamid` (`keepsSentIds: false`: `conv_delivery.sent_refs` is `[]`); the reply routing rests on the keyed `conv_message_ref` rows.
 */
export const WHATSAPP_PRESS_RULE: PressBindingRule = {
  accountFact: 'user',
  chatFact: 'user',
  messageFact: 'message',
  messageRawId: (_instance, _chat, message) => whatsappMessageRawId(message),
  sentRawId: (_instance, _chat, sent) => whatsappMessageRawId(sent),
  keepsSentIds: false,
};

/**
 * Signal's reply conventions (lot C9.6): a message the hub sent is its send time in ms (`ExecuteOutcome.sent`, the only id Signal has); its raw id is the
 * connector's `messageRawId(<the account's own ACI>, <send time>)`, the one an inbound quote's `replyToRef` hashes (the AUTHOR of a quote is part of it: a person
 * cannot quote another's message id). The account's ACI is the instance's `selfUuid`, which only the module knows (`InboundInstances.selfUuidOf`): the rule is
 * built over that lookup and refuses (throws: the reply routing of that message is lost, traced `REPLY_REFS_FAILED`) when the instance does not run. The hub sends
 * no button on Signal (the profile has none): the account, chat and message facts are never read. A send time carries nothing of the person, but nothing is gained
 * by keeping it either (Signal cannot edit): `keepsSentIds: false`, `conv_delivery.sent_refs` stays `[]` and the reply routing rests on the keyed `conv_message_ref`.
 */
export function signalPressRule(selfUuidOf: (instance: string) => string | null): PressBindingRule {
  return {
    accountFact: 'user',
    chatFact: 'user',
    messageFact: 'message',
    messageRawId: (_instance, _chat, message) => message,
    sentRawId: (instance, _chat, sent) => {
      const self = selfUuidOf(instance);
      if (self === null) throw new Error('SIGNAL_INSTANCE_NOT_RUNNING');
      return signalMessageRawId(self, sent);
    },
    keepsSentIds: false,
  };
}

/** The traces of a channel: `conversation.channel.<channel>.inbound` / `.delivered` / `.refused` / `.peer` (the security notice of a link whose peer no longer matches). Ids and codes only. */
export type InboundTraceKind = 'inbound' | 'delivered' | 'refused' | 'peer';

export function traceChannel(log: ConversationLog, channel: string, kind: InboundTraceKind, outcome: ConversationTraceOutcome, fields: Record<string, string | number | boolean>): void {
  log.trace(`conversation.channel.${isInboundChannel(channel) ? channel : 'unknown'}.${kind}`, outcome, fields);
}

/** Two keyed references compared in constant time (a reference is a secret-derived value: never `===`). */
export const sameRef = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** A link code (32 random bytes, base64url, 43 characters: `ConversationLinkService.issueCode`). */
const CODE = /^[A-Za-z0-9_-]{43}$/;

export const isLinkCode = (value: string): boolean => CODE.test(value);

/** Words that may precede a code (« link <code> », « /link <code> », « lier <code> »): a person types one, the code is the rest. */
const LEADS = new Set(['link', '/link', 'lier', '/lier', 'code', 'start', '/start']);

/**
 * The link code a text carries, or null: the text is the code alone, or one of `LEADS` then the code (a Slack message or slash command, the first
 * non-empty line of a mail's reply part). Anything longer is a message, never a code attempt (a code is never fished out of a sentence).
 */
export function linkCodeOf(text: string): string | null {
  const line = text.split('\n').map((part) => part.trim()).find((part) => part !== '') ?? '';
  const words = line.split(/\s+/).filter((word) => word !== '');
  if (words.length === 1 && isLinkCode(words[0])) return words[0];
  if (words.length === 2 && LEADS.has(words[0].toLowerCase()) && isLinkCode(words[1])) return words[1];
  return null;
}

/** The most code-shaped words of one message that are looked up. */
const CODES_SEEN_MAX = 5;

/** A word shaped like a code, or one in italics or underlined (`_…_`, `__…__`: a code may itself start or end with that sign). */
const codesOfWord = (word: string): string[] =>
  isLinkCode(word) ? [word] : [1, 2, 3].filter((marks) => word.startsWith('_'.repeat(marks)) && word.endsWith('_'.repeat(marks))).map((marks) => word.slice(marks, -marks)).filter(isLinkCode);

/** Every word of a text shaped like a link code, wherever it stands: what others may have read of it (`cancelCodes`), never what is redeemed (`linkCodeOf`). */
export function linkCodesIn(text: string): string[] {
  return [...new Set(text.split(/[^A-Za-z0-9_-]+/).flatMap(codesOfWord))].slice(0, CODES_SEEN_MAX);
}

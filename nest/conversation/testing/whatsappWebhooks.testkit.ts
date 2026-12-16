/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Test helpers of the WhatsApp channel (lot C9.5): the connector's fixtures' shape (`connectors/ts/whatsapp/test/` of vx-conversation-core: fictional numbers
// `15550000001`, message ids built like real ones — a `wamid` EMBEDS the sender's number in base64), secrets built AT RUN TIME (FAKE inside, joined from parts:
// never a literal that looks like a credential), Meta's request signing (`X-Hub-Signature-256` = `sha256=` + hex HMAC-SHA256(app secret, the raw bytes)) and
// the GET handshake's query. Never imported by production code.

import { createHmac } from 'node:crypto';

/** The business number (`phone_number_id`: the instance), the number people dial, the person of the fixtures and another one. */
export const WA_NUMBER_ID = '100000000000001';
export const WA_BUSINESS = '15550000099';
export const WA_PERSON = '15550000001';
export const WA_OTHER = '15550000002';

/** `FAKE_<name>_<16 hex digits>`. */
const fakeSecret = (name: string): string => ['FAKE', name, '0123456789abcdef'].join('_');

/** The three secrets of a business number, fake and made at run time. */
export const WA_SECRETS = Object.freeze({
  accessToken: ['EAAFAKE', 'access', 'token', '0123456789', 'abcdefghijklmnop'].join(''),
  appSecret: fakeSecret('app'),
  verifyToken: fakeSecret('verify'),
});

/** A message id shaped like a real one: `wamid.` + base64 of (prefix, the sender's number, suffix, a counter). */
export function waWamid(n: number, who: string = WA_PERSON): string {
  const raw = Buffer.concat([Buffer.from([0x1c, 0x18, 0x0b]), Buffer.from(who), Buffer.from([0x15, 2, 0, 0x12, 0x18, 0x14]), Buffer.from(`FAKEmsg${String(n).padStart(2, '0')}`)]);
  return `wamid.${raw.toString('base64').replace(/=+$/, '')}`;
}

/** What a phone number looks like once inside a `wamid`: its base64 at the three alignments (the middle, fully determined characters), plus the digits. */
export function waNumberForms(number: string): string[] {
  const forms = [0, 1, 2].map((pad) => Buffer.concat([Buffer.alloc(pad), Buffer.from(number)]).toString('base64').slice(4, -4));
  return [number, ...forms];
}

/** Whether `text` holds the number, plainly or inside a message id. */
export const waLeaksNumber = (text: string, number: string = WA_PERSON): boolean => waNumberForms(number).some((form) => text.includes(form));

/** A notification body of the fixtures' shape (`entry[].changes[].value`), for `numberId` (default: the business number of the fixtures). */
export function waNotification(messages: unknown[], numberId: string = WA_NUMBER_ID, who: string = WA_PERSON): Record<string, unknown> {
  const value = { messaging_product: 'whatsapp', metadata: { display_phone_number: WA_BUSINESS, phone_number_id: numberId }, contacts: [{ profile: { name: 'Ana Test' }, wa_id: who }], messages };
  return { object: 'whatsapp_business_account', entry: [{ id: '200000000000001', changes: [{ value, field: 'messages' }] }] };
}

/** A text message of the person; `agoSeconds` before now; `replyTo` = the `wamid` of the message her « Reply » names (`context.id`). */
export function waText(n: number, body: string, extra: { who?: string; agoSeconds?: number; replyTo?: string } = {}): Record<string, unknown> {
  const who = extra.who ?? WA_PERSON;
  return {
    from: who,
    id: waWamid(n, who),
    timestamp: String(Math.floor(Date.now() / 1000) - (extra.agoSeconds ?? 5)),
    type: 'text',
    text: { body },
    ...(extra.replyTo === undefined ? {} : { context: { from: WA_BUSINESS, id: extra.replyTo } }),
  };
}

/** The headers Meta sends with a notification of `body` (signed with `secret`). */
export const waSignedHeaders = (body: string, secret: string = WA_SECRETS.appSecret): Record<string, string> => ({
  'content-type': 'application/json',
  'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
});

/** The query of Meta's verification `GET` (the verify token and the mode as given; a numeric challenge, as Meta sends). */
export const waHandshakeQuery = (token: string = WA_SECRETS.verifyToken, extra: Record<string, string> = {}): Record<string, string> => ({
  'hub.mode': 'subscribe',
  'hub.verify_token': token,
  'hub.challenge': '1158201444',
  ...extra,
});

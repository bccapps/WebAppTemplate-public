/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { ConfigFieldSchema, ModuleConfigSchema } from '../common/types/ModuleConfigSchema';

// Configuration of the module (admin screen of the app). Read at every use: no restart needed. Labels are translation keys of
// `locales/conversation.<lang>.json`.

type Field = Omit<ConfigFieldSchema, 'label' | 'description'>;

/**
 * Smallest delivery lease, seconds: it must outlast the slowest send a connector can take, or a second worker takes the reservation over
 * while the first is still sending and the message goes out twice. Worst case of one plan on the shipped Telegram connector
 * (`vx-conversation-core` `connectors/ts/telegram`, 0.1.0): up to 3 text chunks (`MAX_CHUNKS`), each one `sendMessage` bounded by the
 * 15 s hard deadline of a Bot API call (`botApi.ts`), 45 s; then the attachments, one upload bounded by the 60 s `UPLOAD_TIMEOUT_MS`
 * (`files.ts`), 60 s for the one file a plain plan carries: 105 s. Any other connector goes through the framework's guarded HTTP client, whose
 * hard deadline is 10 s a request (`HttpRequest.timeoutMs`), so one request after another stays under that figure. 120 s adds 15 s for the database
 * round trips around the send. Two things this bound does NOT cover, so an app that has them raises the lease above the minimum: a plan with
 * SEVERAL large attachments (one 60 s upload each, plus the `FilePort` reads, unbounded by the connector) and the clock of the workers
 * (the lease is compared with the time of the process that reads it: workers must keep their clocks in sync with NTP, a skew eats the margin).
 * An uncertain result (`TIMEOUT`, `NETWORK`, a 5xx…) keeps the reservation until this lease runs out instead of releasing it (see
 * `ConversationDeliveryHost`), so the lease is also how long the retry of such a delivery waits.
 */
export const DELIVERY_LEASE_MIN_SECONDS = 120;
export const DELIVERY_LEASE_DEFAULT_SECONDS = 180;

const FIELDS: Field[] = [
  // Closed tickets (and the conversations that hold only closed ones) older than this are deleted by the daily purge.
  { key: 'conversation_ticketRetentionDays', type: 'number', defaultValue: 90, group: 'reliability', validation: { min: 1, max: 3650 } },
  // A registered conversation with no ticket (a message conversation) idle for longer than this (no save of its snapshot) is deleted by the daily purge, with
  // its snapshot and its account links; a hard date given at registration (`retainUntil`) wins. Tickets conversations follow the closed-ticket rule above.
  { key: 'conversation_idleRetentionDays', type: 'number', defaultValue: 365, group: 'reliability', validation: { min: 1, max: 3650 } },
  // The HARD cap: a registered conversation with no ticket is deleted this long after its registration (or at its own `retainUntil`, whichever is
  // earlier) even when it is active, so a person's data never outlives it in a conversation kept alive for other people.
  { key: 'conversation_maxRetentionDays', type: 'number', defaultValue: 730, group: 'reliability', validation: { min: 1, max: 3650 } },
  // Delivery rows (sent refs) and expired card handles older than this are deleted by the daily purge.
  { key: 'conversation_deliveryRetentionDays', type: 'number', defaultValue: 30, group: 'reliability', validation: { min: 1, max: 3650 } },
  // How long a worker holds the right to send one delivery before another may take it over (a worker that died after reserving); also the wait
  // before the retry of a send whose result is uncertain. Never below the slowest send a connector can take (DELIVERY_LEASE_MIN_SECONDS).
  { key: 'conversation_deliveryLeaseSeconds', type: 'number', defaultValue: DELIVERY_LEASE_DEFAULT_SECONDS, group: 'reliability', validation: { min: DELIVERY_LEASE_MIN_SECONDS, max: 3600 } },
];

export const CONVERSATION_MODULE_ID = 'conversation';

export const conversationConfigSchema: ModuleConfigSchema = {
  moduleId: CONVERSATION_MODULE_ID,
  moduleName: 'conversation_moduleName',
  description: 'conversation_moduleDescription',
  icon: 'forum',
  fields: FIELDS.map((field) => ({ ...field, label: field.key, description: `${field.key}_description` })),
};

/** Default value of a key (the schema's), for the typed reader. */
export function conversationDefault(key: string): unknown {
  return FIELDS.find((field) => field.key === key)?.defaultValue;
}

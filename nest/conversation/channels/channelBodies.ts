/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { ConversationChannelError } from './channelErrors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INSTANCE = /^[0-9]{1,20}$/;

/** A link id of a path: a UUID, else the same `NOT_FOUND` as an unknown one. */
export function parseLinkId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new ConversationChannelError('NOT_FOUND');
  return value.toLowerCase();
}

/** The body of `POST …/link-code`: `{ instance? }`, the public id of one bot. Unknown fields are ignored; any other `instance` is `INVALID_INPUT`. */
export function parseLinkCodeBody(body: unknown): { instance?: string } {
  const input = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const { instance } = input;
  if (instance === undefined || instance === null) return {};
  if (typeof instance !== 'string' || !INSTANCE.test(instance)) throw new ConversationChannelError('INVALID_INPUT', 'instance');
  return { instance };
}

/** A channel name of a path (`slack`, `email`…): letters, else the same `NOT_FOUND` as an unknown channel. */
export function parseChannelName(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9_]{1,31}$/.test(value)) throw new ConversationChannelError('NOT_FOUND');
  return value;
}

/**
 * The body of `POST …/:channel/link-code`: `{ instance? }`, the public id of one instance (a workspace id, a mailbox name, a Matrix account without its `@`:
 * `vxbot:example.org`, lot C9.4: the colon is part of it); any other `instance` is `INVALID_INPUT`.
 */
export function parseInstanceBody(body: unknown): { instance?: string } {
  const input = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const { instance } = input;
  if (instance === undefined || instance === null) return {};
  if (typeof instance !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(instance)) throw new ConversationChannelError('INVALID_INPUT', 'instance');
  return { instance };
}

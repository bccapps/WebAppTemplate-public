/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Test helpers of the Matrix channel (lot C9.4): a FAKE homeserver — a real HTTP server on the loopback address speaking the few endpoints the connector uses
// (`whoami`, `/sync`, room members and encryption state, send, join, leave) — and a fake access token built at run time (secret scanning: FAKE right after the
// prefix). A test that talks to it sets `allowPrivate: true` on its instance: that is a TEST SEAM (a loopback address and plain `http` are refused by every
// production default). The events live in an ordered log, like a real homeserver's stream: `/sync?since=s<n>` returns what came after position n, so a token
// the host did not move forward replays the same events. Never imported by production code.

import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A fake access token of Synapse's prefix, FAKE right after it. */
export const fakeMatrixToken = (): string => ['syt', 'FAKE', randomBytes(6).toString('hex'), 'EXAMPLE'].join('_');

export const MATRIX_BOT = '@vxbot:matrix.test';
export const MATRIX_ALICE = '@alice:matrix.test';
export const MATRIX_ROOM = '!room1abc:matrix.test';

interface LoggedEvent {
  position: number;
  room: string;
  event: Record<string, unknown>;
  /** An ephemeral event (a read receipt): not of the timeline. */
  ephemeral?: true;
}

export interface SentMessage {
  room: string;
  txn: string;
  eventId: string;
  body: string;
  content: Record<string, unknown>;
}

interface Room {
  members: string[];
  encrypted: boolean;
  /** `m.room.join_rules` `join_rule` (a direct room of the bot is `invite`). */
  joinRule: string;
  /** `m.room.history_visibility` `history_visibility`. */
  history: string;
}

const json = (response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void => {
  response.writeHead(status, { 'content-type': 'application/json', ...headers });
  response.end(JSON.stringify(body));
};

/** The fake homeserver: `FakeMatrixHomeserver.start()`, then `url`, `token`, `userId`; `stop()` at the end. */
export class FakeMatrixHomeserver {
  readonly token = fakeMatrixToken();
  userId = MATRIX_BOT;
  /** What `whoami` answers (default `userId`): another account makes the connector refuse the token (`ACCOUNT_MISMATCH`). */
  whoami: string | null = null;
  /** How many times `whoami` was asked. */
  whoamiCalls = 0;
  readonly rooms = new Map<string, Room>();
  readonly sent: SentMessage[] = [];
  /** The bot's reactions (`m.reaction` annotations), in order. */
  readonly reactions: Array<{ room: string; eventId: string; key: string }> = [];
  readonly joined: string[] = [];
  readonly left: Array<{ room: string; reason: string | null }> = [];
  /** The `since` of every `/sync` (null: the priming one), in order. */
  readonly syncs: Array<string | null> = [];
  /** Requests that carried the token anywhere but the `Authorization` header (must stay empty). */
  readonly tokenLeaks: string[] = [];
  /** Tokens older than this position are unknown (`400 M_UNKNOWN`): a homeserver that forgot them. */
  forgetBefore = 0;
  /** The next `/sync` answers with this status (once), and with it the failure. */
  failSyncWith: number | null = null;
  /** The access token is refused with `401 M_UNKNOWN_TOKEN` (every call). */
  refuseToken = false;
  /** Calls to `/sync` open at once (a second poller shows here). */
  maxConcurrentSyncs = 0;
  private openSyncs = 0;
  private readonly log: LoggedEvent[] = [];
  private readonly invites = new Map<string, Record<string, unknown>[]>();
  private readonly txns = new Map<string, string>();
  private counter = 0;
  private server: Server | null = null;
  url = '';

  static async start(): Promise<FakeMatrixHomeserver> {
    const homeserver = new FakeMatrixHomeserver();
    homeserver.server = createServer((request, response) => void homeserver.handle(request, response));
    await new Promise<void>((resolve) => homeserver.server?.listen(0, '127.0.0.1', resolve));
    homeserver.url = `http://127.0.0.1:${(homeserver.server?.address() as AddressInfo).port}`;
    return homeserver;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections?.();
    await new Promise<void>((resolve) => (this.server === null ? resolve() : void this.server.close(() => resolve())));
  }

  /** A direct room of the bot and `person` (the bot's own events come back in `/sync`, as on a real server). */
  directRoom(room: string, person: string, encrypted = false, access: { joinRule?: string; history?: string } = {}): void {
    this.rooms.set(room, { members: [this.userId, person], encrypted, joinRule: access.joinRule ?? 'invite', history: access.history ?? 'shared' });
  }

  /** A text message of `sender` in `room` (a reply to `replyTo` when given): the stream moves on, the next `/sync` carries it. Returns its event id. */
  say(room: string, sender: string, body: string, options: { replyTo?: string; msgtype?: string } = {}): string {
    const eventId = this.nextEventId();
    const content: Record<string, unknown> = { msgtype: options.msgtype ?? 'm.text', body, ...(options.replyTo === undefined ? {} : { 'm.relates_to': { 'm.in_reply_to': { event_id: options.replyTo } } }) };
    this.append(room, { type: 'm.room.message', event_id: eventId, sender, origin_server_ts: Date.now(), content });
    return eventId;
  }

  /** `user` read `room` up to `eventId`: the next `/sync` carries the receipt, among the ephemeral events. */
  read(room: string, user: string, eventId: string): void {
    this.log.push({ position: this.position + 1, room, ephemeral: true, event: { type: 'm.receipt', content: { [eventId]: { 'm.read': { [user]: { ts: Date.now() } } } } } });
  }

  /** The bot is invited to `room` by `inviter` (`is_direct` as the inviter says, an encryption state event when `encrypted`); until it joins or refuses, every `/sync` shows it. */
  invite(room: string, inviter: string, options: { direct?: boolean; encrypted?: boolean } = {}): void {
    const stripped: Record<string, unknown>[] = [{ type: 'm.room.member', state_key: this.userId, sender: inviter, content: { membership: 'invite', is_direct: options.direct !== false } }];
    if (options.encrypted) stripped.push({ type: 'm.room.encryption', state_key: '', sender: inviter, content: { algorithm: 'm.megolm.v1.aes-sha2' } });
    this.invites.set(room, stripped);
    this.append(room, null);
  }

  /** What was sent to `room`, in order. */
  sentTo(room: string): SentMessage[] {
    return this.sent.filter((message) => message.room === room);
  }

  /** The latest stream position (what the next priming `/sync` hands back as its token). */
  get position(): number {
    return this.log.length === 0 ? 0 : this.log[this.log.length - 1].position;
  }

  private nextEventId(): string {
    this.counter += 1;
    return `$event${String(this.counter).padStart(6, '0')}${randomBytes(4).toString('hex')}`;
  }

  private append(room: string, event: Record<string, unknown> | null): void {
    this.log.push({ position: this.position + 1, room, event: event ?? { type: 'm.room.member', state_key: this.userId, sender: this.userId, content: { membership: 'invite' } } });
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://fake');
    if (url.search.includes(this.token) || url.pathname.includes(this.token)) this.tokenLeaks.push(url.pathname);
    if (this.refuseToken || request.headers.authorization !== `Bearer ${this.token}`) return json(response, 401, { errcode: 'M_UNKNOWN_TOKEN', error: 'Unrecognised access token' });
    const body = await this.bodyOf(request);
    if (body.includes(this.token)) this.tokenLeaks.push(url.pathname);
    const path = url.pathname.replace('/_matrix/client/v3', '');
    if (path === '/account/whoami') {
      this.whoamiCalls += 1;
      return json(response, 200, { user_id: this.whoami ?? this.userId });
    }
    if (path === '/sync') return this.sync(url, response);
    const room = /^\/rooms\/([^/]+)\/(members|state\/m\.room\.encryption\/|state\/m\.room\.join_rules\/|state\/m\.room\.history_visibility\/|join|leave)$/.exec(path);
    if (room !== null) return this.roomCall(decodeURIComponent(room[1]), room[2], body, response);
    const send = /^\/rooms\/([^/]+)\/send\/m\.room\.message\/([^/]+)$/.exec(path);
    if (send !== null && request.method === 'PUT') return this.send(decodeURIComponent(send[1]), decodeURIComponent(send[2]), body, response);
    const react = /^\/rooms\/([^/]+)\/send\/m\.reaction\/([^/]+)$/.exec(path);
    if (react !== null && request.method === 'PUT') return this.react(decodeURIComponent(react[1]), body, response);
    return json(response, 404, { errcode: 'M_UNRECOGNIZED', error: 'Unrecognized request' });
  }

  private bodyOf(request: IncomingMessage): Promise<string> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
  }

  private async sync(url: URL, response: ServerResponse): Promise<void> {
    const since = url.searchParams.get('since');
    this.syncs.push(since);
    this.openSyncs += 1;
    this.maxConcurrentSyncs = Math.max(this.maxConcurrentSyncs, this.openSyncs);
    try {
      if (this.failSyncWith !== null) {
        const status = this.failSyncWith;
        this.failSyncWith = null;
        return json(response, status, { errcode: 'M_UNKNOWN', error: 'sync failed' });
      }
      const from = since === null ? null : Number(/^s(\d+)$/.exec(since)?.[1] ?? Number.NaN);
      if (from !== null && (Number.isNaN(from) || from < this.forgetBefore)) return json(response, 400, { errcode: 'M_UNKNOWN', error: 'Invalid stream token' });
      if (from !== null && this.position <= from) await new Promise((resolve) => setTimeout(resolve, 15));
      return json(response, 200, this.syncBody(from));
    } finally {
      this.openSyncs -= 1;
    }
  }

  private syncBody(from: number | null): Record<string, unknown> {
    const join: Record<string, { timeline: { events: unknown[] }; ephemeral: { events: unknown[] } }> = {};
    const fresh = from === null ? [] : this.log.filter((entry) => entry.position > from && this.invites.get(entry.room) === undefined);
    for (const entry of fresh) (join[entry.room] ??= { timeline: { events: [] }, ephemeral: { events: [] } })[entry.ephemeral ? 'ephemeral' : 'timeline'].events.push(entry.event);
    const invite = Object.fromEntries([...this.invites].map(([room, events]) => [room, { invite_state: { events } }]));
    return { next_batch: `s${this.position}`, rooms: { join, invite } };
  }

  private roomCall(room: string, call: string, body: string, response: ServerResponse): void {
    const known = this.rooms.get(room);
    if (call === 'join') {
      this.joined.push(room);
      this.invites.delete(room);
      return json(response, 200, { room_id: room });
    }
    if (call === 'leave') {
      this.left.push({ room, reason: (JSON.parse(body || '{}') as { reason?: string }).reason ?? null });
      this.invites.delete(room);
      this.rooms.delete(room);
      return json(response, 200, {});
    }
    if (known === undefined) return json(response, 403, { errcode: 'M_FORBIDDEN', error: 'Not in the room' });
    if (call === 'members') return json(response, 200, { chunk: known.members.map((member) => ({ type: 'm.room.member', state_key: member, content: { membership: 'join' } })) });
    if (call === 'state/m.room.join_rules/') return json(response, 200, { join_rule: known.joinRule });
    if (call === 'state/m.room.history_visibility/') return json(response, 200, { history_visibility: known.history });
    return known.encrypted ? json(response, 200, { algorithm: 'm.megolm.v1.aes-sha2' }) : json(response, 404, { errcode: 'M_NOT_FOUND', error: 'Not found' });
  }

  private react(room: string, body: string, response: ServerResponse): void {
    if (!this.rooms.get(room)?.members.includes(this.userId)) return json(response, 403, { errcode: 'M_FORBIDDEN', error: 'Not in the room' });
    const relates = (JSON.parse(body) as { 'm.relates_to': { event_id: string; key: string } })['m.relates_to'];
    this.reactions.push({ room, eventId: relates.event_id, key: relates.key });
    return json(response, 200, { event_id: this.nextEventId() });
  }

  private send(room: string, txn: string, body: string, response: ServerResponse): void {
    const known = this.rooms.get(room);
    if (known === undefined || !known.members.includes(this.userId)) return json(response, 403, { errcode: 'M_FORBIDDEN', error: 'Not in the room' });
    const replayed = this.txns.get(`${room}|${txn}`);
    if (replayed !== undefined) return json(response, 200, { event_id: replayed });
    const content = JSON.parse(body) as Record<string, unknown>;
    const eventId = this.nextEventId();
    this.txns.set(`${room}|${txn}`, eventId);
    this.sent.push({ room, txn, eventId, body: String(content.body ?? ''), content });
    this.append(room, { type: 'm.room.message', event_id: eventId, sender: this.userId, origin_server_ts: Date.now(), content });
    return json(response, 200, { event_id: eventId });
  }
}

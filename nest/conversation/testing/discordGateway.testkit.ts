/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Test helpers of the Discord channel (Gateway): a scripted Gateway in the process (the sockets the connector opens, sessions with numbered events, resume and replay), a fake
// REST API, builders of a direct message and of a button press. Synthetic ids (`100000000000000001`…), a FAKE bot token built at run time. Never imported by production code.

import { jest } from '@jest/globals';
import type { HttpClient, HttpRequest, HttpResponse } from '../core/connectors/core/cjs';
import { API_BASE, POLL_WAIT_MS, type GatewaySocket, type ServerChange, type VoicePresence } from '../core/connectors/discord/cjs';
import type { DiscordSalonsHost } from '../inbound/DiscordSalons';
import type { DiscordSocketFactory } from '../inbound/inboundOptions';

/** The application of the specs. */
export const DISCORD_APP = '100000000000000001';
/** The person of the specs, and her direct message with the bot. */
export const DISCORD_USER = '100000000000000002';
export const DISCORD_DM = '100000000000000003';
/** Her own server and one of its salons; the salon of a server that is somebody else's; the friend she invited in hers. */
export const DISCORD_SERVER = '100000000000000020';
export const DISCORD_SALON = '100000000000000021';
export const DISCORD_OTHER_SALON = '100000000000000031';
export const DISCORD_FRIEND = '100000000000000005';
export const DISCORD_VOICE_ROOM = '100000000000000022';
/** What the application's `flags` say when the text of the servers may be read, and the intent that asks for it. */
export const DISCORD_CONTENT_FLAG = 1 << 19;
const CONTENT_INTENT = 1 << 15;
/** Every session id of the fake Gateway starts with this: no trace may carry it. */
export const DISCORD_SESSION = 'FAKEsession0123456789';
export const DISCORD_INTERACTION_TOKEN = ['FAKEinteraction', 'token', '0123456789abcdefghijklmnopqrstuvwxyz'].join('-');

/** Where `READY` says to resume. */
export const RESUME_HOST = 'gateway-resume.discord.gg';
const AUTHOR = { id: DISCORD_USER, username: 'ana_example', global_name: 'Ana' };

/** A fake bot token of Discord's shape (`<base64url>.<6>.<27+>`), built at run time with FAKE in it (secret scanning). */
export function fakeDiscordToken(): string {
  return ['MTAwMDAwMDAwMDAwMDAwMDAx', 'FAKEab', `EXAMPLE${'x'.repeat(24)}`].join('.');
}

let minted = 0;
/** A fresh synthetic snowflake (messages, interactions). */
export function discordId(): string {
  minted += 1;
  return String(200_000_000_000_000_000n + BigInt(minted));
}

export interface DiscordEvent {
  t: string;
  d: Record<string, unknown>;
}

/** A direct message the person typed, as `MESSAGE_CREATE` carries it. */
export function discordDm(content: string, over: Record<string, unknown> = {}): DiscordEvent {
  return { t: 'MESSAGE_CREATE', d: { id: discordId(), channel_id: DISCORD_DM, channel_type: 1, type: 0, content, attachments: [], author: { ...AUTHOR }, ...over } };
}

/** What the bot itself posted comes back to it over the Gateway. */
export const discordOwnMessage = (content = 'the hub speaking'): DiscordEvent => discordDm(content, { author: { id: DISCORD_APP, username: 'hub', bot: true } });

/** A message written in a channel of a server, by the person unless `author` says another. */
export const discordSalonMessage = (content: string, over: Record<string, unknown> = {}): DiscordEvent =>
  discordDm(content, { channel_id: DISCORD_SALON, channel_type: 0, guild_id: DISCORD_SERVER, member: { roles: [] }, ...over });

export const discordAuthor = (id: string): Record<string, unknown> => ({ author: { id, username: 'zoe_example', global_name: 'Zoe' } });

/** A button of one of the bot's messages in a salon, pressed by `user`. */
export function discordSalonPress(customId: string, user = DISCORD_USER, salon = DISCORD_SALON): DiscordEvent {
  const { t, d } = discordPress(customId);
  const { user: _direct, ...rest } = d;
  return { t, d: { ...rest, context: 0, guild_id: DISCORD_SERVER, channel_id: salon, channel: { id: salon, type: 0 }, member: { user: { ...AUTHOR, id: user } } } };
}

/** The app's side of the salons: who each was opened for, and all it was told. */
export class FakeSalonsHost implements DiscordSalonsHost {
  readonly owners = new Map<string, number>([[DISCORD_SALON, 7], [DISCORD_OTHER_SALON, 8]]);
  readonly told: unknown[][] = [];
  /** How many times it was asked whose a channel is. */
  asked = 0;

  async ownerOf(_instance: string, salon: string): Promise<number | null> {
    this.asked += 1;
    return this.owners.get(salon) ?? null;
  }

  changed(instance: string, change: ServerChange): void {
    this.told.push(['changed', instance, change]);
  }

  reading(instance: string, state: { content: boolean }): void {
    this.told.push(['reading', instance, state]);
  }

  unread(instance: string, salon: string): void {
    this.told.push(['unread', instance, salon]);
  }
}

/** An app that hears voice too: its lines ask Discord for it. */
export class FakeVoiceSalonsHost extends FakeSalonsHost {
  voice(instance: string, presence: VoicePresence): void {
    this.told.push(['voice', instance, presence]);
  }
}

/** Somebody entering (or leaving, `null`) a voice channel of the person's server. */
export const discordVoiceState = (channel: string | null, user = DISCORD_USER): DiscordEvent => ({
  t: 'VOICE_STATE_UPDATE', d: { guild_id: DISCORD_SERVER, user_id: user, channel_id: channel, session_id: 'voice-session' },
});

/** A button of one of the bot's messages, pressed by the person in her direct message. */
export function discordPress(customId: string): DiscordEvent {
  return {
    t: 'INTERACTION_CREATE',
    d: {
      id: discordId(), application_id: DISCORD_APP, type: 3, version: 1, token: DISCORD_INTERACTION_TOKEN, context: 1,
      channel_id: DISCORD_DM, channel: { id: DISCORD_DM, type: 1 }, user: { ...AUTHOR }, message: { id: discordId() }, data: { component_type: 2, custom_id: customId },
    },
  };
}

interface SentFrame {
  op: number;
  d: Record<string, unknown>;
}

type Listener = (event: { readonly data?: unknown; readonly code?: number }) => void;

export class FakeDiscordSocket implements GatewaySocket {
  readonly sent: SentFrame[] = [];
  /** The code the connector closed with, null while the socket is open. */
  closedWith: number | null = null;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(
    readonly url: string,
    private readonly onSend: (socket: FakeDiscordSocket, frame: SentFrame) => void,
    private readonly onClose: () => void,
  ) {}

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(data: string): void {
    const frame = JSON.parse(data) as SentFrame;
    this.sent.push(frame);
    this.onSend(this, frame);
  }

  close(code?: number): void {
    if (this.closedWith !== null) return;
    this.closedWith = code ?? 1005;
    this.onClose();
  }

  frame(op: number, d: unknown = null, t: string | null = null, s: number | null = null): void {
    for (const listen of this.listeners.get('message') ?? []) listen({ data: JSON.stringify({ op, d, t, s }) });
  }

  /** Discord ends the connection. */
  drop(code: number): void {
    for (const listen of this.listeners.get('close') ?? []) listen({ code });
  }
}

interface Session {
  seq: number;
  events: Array<DiscordEvent & { s: number }>;
  socket: FakeDiscordSocket;
}

/**
 * Discord's side of the line. A socket says hello at once; `Identify` opens a session (`READY`, event 1), `Resume` replays what came after the given number and says `RESUMED`.
 * `push` numbers an event in the latest session and hands it to the socket holding it: one that is closed misses it, the next `Resume` gets it.
 */
export class FakeDiscordGateway implements DiscordSocketFactory {
  readonly sockets: FakeDiscordSocket[] = [];
  /** `open:<n>` and `close:<n>`, in the order they happened. */
  readonly journal: string[] = [];
  /** The application `READY` names (another one = the token of another bot). */
  applicationId = DISCORD_APP;
  /** When set, every handshake is answered by closing the connection with this code. */
  refuseWith: number | null = null;
  /** True: a session that asks for the text of the servers is refused (4014), whatever the application's flags said. */
  refuseContent = false;
  /** Hosts that no longer answer: a connection to one ends before any word. */
  readonly deadHosts = new Set<string>();
  private readonly sessions = new Map<string, Session>();
  private latest: Session | null = null;

  open(url: string): FakeDiscordSocket {
    const at = this.sockets.length;
    const socket = new FakeDiscordSocket(url, (from, frame) => this.received(from, frame), () => void this.journal.push(`close:${at}`));
    this.sockets.push(socket);
    this.journal.push(`open:${at}`);
    queueMicrotask(() => (this.deadHosts.has(new URL(url).hostname) ? socket.drop(1006) : socket.frame(10, { heartbeat_interval: 600_000 })));
    return socket;
  }

  push(...events: DiscordEvent[]): void {
    const session = this.latest;
    if (session === null) throw new Error('no session yet: poll once before pushing');
    for (const event of events) {
      const s = (session.seq += 1);
      session.events.push({ ...event, s });
      if (session.socket.closedWith === null) session.socket.frame(0, event.d, event.t, s);
    }
  }

  private received(socket: FakeDiscordSocket, frame: SentFrame): void {
    queueMicrotask(() => {
      if (frame.op === 1) return socket.frame(11);
      if (this.refuseWith !== null) return socket.drop(this.refuseWith);
      if (frame.op === 2 && this.refuseContent && (Number(frame.d.intents) & CONTENT_INTENT) !== 0) return socket.drop(4014);
      if (frame.op === 2) return this.identify(socket);
      if (frame.op === 6) return this.resume(socket, frame.d);
      return undefined;
    });
  }

  private identify(socket: FakeDiscordSocket): void {
    const id = `${DISCORD_SESSION}-${this.sessions.size + 1}`;
    const session: Session = { seq: 1, events: [], socket };
    this.sessions.set(id, session);
    this.latest = session;
    socket.frame(0, { session_id: id, resume_gateway_url: `wss://${RESUME_HOST}`, application: { id: this.applicationId }, user: { id: this.applicationId } }, 'READY', 1);
  }

  private resume(socket: FakeDiscordSocket, d: Record<string, unknown>): void {
    const session = this.sessions.get(String(d.session_id));
    if (session === undefined) return socket.frame(9, false);
    session.socket = socket;
    this.latest = session;
    for (const event of session.events.filter((one) => one.s > Number(d.seq))) socket.frame(0, event.d, event.t, event.s);
    socket.frame(0, {}, 'RESUMED', (session.seq += 1));
  }
}

/** An application as `/applications/@me` tells it to its bot. `owner` null: a team's. */
export interface FakeDiscordApplication {
  id: string;
  name: string;
  owner: { id: string; username: string } | null;
  botPublic: boolean;
  flags: number;
}

/** The token of an application's bot (`fakeDiscordToken` for `DISCORD_APP`); `nth`: another token of the same one. */
export const fakeDiscordTokenOf = (application: string, nth = 1): string => [Buffer.from(application).toString('base64url'), 'FAKEab', `EXAMPLE${String(nth).padStart(24, 'x')}`].join('.');

export interface DiscordRestCall {
  method: string;
  path: string;
  body: Record<string, unknown>;
  headers: Readonly<Record<string, string>>;
}

/** Discord's REST API: `/gateway/bot`, the direct message, messages and interaction callbacks. */
export class FakeDiscordRest implements HttpClient {
  readonly calls: DiscordRestCall[] = [];
  /** What `/gateway/bot` answers: its status, and the `Identify` calls left for the day. */
  gatewayStatus = 200;
  remaining = 900;
  /** The application's `flags`: the text of the servers may be read, unless a spec says otherwise. */
  flags = DISCORD_CONTENT_FLAG;
  /** The bots of several people: token → application. A token that is not here is `DISCORD_APP`'s, unless `knownOnly`. */
  readonly applications = new Map<string, FakeDiscordApplication>();
  /** True: a token that is not in `applications` opens nothing (401). */
  knownOnly = false;
  /** True: Discord refuses to change an application (« Message Content Intent » of a bot in a hundred servers). */
  refuseFlags = false;

  callsTo(path: string): DiscordRestCall[] {
    return this.calls.filter((call) => call.path.startsWith(path));
  }

  async request(request: HttpRequest): Promise<HttpResponse> {
    const path = request.url.replace(API_BASE, '');
    this.calls.push({ method: request.method, path, body: request.body === undefined ? {} : (JSON.parse(request.body) as Record<string, unknown>), headers: request.headers ?? {} });
    const answer = (status: number, body: unknown): HttpResponse => ({ status, body: JSON.stringify(body), headers: {} });
    if (path === '/gateway/bot') {
      if (this.gatewayStatus !== 200) return answer(this.gatewayStatus, { message: 'refused', code: 0 });
      return answer(200, { url: 'wss://gateway.discord.gg', shards: 1, session_start_limit: { total: 1000, remaining: this.remaining, reset_after: 1000, max_concurrency: 1 } });
    }
    const application = this.applications.get((request.headers?.authorization ?? '').replace(/^Bot /, ''));
    if (application === undefined && this.knownOnly) return answer(401, { message: '401: Unauthorized', code: 0 });
    if (path === '/users/@me') return answer(200, { id: application?.id ?? DISCORD_APP });
    if (path === '/applications/@me') return this.applicationAnswer(request, application, answer);
    if (path.startsWith('/interactions/')) return { status: 204, body: '', headers: {} };
    if (path === '/users/@me/channels') return answer(200, { id: DISCORD_DM, type: 1 });
    return answer(200, { id: discordId(), channel_id: DISCORD_DM });
  }

  private applicationAnswer(request: HttpRequest, application: FakeDiscordApplication | undefined, answer: (status: number, body: unknown) => HttpResponse): HttpResponse {
    if (application === undefined) return answer(200, { id: DISCORD_APP, flags: this.flags });
    if (request.method === 'PATCH' && this.refuseFlags) return answer(400, { message: 'Invalid Form Body', code: 50035 });
    if (request.method === 'PATCH') application.flags = Number((JSON.parse(request.body ?? '{}') as { flags?: number }).flags);
    const { id, name, owner, botPublic, flags } = application;
    return answer(200, { id, name, flags, bot_public: botPublic, owner: owner ?? { id: '100000000000000900', username: 'team' }, team: owner === null ? { id: '100000000000000900' } : null });
  }
}

const SHORT_WAIT_MS = 25;

export interface DiscordWaits {
  /** False: a poll waits its real 20 s (what a `stop()` or a replacement must cut). */
  short: boolean;
  /** How many 20 s timers were armed (a poll that waits, or a connection's deadline). */
  armed: number;
  restore(): void;
}

/**
 * A poll with nothing to read waits 25 ms instead of the connector's 20 s (the fleet gives no way to set it). A connection's deadline is as long and is shortened with it: the
 * fake Gateway answers a handshake in microtasks, always before any timer.
 */
export function discordWaits(): DiscordWaits {
  const real = globalThis.setTimeout;
  const waits: DiscordWaits = { short: true, armed: 0, restore: () => spy.mockRestore() };
  const spy = jest.spyOn(globalThis, 'setTimeout').mockImplementation(((handler: () => void, ms?: number) => {
    if (ms !== POLL_WAIT_MS) return real(handler, ms);
    waits.armed += 1;
    return real(handler, waits.short ? SHORT_WAIT_MS : ms);
  }) as unknown as typeof setTimeout);
  return waits;
}

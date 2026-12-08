/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Test helpers of the Signal channel (lot C9.6, EXPERIMENTAL): a FAKE `signal-cli daemon` in the process (no real daemon exists here: the module's specs and the
// app's e2e talk to this), shaped like the connector's own fixtures (`connectors/ts/signal/test/fixtures` of vx-conversation-core: fictional numbers `+1555000…`,
// UUIDs of the form `00000000-0000-4000-8000-0000000000NN`). One daemon = one account; every `connect()` is one connection, and — as signal-cli does — a notification
// is pushed to EVERY connected connection, so a connection that is never drained keeps a copy. `FakeSignalDaemon` is a `SignalTransportFactory` (the module's
// `inbound.signalTransport`). Never imported by production code.

import type { CallReply, CallRequest, DrainOptions, DrainResult, SignalTransport, SocketOptions, SocketTrust } from '../core/connectors/signal/cjs';
import type { SignalTransportFactory } from '../inbound/inboundOptions';

/** The dedicated account: its number and its ACI (what the hub keeps in its secret store). */
export const SIGNAL_ACCOUNT = '+15550000900';
export const SIGNAL_BOT_UUID = '00000000-0000-4000-8000-000000000900';
/** The host's label for the account: never a number. */
export const SIGNAL_INSTANCE = 'hub1';

/** A person of the specs: their ACI (the link's address), their number, a profile name they chose. */
export interface SignalPerson {
  uuid: string;
  number: string;
  name: string;
}
export const SIGNAL_ALICE: SignalPerson = { uuid: '00000000-0000-4000-8000-000000000101', number: '+15550000101', name: 'Alice Test' };
export const SIGNAL_BRUNO: SignalPerson = { uuid: '00000000-0000-4000-8000-000000000102', number: '+15550000102', name: 'Bruno Test' };
export const SIGNAL_MALLORY: SignalPerson = { uuid: '00000000-0000-4000-8000-000000000103', number: '+15550000103', name: 'Mallory Test' };

/** The `receive` notification line of a text from `from` sent at `timestamp` (ms), optionally a reply (quote) to `quote`'s message (its send time and author's ACI). */
export function signalReceive(from: SignalPerson, text: string, timestamp: number, extra: { quote?: { id: number; authorUuid: string; text?: string }; group?: boolean } = {}): string {
  const dataMessage: Record<string, unknown> = { timestamp, message: text, expiresInSeconds: 0, viewOnce: false };
  if (extra.quote !== undefined) dataMessage.quote = { id: extra.quote.id, author: SIGNAL_ACCOUNT, authorNumber: SIGNAL_ACCOUNT, authorUuid: extra.quote.authorUuid, text: extra.quote.text ?? 'quoted', attachments: [] };
  if (extra.group === true) dataMessage.groupInfo = { groupId: 'FAKEGROUP', type: 'DELIVER' };
  const envelope = { source: from.number, sourceNumber: from.number, sourceUuid: from.uuid, sourceName: from.name, sourceDevice: 1, timestamp, serverReceivedTimestamp: timestamp + 50, serverDeliveredTimestamp: timestamp + 60, dataMessage };
  return JSON.stringify({ jsonrpc: '2.0', method: 'receive', params: { envelope, account: SIGNAL_ACCOUNT } });
}

/** A delivery receipt, a typing indicator: what a daemon pushes all the time, ignored by the connector. */
export function signalReceipt(from: SignalPerson, timestamp: number): string {
  const envelope = { source: from.number, sourceNumber: from.number, sourceUuid: from.uuid, sourceDevice: 1, timestamp, receiptMessage: { when: timestamp, isDelivery: true, isRead: false, timestamps: [timestamp - 5] } };
  return JSON.stringify({ jsonrpc: '2.0', method: 'receive', params: { envelope, account: SIGNAL_ACCOUNT } });
}

/** One `send` request the daemon received. */
export interface SignalSend {
  /** The connection it came through (index in `FakeSignalDaemon.connections`). */
  connection: number;
  account: unknown;
  recipient: unknown;
  message: string;
  /** The send time the daemon answered. */
  timestamp: number;
  params: Record<string, unknown>;
}

/**
 * One connection of the fake daemon: the connector's `SignalTransport`. Its `close()` only ends the current line and the next `call` / `drain` RECONNECTS (`closed` turns false
 * again, `reconnects` counts it) — deliberately NOT like the reference transport, whose `close()` has been final since vx-conversation-core 8533766: this stands for a host's own
 * transport (the module accepts any `SignalTransportFactory`), so that « line closed » in the specs proves the module's `ClosableSignalTransport` wrapper and not the fake's
 * complaisance.
 */
export class FakeSignalConnection implements SignalTransport {
  closed = false;
  /** How many times a used-after-close line came back (the real transport silently reconnects). */
  reconnects = 0;
  readonly buffered: string[] = [];
  private waiters: Array<() => void> = [];

  /** Notifications this line refused to buffer (a `receives: false` line of the real transport drops and counts them). */
  dropped = 0;

  constructor(
    readonly index: number,
    private readonly daemon: FakeSignalDaemon,
    /** What the host opened the line with: its receive mode and whether it receives (`receives: false` = a send-only line). */
    readonly options: SocketOptions = {},
  ) {}

  /** Whether this line reads what the daemon pushes: every line does, but a `receives: false` one. */
  get receives(): boolean {
    return this.options.receives !== false;
  }

  /** True for a line that SUBSCRIBES (`subscribeReceive`) when it connects: a receiving line opened in `manual` mode. The daemon accepts the subscription in every `--receive-mode`. */
  get subscribes(): boolean {
    return this.options.receiveMode === 'manual' && this.receives;
  }

  /** The account a subscribing line named (`subscribeReceive { account }`), or undefined = subscribed to EVERY account of the daemon. */
  get subscribedAccount(): string | undefined {
    return this.options.subscribeAccount;
  }

  push(line: string): void {
    if (!this.receives) {
      this.dropped += 1;
      return;
    }
    this.buffered.push(line);
    for (const wake of this.waiters.splice(0)) wake();
  }

  /** True from the moment the daemon went away: the subscription is gone until the line reconnects. */
  lost = false;

  close(): void {
    this.closed = true;
    for (const wake of this.waiters.splice(0)) wake();
  }

  /** The daemon went away: the connection (and its subscription) is lost; the next use reconnects and subscribes again. */
  disconnect(): void {
    this.lost = true;
  }

  /** The real transport connects at the next use: a closed line used again is open again (unless the daemon is down). */
  private reopen(): boolean {
    if (this.daemon.down) return false;
    if (this.closed || this.lost) {
      if (this.closed) this.reconnects += 1;
      this.closed = false;
      this.lost = false;
      this.daemon.subscribed(this);
    }
    return true;
  }

  async call(request: CallRequest): Promise<CallReply> {
    if (!this.reopen()) return { ok: false, code: 'UNREACHABLE' };
    const line = this.daemon.answer(this, request);
    return line === null ? { ok: false, code: 'DISCONNECTED' } : { ok: true, line };
  }

  async drain(options: DrainOptions): Promise<DrainResult> {
    if (!this.reopen()) return { ok: false, code: 'UNREACHABLE' };
    if (this.buffered.length === 0 && options.waitMs > 0) await new Promise<void>((resolve) => void (this.waiters.push(resolve), setTimeout(resolve, 15).unref()));
    return { ok: true, lines: this.buffered.splice(0, Math.max(1, options.maxLines)), dropped: 0 };
  }
}

/** The fake daemon: connections, the sends it received, what it answers to a `send`. */
export class FakeSignalDaemon implements SignalTransportFactory {
  readonly connections: FakeSignalConnection[] = [];
  readonly endpoints: string[] = [];
  readonly trusts: SocketTrust[] = [];
  readonly sends: SignalSend[] = [];
  private unreachable = false;
  /**
   * True = unreachable (every call and drain). Going down also drops every connection's SUBSCRIPTION (a subscription vanishes with its connection: the real transport
   * subscribes again after it reconnects, which is what `reopen` models).
   */
  get down(): boolean {
    return this.unreachable;
  }

  set down(value: boolean) {
    if (value) for (const connection of this.connections) connection.disconnect();
    this.unreachable = value;
  }
  /**
   * The daemon's `--receive-mode`. `on-start` (signal-cli's own default) and `on-connection`: a notification is pushed, in the AUTOMATIC shape, to every open connection — and
   * a line that also SUBSCRIBED (a receiving line opened with `receiveMode: 'manual'`: the daemon accepts `subscribeReceive` in every mode) gets the same message AGAIN in the
   * WRAPPED shape (`params.subscription` + `params.result`). `manual`: only to the connections that subscribed, in the wrapped shape, and while none is open the daemon HOLDS
   * the notifications (Signal keeps them) and hands them to the next subscriber. The fake models a daemon of SEVERAL accounts: a subscription that named an account
   * (`subscribeAccount`) is pushed that account's notifications only; one that named none is pushed every account's.
   */
  receiveMode: 'on-start' | 'on-connection' | 'manual' = 'on-connection';
  /** Notifications held while no subscriber was connected (`manual` mode). */
  readonly held: string[] = [];
  /** What the daemon answers to the next `send`s (a JSON-RPC response line without its `id`, or null = never answers), by default a success. */
  reply: ((params: Record<string, unknown>) => Record<string, unknown> | null) | null = null;
  private nextTimestamp = 1_800_100_000_000;

  /** `options` carry the trust rules and the line's receive mode: the trust is recorded apart (`trusts`), every option on the connection (`options`). */
  connect(endpoint: string, options: SocketOptions = {}): FakeSignalConnection {
    this.endpoints.push(endpoint);
    this.trusts.push({ ...(options.trustedOwnerUid === undefined ? {} : { trustedOwnerUid: options.trustedOwnerUid }), ...(options.trustedGid === undefined ? {} : { trustedGid: options.trustedGid }) } satisfies SocketTrust);
    const connection = new FakeSignalConnection(this.connections.length, this, options);
    this.connections.push(connection);
    this.subscribed(connection);
    return connection;
  }

  /** The line (re)connected: in `manual` mode a subscribing line gets what the daemon held (the notifications its account covers). */
  subscribed(connection: FakeSignalConnection): void {
    if (this.receiveMode !== 'manual' || !connection.subscribes || this.held.length === 0) return;
    for (const line of this.held.splice(0)) this.handOver(connection, line);
  }

  /** Pushes a notification line: see `receiveMode` for who gets it, in which shape. */
  push(line: string): void {
    const subscribers = this.connections.filter((connection) => !connection.closed && !connection.lost && connection.subscribes && this.covers(connection, line));
    if (this.receiveMode === 'manual') {
      if (subscribers.length === 0) this.held.push(line);
      for (const connection of subscribers) this.handOver(connection, line);
      return;
    }
    for (const connection of this.connections) if (!connection.closed) connection.push(line);
    for (const connection of subscribers) this.handOver(connection, line);
  }

  /** Whether a subscription covers the notification's account (a subscription naming none covers every account). */
  private covers(connection: FakeSignalConnection, line: string): boolean {
    const wanted = connection.subscribedAccount;
    if (wanted === undefined) return true;
    const params = (JSON.parse(line) as { params?: { account?: unknown } }).params;
    return params?.account === wanted;
  }

  /** The WRAPPED shape of a subscription's notification: `params: { subscription, result: { envelope, account } }`. */
  private handOver(connection: FakeSignalConnection, line: string): void {
    const { envelope, account } = (JSON.parse(line) as { params: { envelope: unknown; account?: unknown } }).params;
    connection.push(JSON.stringify({ jsonrpc: '2.0', method: 'receive', params: { subscription: connection.index, result: { envelope, ...(account === undefined ? {} : { account }) } } }));
  }

  open(): FakeSignalConnection[] {
    return this.connections.filter((connection) => !connection.closed);
  }

  sendsTo(uuid: string): SignalSend[] {
    return this.sends.filter((send) => Array.isArray(send.recipient) && send.recipient.includes(uuid));
  }

  /** The line a `send` is answered with (`null`: the daemon never answers). */
  answer(connection: FakeSignalConnection, request: CallRequest): string | null {
    const params = request.params as Record<string, unknown>;
    if (request.method !== 'send') return JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} });
    const timestamp = this.nextTimestamp++;
    this.sends.push({ connection: connection.index, account: params.account, recipient: params.recipient, message: String(params.message), timestamp, params });
    const body = this.reply === null ? { result: { timestamp, results: [{ type: 'SUCCESS' }] } } : this.reply(params);
    return body === null ? null : JSON.stringify({ jsonrpc: '2.0', id: 1, ...body });
  }
}

/** The forms a phone number or an ACI can take in a stored or traced text: plain, digits only, upper case, no dashes, base64 at the three alignments, hex. */
export function signalValueForms(value: string): string[] {
  const digits = value.replace(/\D/g, '');
  const raw = [value, value.toUpperCase(), value.replace(/-/g, ''), value.replace(/-/g, '').toUpperCase()];
  if (value.startsWith('+')) raw.push(digits);
  const b64 = [0, 1, 2].map((pad) => Buffer.concat([Buffer.alloc(pad), Buffer.from(value)]).toString('base64').slice(4, -4));
  return [...raw, ...b64, Buffer.from(value).toString('hex')];
}

/** Whether `text` holds the value in any of its forms. */
export const signalLeaks = (text: string, value: string): boolean => signalValueForms(value).some((form) => form.length > 5 && text.includes(form));

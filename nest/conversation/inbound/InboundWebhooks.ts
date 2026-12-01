/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { httpAnswerOf, ingestWebhook, maskKnownSecrets, type HttpAnswer, type IngestResult, type IngestedUpdate, type WebhookRequest } from '../core/connectors/core/cjs';
import { ingestSlackWebhook, isSlackRoute, type SlackConnector } from '../core/connectors/slack/cjs';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { connectorTracerOf } from '../telegram/connectorTracer';
import { acceptsMethod, isInboundChannel, isInstanceOf, routeOf, traceChannel, type InboundChannel } from './inboundConstants';
import { HandshakeBudget } from './handshakeBudget';
import { InboundInstances, type InboundInstance } from './InboundInstances';
import { CONVERSATION_INBOUND_OPTIONS, type InboundRuntimeOptions } from './inboundOptions';
import { InboundUpdateRouter } from './InboundUpdateRouter';

/** One webhook call as the controller hands it over: the path's parts, the method, the headers and the EXACT bytes. */
export interface InboundCall {
  channel: string;
  instance: string;
  route?: string;
  method: string;
  headers: Readonly<Record<string, string | undefined>>;
  /** `req.rawBody`: the bytes the raw-only middleware kept (`RAW_ONLY_BODY_PATHS`), never parsed. */
  rawBody: unknown;
  /** `req.body`: must be EMPTY here — a body parsed before the signature check is a violation (the request is refused). */
  parsedBody: unknown;
  /** The decoded query string of a `GET` handshake (first value of each name, UNSIGNED): handed to the connector only for that call, never read here. */
  query?: Readonly<Record<string, string>>;
  /** A `GET` / `HEAD` whose headers announce a body (the controller never forwards it): refused, traced at info level (`BODY_ON_HANDSHAKE`). */
  bodyOnHandshake?: boolean;
}

/** What the controller writes back. */
export interface InboundAnswer {
  status: number;
  contentType: string;
  body: string;
}

/**
 * The answer of EVERY refused call — unknown channel, route or instance, no raw bytes, bad or missing signature, stale timestamp, too large, a body
 * that does not decode after a valid signature: the same status, type and body, so a caller learns nothing (not even whether an instance exists).
 */
export const REFUSED: InboundAnswer = Object.freeze({ status: 401, contentType: 'application/json', body: '{"code":"REFUSED"}' });
/** The answer when the instance's queue is full (the signature was valid: the sender retries later). */
export const BUSY: InboundAnswer = Object.freeze({ status: 503, contentType: 'application/json', body: '{"code":"BUSY"}' });
const EMPTY_OK: InboundAnswer = Object.freeze({ status: 200, contentType: 'text/plain', body: '' });

/** True when something already PARSED the body (a JSON or form parser ran before us): bytes and empty values are fine. */
function wasParsed(body: unknown): boolean {
  if (body === undefined || body === null || body instanceof Uint8Array) return false;
  if (typeof body === 'string') return body !== '';
  return typeof body !== 'object' || Object.keys(body as object).length > 0;
}

const bytesOf = (raw: unknown): Uint8Array | null => (raw instanceof Uint8Array ? raw : null);

/**
 * The webhook entry of the module (lots C9.1, C9.2, C9.3, RB3 a): a call is answered from its signature alone. Order, for every call:
 *  1. nothing was parsed before (`parsedBody` empty, else violation `READ_BEFORE_VERIFIED` and the refusal; a `GET` never forwards its body, one that carries
 *     a body is refused at info level, `BODY_ON_HANDSHAKE`);
 *  2. the channel, the route and the instance are known (the path only; else the refusal), and the method is one the channel takes (`POST`; `GET` only on a
 *     handshake channel, lot C9.5: WhatsApp's verification — unsigned, so limited per instance, and answered only when the CONNECTOR finds its verify token);
 *  3. the connector verifies the signature on the RAW bytes in constant time, then the freshness, and only then the body is decoded and parsed
 *     (`ingestWebhook` / `ingestSlackWebhook` of the framework: the route is the HOST's, never a header);
 *  4. the answer the channel expects comes back AT ONCE, worded before anything is queued (the instance's `answer` hook when it has one — Discord's interaction response within its 3 s,
 *     in the sender's language —, else `httpAnswerOf`: Slack's empty 200 within its 3 s, a handshake's challenge or `PONG`), the updates are queued per
 *     instance and handed to the router after the answer (`idle()` waits for them).
 * Traces: `conversation.channel.<channel>.refused` (codes), `.inbound` (one per update: ignored with the connector's code, handled, unhandled).
 */
@Injectable()
export class InboundWebhooks {
  private readonly queues = new Map<string, { tail: Promise<void>; size: number }>();
  private readonly handshakes: HandshakeBudget;

  constructor(
    private readonly instances: InboundInstances,
    private readonly router: InboundUpdateRouter,
    private readonly keys: ConversationKeyService,
    @Inject(CONVERSATION_INBOUND_OPTIONS) private readonly options: InboundRuntimeOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {
    this.handshakes = new HandshakeBudget(options.handshakePerMinute);
  }

  receive(call: InboundCall, now: number = Date.now()): InboundAnswer {
    const channel = isInboundChannel(call.channel) ? call.channel : null;
    if (wasParsed(call.parsedBody)) return this.refuse(channel ?? 'unknown', 'READ_BEFORE_VERIFIED', 'violation');
    if (channel === null) return this.refuse('unknown', 'UNKNOWN_CHANNEL');
    const route = routeOf(channel, call.route);
    const running = isInstanceOf(channel, call.instance) ? this.instances.get(channel, call.instance) : undefined;
    if (route === null || running === undefined) return this.refuse(channel, route === null ? 'UNKNOWN_ROUTE' : 'UNKNOWN_INSTANCE');
    const method = call.method.toUpperCase();
    if (!acceptsMethod(channel, method)) return this.refuse(channel, 'BAD_METHOD', 'info', running.instance);
    if (call.bodyOnHandshake === true) return this.refuse(channel, 'BODY_ON_HANDSHAKE', 'info', running.instance);
    const rawBody = bytesOf(call.rawBody);
    if (rawBody === null) return this.refuse(channel, 'NO_RAW_BODY');
    if (method === 'GET' && !this.handshakes.allow(`${channel}:${running.instance}`, now)) return this.refuse(channel, 'THROTTLED', 'info', running.instance);
    const request: WebhookRequest = { method, headers: lowerCased(call.headers), rawBody, endpoint: route, ...(method === 'GET' && call.query !== undefined ? { query: call.query } : {}) };
    const result = this.ingest(running, route, request, now);
    if (result.ok === false) return this.refuse(channel, result.code, result.code === 'CONNECTOR_GRANTED_TRUST' ? 'violation' : 'info', running.instance);
    if (result.updates.some((update) => update.type === 'handshake')) traceChannel(this.log, channel, 'inbound', 'ok', { code: 'HANDSHAKE', instance: running.instance });
    // The channel's answer is worded BEFORE anything is queued (RB3 C9.3 L2): a hook that throws must never leave updates queued behind a 500.
    const answer = this.answerOf(running, result.updates);
    if (!this.enqueue(running, route, result.updates, now)) {
      traceChannel(this.log, channel, 'refused', 'info', { code: 'BUSY', instance: running.instance });
      return BUSY;
    }
    return answer === undefined ? EMPTY_OK : { status: answer.status, contentType: answer.contentType ?? 'text/plain', body: answer.body ?? '' };
  }

  /**
   * What the channel expects back: the instance's own hook when it words one per call (Discord, lot C9.3), else what the updates carry (`httpAnswerOf`).
   * A hook that throws falls back to the default answer (violation `ANSWER_HOOK_FAILED`, the instance only): a verified request is never turned into a 500.
   */
  private answerOf(running: InboundInstance, updates: readonly IngestedUpdate[]): HttpAnswer | undefined {
    try {
      return running.answer?.(updates) ?? httpAnswerOf(updates);
    } catch {
      traceChannel(this.log, running.channel, 'inbound', 'violation', { code: 'ANSWER_HOOK_FAILED', instance: running.instance });
      return httpAnswerOf(updates);
    }
  }

  /** Resolves when every queued update has been handed to the router (specs, shutdown). */
  async idle(): Promise<void> {
    while ([...this.queues.values()].some((queue) => queue.size > 0)) {
      await Promise.all([...this.queues.values()].map((queue) => queue.tail));
    }
  }

  private ingest(running: InboundInstance, route: string, request: WebhookRequest, now: number): IngestResult {
    const options = { context: { t: now, refOf: this.keys.refHasher().forChannel(running.channel) }, tracer: connectorTracerOf(this.log), redactor: maskKnownSecrets };
    if (running.channel === 'slack') {
      if (!isSlackRoute(route)) return { ok: false, code: 'NOT_SUPPORTED' };
      return ingestSlackWebhook(running.connector as SlackConnector, request, { ...options, route });
    }
    return ingestWebhook(running.connector, request, options);
  }

  /** Queues the updates of one call behind the instance's earlier ones; false (nothing queued) when the queue is full. */
  private enqueue(running: InboundInstance, route: string, updates: readonly IngestedUpdate[], now: number): boolean {
    const work = updates.filter((update) => update.type !== 'handshake');
    for (const update of work) {
      if (update.type === 'ignored') traceChannel(this.log, running.channel, 'inbound', 'info', { code: `IGNORED_${update.code}`.slice(0, 64), instance: running.instance });
    }
    const handled = work.filter((update) => update.type !== 'ignored');
    if (handled.length === 0) return true;
    const key = `${running.channel}:${running.instance}`;
    const queue = this.queues.get(key) ?? { tail: Promise.resolve(), size: 0 };
    if (queue.size + handled.length > this.options.maxQueued) return false;
    queue.size += handled.length;
    const context = this.router.contextFor(running.channel, running.connector, route, now);
    queue.tail = queue.tail.then(async () => {
      for (const update of handled) {
        try {
          await this.router.dispatch(update, context);
        } catch {
          // The router isolates its handlers; a throw past it must not reject the tail (every later update of the instance would be skipped, the queue full).
          traceChannel(this.log, running.channel, 'inbound', 'violation', { code: 'DISPATCH_FAILED', instance: running.instance });
        } finally {
          queue.size -= 1;
        }
      }
    });
    this.queues.set(key, queue);
    return true;
  }

  private refuse(channel: InboundChannel | 'unknown', code: string, outcome: 'info' | 'violation' = 'info', instance?: string): InboundAnswer {
    traceChannel(this.log, channel, 'refused', outcome, { code, ...(instance === undefined ? {} : { instance }) });
    return REFUSED;
  }
}

function lowerCased(headers: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(headers)) out[name.toLowerCase()] = Array.isArray(value) ? String(value[0]) : value;
  return out;
}

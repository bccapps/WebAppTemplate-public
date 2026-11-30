/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import type { TraceRecord } from '../core/connectors/core/cjs';
import type { LogRecord, LogSink } from '../core/kits/nest';
import { vtrace } from '../../common/validation';
import type { ConversationLog, ConversationTraceOutcome } from '../ports';

type TraceFields = Record<string, string | number | boolean>;

/** Default log port: `vtrace` (dev and preprod; production writes nothing). */
@Injectable()
export class VtraceConversationLog implements ConversationLog {
  trace(check: string, outcome: ConversationTraceOutcome, fields?: TraceFields): void {
    vtrace(check, outcome, fields);
  }
}

/** The kit's own failures (`conv.kit.*` at `error` level) that are not the two named traces: reported with their tag suffix as `code`. */
const KIT_FAILURES = ['handler_failed', 'action_failed', 'ticket_write_failed', 'tick_failed', 'rounds_exceeded', 'lease_busy', 'clock_clamped'] as const;
export type KitFailureCode = (typeof KIT_FAILURES)[number];

export interface MappedTrace {
  check: string;
  outcome: ConversationTraceOutcome;
  fields: TraceFields;
}

function scalarFields(record: LogRecord): TraceFields {
  const out: TraceFields = {};
  for (const [key, value] of Object.entries(record.fields)) if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') out[key] = value;
  return out;
}

/**
 * A record of the core or of the kit as a validation trace. `conv.kit.core_rebuilt` is the poisoned core (`conversation.poisoned`),
 * `conv.kit.unhandled` an action nobody handles (`conversation.unhandled`): both `violation`. The other kit failures are
 * `conversation.kit` (`violation` at `error`, `info` at `warn`) with their `code`; every other record is `conversation.log` (`info`).
 * Fields are ids and numbers by construction (the kit's tracer drops anything else); `sanitizeTraceFields` is the safety net.
 */
export function traceOfLogRecord(record: LogRecord, conversationId: string): MappedTrace {
  const fields = { ...scalarFields(record), conversationId };
  if (record.tag === 'conv.kit.core_rebuilt') return { check: 'conversation.poisoned', outcome: 'violation', fields };
  if (record.tag === 'conv.kit.unhandled') return { check: 'conversation.unhandled', outcome: 'violation', fields };
  const failure = KIT_FAILURES.find((code) => record.tag === `conv.kit.${code}`);
  if (failure !== undefined) return { check: 'conversation.kit', outcome: record.level === 'error' ? 'violation' : 'info', fields: { ...fields, code: failure } };
  return { check: 'conversation.log', outcome: 'info', fields: { ...fields, tag: record.tag, level: record.level } };
}

/**
 * A trace of the connector framework (`conv.connector.*`: codes and ids only, by construction) as a validation trace: `conversation.connector`,
 * `violation` at `error` level (a delivery that could not even be recorded), `info` otherwise, the tag and level as fields.
 */
export function traceOfConnectorRecord(record: TraceRecord): MappedTrace {
  const fields: TraceFields = { ...record.fields, tag: record.tag, level: record.level };
  return { check: 'conversation.connector', outcome: record.level === 'error' ? 'violation' : 'info', fields };
}

/** The kit's `LogSink` on the log port: the core's relayed records and the kit's traces become validation traces. Never throws. */
export class ConversationLogSink implements LogSink {
  constructor(private readonly log: ConversationLog) {}

  write(record: LogRecord, conversationId: string): void {
    try {
      const { check, outcome, fields } = traceOfLogRecord(record, conversationId);
      this.log.trace(check, outcome, fields);
    } catch {
      // A trace must never fail a cycle.
    }
  }
}

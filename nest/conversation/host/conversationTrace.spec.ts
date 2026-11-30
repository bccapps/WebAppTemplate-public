/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { LogRecord } from '../core/kits/nest';
import * as validation from '../../common/validation';
import { MemoryLog } from '../testing/conversationHarness';
import { ConversationLogSink, traceOfConnectorRecord, traceOfLogRecord, VtraceConversationLog } from './conversationTrace';

const record = (tag: string, level: LogRecord['level'] = 'info', fields: LogRecord['fields'] = {}): LogRecord => ({ tag, level, fields });

afterEach(() => jest.restoreAllMocks());

describe('traceOfLogRecord', () => {
  it('maps the poisoned core and an unhandled action to violations of their own check', () => {
    expect(traceOfLogRecord(record('conv.kit.core_rebuilt', 'error'), 'q:a:1')).toMatchObject({ check: 'conversation.poisoned', outcome: 'violation', fields: { conversationId: 'q:a:1' } });
    expect(traceOfLogRecord(record('conv.kit.unhandled', 'warn', { action: 'applyAnswer' }), 'c')).toMatchObject({ check: 'conversation.unhandled', outcome: 'violation', fields: { action: 'applyAnswer' } });
  });

  it('maps the other kit failures to conversation.kit with their code (violation at error, info at warn) and any other record to conversation.log', () => {
    expect(traceOfLogRecord(record('conv.kit.handler_failed', 'error'), 'c')).toMatchObject({ check: 'conversation.kit', outcome: 'violation', fields: { code: 'handler_failed' } });
    expect(traceOfLogRecord(record('conv.kit.lease_busy', 'warn'), 'c')).toMatchObject({ check: 'conversation.kit', outcome: 'info', fields: { code: 'lease_busy' } });
    expect(traceOfLogRecord(record('conv.ticket.opened', 'info', { n: 1, ok: true, skip: undefined }), 'c')).toEqual({ check: 'conversation.log', outcome: 'info', fields: { n: 1, ok: true, conversationId: 'c', tag: 'conv.ticket.opened', level: 'info' } });
  });
});

describe('traceOfConnectorRecord', () => {
  it('is conversation.connector, a violation only at error level, tag and level as fields', () => {
    expect(traceOfConnectorRecord({ tag: 'conv.connector.delivered', level: 'info', fields: { channel: 'telegram', status: 'sent' } })).toEqual({ check: 'conversation.connector', outcome: 'info', fields: { channel: 'telegram', status: 'sent', tag: 'conv.connector.delivered', level: 'info' } });
    expect(traceOfConnectorRecord({ tag: 'conv.connector.record_failed', level: 'error', fields: {} }).outcome).toBe('violation');
  });
});

describe('sinks', () => {
  it('ConversationLogSink forwards to the log port and never throws, whatever the port does', () => {
    const log = new MemoryLog();
    new ConversationLogSink(log).write(record('conv.kit.unhandled', 'warn'), 'c1');
    expect(log.records).toMatchObject([{ check: 'conversation.unhandled', outcome: 'violation' }]);
    expect(() => new ConversationLogSink({ trace: () => { throw new Error('sink down'); } }).write(record('x'), 'c')).not.toThrow();
  });

  it('VtraceConversationLog is vtrace', () => {
    const spy = jest.spyOn(validation, 'vtrace').mockImplementation(() => undefined);
    new VtraceConversationLog().trace('conversation.delivery', 'ok', { channel: 'test' });
    expect(spy).toHaveBeenCalledWith('conversation.delivery', 'ok', { channel: 'test' });
  });
});

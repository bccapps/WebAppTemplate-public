/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The registry `validation/checks.json` and the traces the module emits: every trace is declared, every declared trace is emitted, and the
// fields a trace carries survive the sanitizer (a field a check does not declare is dropped by `vtrace`, silently).
import { afterAll, describe, expect, it } from '@jest/globals';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { configureValidationTrace } from '../../common/validation';

interface Check {
  id: string;
  module: string;
  severity: string;
  expect: { traces: string[] };
  mustNotHappen?: string[];
  fields?: Record<string, unknown>;
}

const root = join(__dirname, '..');
const registry = JSON.parse(readFileSync(join(__dirname, 'checks.json'), 'utf8')) as { checks: Check[] };

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'core' || name === 'testing' || name === 'node_modules') return [];
    return statSync(path).isDirectory() ? sources(path) : /\.ts$/.test(name) && !/\.(spec|testkit)\.ts$/.test(name) ? [path] : [];
  });
}

/** Trace names written in the module's code: `trace('<name>'` and the names the mappers return (`check: '<name>'`). */
function emitted(): Set<string> {
  const names = new Set<string>();
  for (const file of sources(root)) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/(?:trace\(|check: )'(conversation\.[a-z.-]+)'/g)) names.add(match[1]);
  }
  return names;
}

afterAll(() => configureValidationTrace({ env: {} }));

describe('validation registry (checks.json)', () => {
  it('has unique ids prefixed by the module, a severity, and every check declares its fields', () => {
    const ids = registry.checks.map((check) => check.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const check of registry.checks) {
      expect(check.module).toBe('conversation');
      expect(check.id.startsWith('conversation.')).toBe(true);
      expect(check.id).toMatch(/^[a-z0-9.-]+$/); // ASCII only: `validation-report.mjs --check-registry` refuses an accented id
      expect(['critical', 'high', 'medium', 'low']).toContain(check.severity);
      expect(check.fields).toBeDefined();
    }
  });

  it('declares every trace the module emits, and emits every trace it declares', () => {
    const declared = new Set(registry.checks.flatMap((check) => check.expect.traces));
    expect([...emitted()].sort()).toEqual([...declared].sort());
    for (const check of registry.checks) for (const name of check.mustNotHappen ?? []) expect(declared.has(name.split(':')[0])).toBe(true);
  });

  it('keeps the fields the code passes (a declared field survives the sanitizer, an id is fingerprinted, an undeclared one is dropped)', () => {
    const lines: Array<Record<string, unknown>> = [];
    configureValidationTrace({ env: { APP_ENV: 'dev', VALIDATION_TRACE: 'on' }, sink: { write: (line: string) => { lines.push(JSON.parse(line)); return true; } }, log: () => undefined, checkRoots: [dirname(root)] });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { vtrace } = require('../../common/validation') as typeof import('../../common/validation');
    vtrace('conversation.delivery', 'violation', { channel: 'telegram', deliveryKey: 't:ticket-1', edit: false, code: 'DUPLICATE_SENT', status: 'sent', undeclared: 'x' });
    vtrace('conversation.core.loaded', 'ok', { version: '0.1.0+41f2fb1', coreApi: 1, schema: '1.5.0' });
    vtrace('conversation.secret.refused', 'info', { code: 'NOT_FOUND', scope: 'user', kind: 'telegram.botToken', ref: 'must-be-dropped' });
    vtrace('conversation.purge', 'ok', { conversations: 1, tickets: 2, deliveries: 3, handles: 4 });
    vtrace('conversation.poisoned', 'violation', { conversationId: 'q:agenthub:abc' });
    expect(lines).toHaveLength(5);
    const fields = lines.map((line) => line.fields as Record<string, unknown>);
    expect(fields[0]).toMatchObject({ channel: 'telegram', edit: false, code: 'DUPLICATE_SENT', status: 'sent' });
    expect(fields[0]).not.toHaveProperty('undeclared');
    expect(fields[0].deliveryKey).not.toBe('t:ticket-1');
    expect(fields[1]).toMatchObject({ version: '0.1.0+41f2fb1', coreApi: 1, schema: '1.5.0' });
    expect(fields[2]).toEqual(expect.objectContaining({ code: 'NOT_FOUND', scope: 'user', kind: 'telegram.botToken' }));
    expect(fields[2]).not.toHaveProperty('ref');
    expect(fields[3]).toMatchObject({ conversations: 1, tickets: 2, deliveries: 3, handles: 4 });
    expect(fields[4].conversationId).not.toBe('q:agenthub:abc');
  });

  it('keeps the fields of the tickets, erasure and index traces (the ticket id is fingerprinted, the proof never appears, an undeclared field is dropped)', () => {
    const lines: Array<Record<string, unknown>> = [];
    configureValidationTrace({ env: { APP_ENV: 'dev', VALIDATION_TRACE: 'on' }, sink: { write: (line: string) => { lines.push(JSON.parse(line)); return true; } }, log: () => undefined, checkRoots: [dirname(root)] });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { vtrace } = require('../../common/validation') as typeof import('../../common/validation');
    vtrace('conversation.ticket.answer', 'info', { conversationId: 'q:agenthub:abc', ticketId: 'ticket-42', via: 'inapp', stepUp: true, code: 'ALREADY_ANSWERED', proof: 'must-be-dropped' });
    vtrace('conversation.ticket.stepup', 'info', { conversationId: 'q:agenthub:abc', ticketId: 'ticket-42', state: 'refused', code: 'WRONG_TICKET' });
    vtrace('conversation.erasure', 'ok', { conversations: 2, tickets: 3, shared: 1, links: 3, revoked: 2 });
    vtrace('conversation.erasure', 'violation', { code: 'ERASURE_INCOMPLETE', remaining: 4, conversations: 1 });
    vtrace('conversation.registry', 'info', { code: 'ACCOUNT_INACTIVE' });
    vtrace('conversation.unindexed', 'violation', { count: 2 });
    vtrace('conversation.purge', 'ok', { conversations: 1, tickets: 2, deliveries: 3, handles: 4, messageRefs: 9, expiredLinks: 10, idle: 5, orphanTickets: 6, unindexed: 7, unregisteredRecipients: 8 });
    vtrace('conversation.recipients.unregistered', 'violation', { count: 3 });
    expect(lines).toHaveLength(8);
    const fields = lines.map((line) => line.fields as Record<string, unknown>);
    expect(fields[0]).toMatchObject({ via: 'inapp', stepUp: true, code: 'ALREADY_ANSWERED' });
    expect(fields[0].ticketId).not.toBe('ticket-42');
    expect(fields[0].conversationId).not.toBe('q:agenthub:abc');
    expect(fields[0]).not.toHaveProperty('proof');
    expect(fields[1]).toMatchObject({ state: 'refused', code: 'WRONG_TICKET' });
    expect(fields[2]).toEqual({ conversations: 2, tickets: 3, shared: 1, links: 3, revoked: 2 });
    expect(fields[3]).toEqual({ code: 'ERASURE_INCOMPLETE', remaining: 4, conversations: 1 });
    expect(fields[4]).toEqual({ code: 'ACCOUNT_INACTIVE' });
    expect(fields[5]).toEqual({ count: 2 });
    expect(fields[6]).toMatchObject({ messageRefs: 9, expiredLinks: 10, idle: 5, orphanTickets: 6, unindexed: 7, unregisteredRecipients: 8 });
    expect(fields[7]).toEqual({ count: 3 });
  });
});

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

/**
 * `traceChannel` (`inbound/inboundConstants.ts`) builds `conversation.channel.<channel>.<kind>` at run time: the names its call sites can write (`refused`
 * for any path, `inbound` for the two channels, `delivered` for Slack, the only channel `ConversationChannelDeliveries` sends on, `peer` for the three channels whose sends are refused on the peer: `ConversationLinkRefusals`).
 */
const CHANNEL_TRACES = ['discord.delivered', 'discord.inbound', 'discord.refused', 'email.inbound', 'email.refused', 'matrix.delivered', 'matrix.inbound', 'matrix.peer', 'matrix.refused', 'signal.delivered', 'signal.inbound', 'signal.peer', 'signal.refused', 'slack.delivered', 'slack.inbound', 'slack.refused', 'unknown.refused', 'whatsapp.delivered', 'whatsapp.inbound', 'whatsapp.peer', 'whatsapp.refused'].map((name) => `conversation.channel.${name}`);

/** Trace names written in the module's code: `trace('<name>'`, the names the mappers return (`check: '<name>'`) and those of `traceChannel(`. */
function emitted(): Set<string> {
  const names = new Set<string>();
  for (const file of sources(root)) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/(?:trace\(|check: )'(conversation\.[a-z.-]+)'/g)) names.add(match[1]);
    if (/traceChannel\(this\.log, /.test(text)) CHANNEL_TRACES.forEach((name) => names.add(name));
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

  it('keeps the fields of the refused-link traces (the code and the refusal verbatim, an identifier of the link or the person dropped)', () => {
    const lines: Array<Record<string, unknown>> = [];
    configureValidationTrace({ env: { APP_ENV: 'dev', VALIDATION_TRACE: 'on' }, sink: { write: (line: string) => { lines.push(JSON.parse(line)); return true; } }, log: () => undefined, checkRoots: [dirname(root)] });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { vtrace } = require('../../common/validation') as typeof import('../../common/validation');
    vtrace('conversation.channel.matrix.peer', 'info', { code: 'NOTICE_REQUESTED', refusal: 'PEER_MISMATCH', address: '!room:example.org', linkId: 'link-1' });
    vtrace('conversation.channel.signal.peer', 'violation', { code: 'NOTICE_FAILED', refusal: 'PEER_UNVERIFIED' });
    expect(lines).toHaveLength(2);
    const fields = lines.map((line) => line.fields as Record<string, unknown>);
    expect(fields[0]).toEqual({ code: 'NOTICE_REQUESTED', refusal: 'PEER_MISMATCH', _droppedFields: 2 });
    expect(JSON.stringify(fields[0])).not.toMatch(/room|link-1/);
    expect(fields[1]).toEqual({ code: 'NOTICE_FAILED', refusal: 'PEER_UNVERIFIED' });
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

  it('keeps the fields of the notification traces: ids fingerprinted, codes and enumerations verbatim, no address, endpoint or key, an undeclared field dropped', () => {
    const lines: Array<Record<string, unknown>> = [];
    configureValidationTrace({ env: { APP_ENV: 'dev', VALIDATION_TRACE: 'on' }, sink: { write: (line: string) => { lines.push(JSON.parse(line)); return true; } }, log: () => undefined, checkRoots: [dirname(root)] });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { vtrace } = require('../../common/validation') as typeof import('../../common/validation');
    vtrace('conversation.notify.plan', 'ok', { noticeId: 'abc-123', category: 'security', priority: 'critical', inbox: 'stored', sent: 2, skipped: 1, address: 'a@b.c' });
    vtrace('conversation.notify.plan', 'violation', { reason: 'NOTIFY_FAILED', category: 'info' });
    vtrace('conversation.notify.delivery', 'info', { noticeId: 'abc-123', kind: 'webpush', category: 'approval', priority: 'normal', status: 'skipped', reason: 'QUIET_HOURS' });
    vtrace('conversation.notify.refused', 'info', { reason: 'INACTIVE_RECIPIENT' });
    vtrace('conversation.notify.muted', 'violation', { kind: 'email', category: 'security' });
    vtrace('conversation.notify.webpush', 'ok', { action: 'unsubscribed', removed: 1, endpoint: 'https://fcm.googleapis.com/x' });
    vtrace('conversation.secret.refused', 'info', { code: 'NOT_FOUND', scope: 'user', kind: 'webhook.signingKey', ref: 'must-be-dropped' });
    vtrace('conversation.notify.prefs', 'ok', { quiet: true, timezone: false, bypass: false });
    vtrace('conversation.notify.inbox', 'ok', { action: 'read', category: 'info' });
    vtrace('conversation.notify.migration', 'violation', { what: 'webpush', source: 4, copied: 1, present: 1, skipped: 1, conflicts: 0 });
    vtrace('conversation.notify.purge', 'ok', { notices: 3 });
    vtrace('conversation.notify.cap-overridden', 'info', { kind: 'email', category: 'security', address: 'a@b.c' });
    vtrace('conversation.notify.webpush', 'info', { action: 'move-refused', endpoint: 'https://fcm.googleapis.com/x' });
    expect(lines).toHaveLength(13);
    const fields = lines.map((line) => line.fields as Record<string, unknown>);
    expect(fields[0]).toMatchObject({ category: 'security', priority: 'critical', inbox: 'stored', sent: 2, skipped: 1 });
    expect(fields[0].noticeId).not.toBe('abc-123');
    expect(fields[0]).not.toHaveProperty('address');
    expect(fields[1]).toEqual({ reason: 'NOTIFY_FAILED', category: 'info' });
    expect(fields[2]).toMatchObject({ kind: 'webpush', category: 'approval', status: 'skipped', reason: 'QUIET_HOURS' });
    expect(fields[3]).toEqual({ reason: 'INACTIVE_RECIPIENT' });
    expect(fields[4]).toEqual({ kind: 'email', category: 'security' });
    expect(fields[5]).toMatchObject({ action: 'unsubscribed', removed: 1 });
    expect(fields[5]).not.toHaveProperty('endpoint');
    expect(fields[6]).toMatchObject({ code: 'NOT_FOUND', scope: 'user', kind: 'webhook.signingKey' });
    expect(fields[6]).not.toHaveProperty('ref');
    expect(fields[7]).toEqual({ quiet: true, timezone: false, bypass: false });
    expect(fields[8]).toEqual({ action: 'read', category: 'info' });
    expect(fields[9]).toEqual({ what: 'webpush', source: 4, copied: 1, present: 1, skipped: 1, conflicts: 0 });
    expect(fields[10]).toEqual({ notices: 3 });
    expect(fields[11]).toMatchObject({ kind: 'email', category: 'security' });
    expect(fields[11]).not.toHaveProperty('address');
    expect(fields[12]).toMatchObject({ action: 'move-refused' });
    expect(fields[12]).not.toHaveProperty('endpoint');
  });
});

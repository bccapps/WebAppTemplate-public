/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The registry `checks.notify.json` (to merge into `validation/checks.json`) and the traces the notification lot emits: every trace of `notify/` is declared (here or in the
// module's own registry), every trace declared here is emitted, and the fields the code passes survive the sanitizer (an address, an endpoint, a key never appear).
import { afterAll, describe, expect, it } from '@jest/globals';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configureValidationTrace } from '../../../common/validation';

interface Check {
  id: string;
  module: string;
  severity: string;
  expect: { traces: string[] };
  mustNotHappen?: string[];
  fields?: Record<string, unknown>;
}

const root = join(__dirname, '..');
const notify = JSON.parse(readFileSync(join(__dirname, 'checks.notify.json'), 'utf8')) as { checks: Check[] };
const module_ = JSON.parse(readFileSync(join(root, '..', 'validation', 'checks.json'), 'utf8')) as { checks: Check[] };

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'testing' || name === 'node_modules') return [];
    return statSync(path).isDirectory() ? sources(path) : /\.ts$/.test(name) && !/\.(spec|testkit)\.ts$/.test(name) ? [path] : [];
  });
}

function emitted(): Set<string> {
  const names = new Set<string>();
  for (const file of sources(root)) for (const match of readFileSync(file, 'utf8').matchAll(/(?:trace\(|check: )'(conversation\.[a-z.-]+)'/g)) names.add(match[1]);
  return names;
}

// The trace registry reads `<root>/<module>/validation/checks.json`: the notification registry is staged there as it will be once merged into the module's file.
const staged = mkdtempSync(join(tmpdir(), 'c5a-checks-'));
mkdirSync(join(staged, 'conversation', 'validation'), { recursive: true });
copyFileSync(join(__dirname, 'checks.notify.json'), join(staged, 'conversation', 'validation', 'checks.json'));

afterAll(() => {
  configureValidationTrace({ env: {} });
  rmSync(staged, { recursive: true, force: true });
});

describe('validation registry of the notification lot (checks.notify.json)', () => {
  it('has unique ids prefixed by the module (also against the module\'s own registry), a severity, and every check declares its fields', () => {
    const ids = [...notify.checks, ...module_.checks].map((check) => check.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const check of notify.checks) {
      expect(check.module).toBe('conversation');
      expect(check.id).toMatch(/^conversation\.notify\.[a-z0-9.-]+$/);
      expect(['critical', 'high', 'medium', 'low']).toContain(check.severity);
      expect(check.fields).toBeDefined();
    }
  });

  it('declares every trace the lot emits, and emits every trace it declares', () => {
    const own = new Set(notify.checks.flatMap((check) => check.expect.traces));
    const known = new Set([...own, ...module_.checks.flatMap((check) => check.expect.traces)]);
    expect([...emitted()].filter((name) => !known.has(name))).toEqual([]);
    expect([...own].filter((name) => !emitted().has(name))).toEqual([]);
    for (const check of notify.checks) for (const name of check.mustNotHappen ?? []) expect(own.has(name.split(':')[0])).toBe(true);
  });

  it('keeps the fields the code passes: ids fingerprinted, codes and enumerations verbatim, no address or key, an undeclared field dropped', () => {
    const lines: Array<Record<string, unknown>> = [];
    configureValidationTrace({ env: { APP_ENV: 'dev', VALIDATION_TRACE: 'on' }, sink: { write: (line: string) => { lines.push(JSON.parse(line)); return true; } }, log: () => undefined, checkRoots: [staged] });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { vtrace } = require('../../../common/validation') as typeof import('../../../common/validation');
    vtrace('conversation.notify.plan', 'ok', { noticeId: 'abc-123', category: 'security', priority: 'critical', inbox: 'stored', sent: 2, skipped: 1, address: 'a@b.c' });
    vtrace('conversation.notify.plan', 'violation', { reason: 'NOTIFY_FAILED', category: 'info' });
    vtrace('conversation.notify.delivery', 'info', { noticeId: 'abc-123', kind: 'webpush', category: 'approval', priority: 'normal', status: 'skipped', reason: 'QUIET_HOURS' });
    vtrace('conversation.notify.refused', 'info', { reason: 'INACTIVE_RECIPIENT' });
    vtrace('conversation.notify.muted', 'violation', { kind: 'email', category: 'security' });
    vtrace('conversation.notify.webpush', 'ok', { action: 'unsubscribed', removed: 1, endpoint: 'https://fcm.googleapis.com/x' });
    vtrace('conversation.notify.secret', 'info', { code: 'NOT_FOUND', scope: 'user', kind: 'webhook.signingKey', ref: 'must-be-dropped' });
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
    expect(fields[11]).toEqual({ kind: 'email', category: 'security' });
    expect(fields[12]).toEqual({ action: 'move-refused' });
  });
});

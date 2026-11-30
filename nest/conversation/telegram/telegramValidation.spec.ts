/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The Telegram checks of the registry (`validation/checks.json`, the `conversation.telegram.*` ids): the poll codes the fleet reports are the enumeration the
// registry keeps, and the fields the lot's code passes survive the sanitizer. Ids, emitted/declared traces: `validation/checks.spec.ts` (the whole module).
import { afterAll, describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { configureValidationTrace } from '../../common/validation';
import { POLL_CODES } from './TelegramFleet';

interface Check {
  id: string;
  fields?: Record<string, unknown>;
}

const root = join(__dirname, '..');
const registry = JSON.parse(readFileSync(join(root, 'validation', 'checks.json'), 'utf8')) as { checks: Check[] };

afterAll(() => configureValidationTrace({ env: {} }));

describe('Telegram lot — validation registry', () => {
  it('the poll codes the fleet reports are exactly the enumeration the registry keeps (an undeclared word would be dropped, a token word redacted)', () => {
    const poll = registry.checks.find((check) => check.id === 'conversation.telegram.poll-single');
    expect([...POLL_CODES].sort()).toEqual([...((poll?.fields as { code: string[] }).code)].sort());
  });

  it('keeps the fields the code passes (a declared field survives the sanitizer, an id is fingerprinted, an undeclared one is dropped)', () => {
    try {
      const lines: Array<Record<string, unknown>> = [];
      configureValidationTrace({ env: { APP_ENV: 'dev', VALIDATION_TRACE: 'on' }, sink: { write: (line: string) => { lines.push(JSON.parse(line)); return true; } }, log: () => undefined, checkRoots: [dirname(root)] });
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { vtrace } = require('../../common/validation') as typeof import('../../common/validation');
      vtrace('conversation.connector.poll', 'ok', { instance: '424242', scope: 'operator', updates: 3, handled: 2, unhandled: 1, failed: 0, ignored: 0, skipped: 0, secret: 'dropped' });
      vtrace('conversation.connector.poll', 'info', { instance: '424242', scope: 'user', code: 'TOKEN_INVALID', failures: 2 });
      vtrace('conversation.telegram.bot', 'ok', { instance: '424242', scope: 'operator', code: 'ADDED' });
      vtrace('conversation.telegram.update', 'violation', { instance: '424242', code: 'HANDLER_FAILED' });
      vtrace('conversation.link', 'ok', { code: 'LINKED', instance: '424242', throttled: false, linkId: 'f81d4fae-7dec-11d0-a765-00a0c91e6bf6' });
      vtrace('conversation.press', 'info', { instance: '424242', code: 'BAD_MAC' });
      vtrace('conversation.telegram.migration', 'ok', { kind: 'links', source: 5, copied: 2, present: 1, skipped: 2, declined: 1, conflicts: 0 });
      expect(lines).toHaveLength(7);
      const fields = lines.map((line) => line.fields as Record<string, unknown>);
      expect(fields[0]).toMatchObject({ instance: '424242', scope: 'operator', updates: 3, handled: 2, unhandled: 1 });
      expect(fields[0]).not.toHaveProperty('secret');
      expect(fields[1]).toMatchObject({ code: 'TOKEN_INVALID', failures: 2 });
      expect(fields[2]).toMatchObject({ code: 'ADDED', scope: 'operator' });
      expect(fields[3]).toMatchObject({ code: 'HANDLER_FAILED' });
      expect(fields[4].linkId).not.toBe('f81d4fae-7dec-11d0-a765-00a0c91e6bf6');
      expect(fields[4]).toMatchObject({ code: 'LINKED', instance: '424242', throttled: false });
      expect(fields[5]).toMatchObject({ code: 'BAD_MAC' });
      expect(fields[6]).toMatchObject({ kind: 'links', source: 5, copied: 2, present: 1, skipped: 2, declined: 1 });
    } finally {
      configureValidationTrace({ env: {} });
    }
  });
});

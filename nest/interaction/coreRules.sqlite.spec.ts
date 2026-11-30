/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * The module's own suites on SQLite (conformance, hardening, gate, review, reopen and caps, forget) with the vendored core behind the pure
 * rules (lot H2a): in `shadow` the suites pass on the legacy answers AND the core never disagrees (no `violation` traced); in `on` they
 * pass on the core's answers. Same services, controllers and database as without the core: only the rules answer differently.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { configureValidationTrace } from '../common/validation';
import { restoreEngineEnv } from './testing/sqliteEngineEnv';
import { installRealCoreRules } from './testing/coreRulesHarness';
import { describeInteractionConformance } from './testing/interactionConformance.testkit';
import { describeInteractionForget } from './testing/interactionForget.testkit';
import { describeInteractionGate } from './testing/interactionGate.testkit';
import { describeInteractionHardening } from './testing/interactionHardening.testkit';
import { describeInteractionReopenAndCap } from './testing/interactionReopenCap.testkit';
import { describeInteractionReview } from './testing/interactionReview.testkit';

const hasSqliteDriver = ((): boolean => {
  try {
    require.resolve('better-sqlite3');
    return true;
  } catch {
    return false;
  }
})();

const dir = mkdtempSync(join(tmpdir(), 'interaction-core-rules-'));
let files = 0;
afterAll(() => {
  restoreEngineEnv();
  rmSync(dir, { recursive: true, force: true });
});

if (hasSqliteDriver) {
  describe.each(['shadow', 'on'] as const)('the module suites with the core behind the pure rules: %s', (mode) => {
    const lines: string[] = [];
    let uninstall: () => void = () => undefined;
    const memory = () => ({ type: 'sqlite' as const });

    beforeAll(async () => {
      configureValidationTrace({ env: { APP_ENV: 'dev', VALIDATION_TRACE: 'on', PROJECT_NAME: 'core-rules-suites', VALIDATION_TRACE_PER_MINUTE: '1000' }, sink: { write: () => true }, log: (line) => lines.push(line), checkRoots: [__dirname + '/..'] });
      uninstall = await installRealCoreRules(mode);
    });
    afterAll(() => {
      uninstall();
      configureValidationTrace({ env: {}, sink: { write: () => false } });
    });

    describeInteractionConformance(`SQLite, core rules ${mode}`, { database: (purpose) => (purpose === 'fresh' ? memory() : { type: 'sqlite', file: join(dir, `db-${mode}-${(files += 1)}.sqlite`) }) });
    describeInteractionHardening(`SQLite, core rules ${mode}`, { database: memory });
    describeInteractionGate(`SQLite, core rules ${mode}`, { database: memory });
    describeInteractionReview(`SQLite, core rules ${mode}`, { database: memory });
    describeInteractionReopenAndCap(`SQLite, core rules ${mode}`, { database: memory });
    describeInteractionForget(`SQLite, core rules ${mode}`, { database: memory });

    it('shadow: the core agreed with every answer of the suites; on: the core was never refused', () => {
      const traces = lines.map((line) => JSON.parse(line) as { check: string; outcome: string; fields: Record<string, unknown> }).filter((line) => line.check === 'interaction.core.shadow');
      expect(traces.filter((trace) => trace.outcome === 'violation').map((trace) => trace.fields)).toEqual([]);
      if (mode === 'shadow') expect(traces.length).toBeGreaterThan(100);
    });
  });
} else {
  describe.skip('interaction suites with the core behind the pure rules (better-sqlite3 not installed)', () => {
    it('skipped', () => undefined);
  });
}

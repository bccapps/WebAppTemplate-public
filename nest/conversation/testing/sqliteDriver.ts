/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// `better-sqlite3` is an optional dependency (a Postgres-only app does not install it, TypeORM then throws `DriverPackageNotInstalledError`):
// the specs that run on SQLite check the driver first and skip cleanly when it is absent, as the `user` and `interaction` modules do.

import { describe, it } from '@jest/globals';

/** Whether the `better-sqlite3` driver can be loaded in this app. */
export const hasSqliteDriver: boolean = ((): boolean => {
  try {
    require.resolve('better-sqlite3');
    return true;
  } catch {
    return false;
  }
})();

/** Registers `register()` (the `describeX('SQLite', ...)` kits; a spec file must hold at least one test) when the driver is present, else a skipped placeholder naming the missing driver. */
export function describeOnSqlite(title: string, register: () => void): void {
  if (hasSqliteDriver) {
    register();
    return;
  }
  describe.skip(`${title} (better-sqlite3 not installed)`, () => {
    it('skipped', () => undefined);
  });
}

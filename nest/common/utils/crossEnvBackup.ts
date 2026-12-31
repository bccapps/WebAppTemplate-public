/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { mkdirSync, writeFileSync } from 'fs';
import { isAbsolute, join, relative, resolve } from 'path';
import { resolveValidationLogDir } from '../validation';

/**
 * Where the cross-environment publishers write the JSON snapshot of what they are about to overwrite (admin charts and their
 * shares with user ids, articles, promo codes, config, access rules). It holds private data, so it is NEVER under `SHARED_DIRECTORY`: that volume is
 * mounted in the front's nginx (`/images/graphs`) and served to anyone who guesses a file name.
 *
 * Base directory, first that applies:
 * 1. `PUBLISH_BACKUP_DIR` (absolute path);
 * 2. `<APP_DATA_DIR>/backups` (the private data volume, `/data` in the hardened compose);
 * 3. `<log directory>/backups`: `LOG_DIR`, else `<APP_DATA_DIR>/logs`, else `<cwd>/logs` (`/app/logs`, the `back_logs` volume,
 *    writable by the unprivileged `node` user and never served).
 * A base that is, or lies inside, `SHARED_DIRECTORY` is refused (the publication stops before any write).
 */
export function resolveCrossEnvBackupDir(domain: string, env: Record<string, string | undefined> = process.env): string {
  const base = resolve(baseDirectory(env));
  const shared = env.SHARED_DIRECTORY?.trim();
  if (shared && isInside(base, resolve(shared))) {
    throw new Error('Cross-env publish backups must not be written under SHARED_DIRECTORY (served publicly): set PUBLISH_BACKUP_DIR elsewhere');
  }
  return join(base, domain);
}

function baseDirectory(env: Record<string, string | undefined>): string {
  const explicit = env.PUBLISH_BACKUP_DIR?.trim();
  if (explicit) {
    if (!isAbsolute(explicit)) throw new Error('PUBLISH_BACKUP_DIR must be an absolute path');
    return explicit;
  }
  const appData = env.APP_DATA_DIR?.trim();
  if (appData) return join(appData, 'backups');
  return join(resolveValidationLogDir(env), 'backups');
}

function isInside(path: string, parent: string): boolean {
  const rel = relative(parent, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Writes the snapshot, readable by the server's own user only, and returns its path (`<dir>/preprod_<name>_<timestamp>.json`). */
export function writeCrossEnvBackup(domain: string, name: string, snapshot: unknown): string {
  const directory = resolveCrossEnvBackupDir(domain);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, `preprod_${name}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(snapshot, null, 2), { mode: 0o600 });
  return file;
}

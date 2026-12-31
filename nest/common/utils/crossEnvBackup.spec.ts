/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { afterEach, describe, expect, it } from '@jest/globals';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { resolveCrossEnvBackupDir, writeCrossEnvBackup } from './crossEnvBackup';

describe('cross-environment publication snapshots', () => {
  const saved = { ...process.env };
  const root = mkdtempSync(join(tmpdir(), 'cross-env-backup-'));
  afterEach(() => {
    process.env = { ...saved };
    rmSync(root, { recursive: true, force: true });
  });

  it('are written for the server user only, outside the public shared directory', () => {
    process.env.PUBLISH_BACKUP_DIR = join(root, 'private');
    process.env.SHARED_DIRECTORY = join(root, 'shared');
    const file = writeCrossEnvBackup('cms', 'cms', { articles: [1] });
    expect(file.startsWith(join(root, 'private', 'cms', 'preprod_cms_'))).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ articles: [1] });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(join(root, 'private', 'cms')).mode & 0o777).toBe(0o700);
  });

  it('are refused under SHARED_DIRECTORY, which the front serves', () => {
    expect(() => resolveCrossEnvBackupDir('cms', { PUBLISH_BACKUP_DIR: '/app/shared/backups', SHARED_DIRECTORY: '/app/shared' })).toThrow('SHARED_DIRECTORY');
  });
});

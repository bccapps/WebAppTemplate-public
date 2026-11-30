/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Reader of the conformance corpus of vx-conversation-core (`corpus/projection`, `corpus/delivery`), for the parity specs of the pure
// rules (P6, lot H2a). The corpus is NOT vendored with the core release: it is read from `VCC_CORPUS_DIR`, else from the conventional
// sibling checkout (`~/Dev/Apps/vx-conversation-core/corpus`); a spec that needs it declares itself skipped, loudly, when it is absent.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** A projection case: one input, a profile → the plan each of the thirteen profiles must produce. */
export interface ProjectionCase {
  name: string;
  lang: string;
  channel?: string;
  baseUrl?: string;
  translations?: Record<string, string>;
  input: { type: 'message' | 'notice' | 'question' | 'ticket'; [key: string]: unknown };
  expected: Record<string, { chunks: string[]; [key: string]: unknown }>;
}

/** A delivery case: scripted `util` calls (`planDelivery`, `planRetry`) with the answer each must get. */
export interface DeliveryCase {
  name: string;
  note?: string;
  calls: Array<{ request: Record<string, unknown> & { fn: string }; expected: Record<string, unknown> & { fn: string } }>;
}

/** The corpus folder, or null when no checkout of vx-conversation-core is available. */
export function vccCorpusDir(): string | null {
  const candidates = [process.env.VCC_CORPUS_DIR, path.join(os.homedir(), 'Dev', 'Apps', 'vx-conversation-core', 'corpus')];
  const found = candidates.find((dir): dir is string => !!dir && fs.existsSync(path.join(dir, 'projection')) && fs.existsSync(path.join(dir, 'delivery')));
  return found ?? null;
}

function readAll<T>(dir: string, folder: string): T[] {
  const root = path.join(dir, folder);
  return fs
    .readdirSync(root)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')) as T);
}

export const readProjectionCorpus = (dir: string): ProjectionCase[] => readAll<ProjectionCase>(dir, 'projection');
export const readDeliveryCorpus = (dir: string): DeliveryCase[] => readAll<DeliveryCase>(dir, 'delivery');

/** Every string of a JSON value (values only, depth first). */
export function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsOf);
  if (value && typeof value === 'object') return Object.values(value).flatMap(stringsOf);
  return [];
}

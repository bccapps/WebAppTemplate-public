/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** The loader of the vendored conversation core: the real WASM, and fake release folders for each refusal. */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { ConversationCoreLoadError, loadConversationCore, resetConversationCoreForTests, resolveConversationCoreDir } from './loadConversationCore';

const vendored = join(__dirname, '..', 'core');
const dirs: string[] = [];

beforeEach(() => resetConversationCoreForTests());
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface FakeRelease {
  /** Body of `facade/cjs/node.js`'s `initFromDirectory`. */
  init?: string;
  /** What `coreVersions()` answers. */
  schema?: string;
  /** Body of `assertSchemaAccepted`. */
  assertSchema?: string;
  wasm?: boolean;
}

/** A release folder with the files the loader needs and scripted behaviour (no real WASM). */
function fakeRelease(options: FakeRelease = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'vx-core-fake-'));
  dirs.push(dir);
  const files: Record<string, string> = {
    'facade/cjs/index.js': `exports.coreVersions = () => ({ coreApi: 1, schema: '${options.schema ?? '1.5.0'}', core: '0.0.0-fake' }); exports.marker = 'fake';`,
    'facade/cjs/node.js': `exports.initFromDirectory = async () => { ${options.init ?? ''} };`,
    'kits/nest/core/schema.js': `exports.assertSchemaAccepted = (found) => { ${options.assertSchema ?? ''} };`,
    VERSION: '0.0.0+fake\n',
  };
  if (options.wasm !== false) files['node/vx_conversation_core_bg.wasm'] = 'not wasm';
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
  return dir;
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(() => null, (thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(ConversationCoreLoadError);
  return (error as ConversationCoreLoadError).code;
}

describe('loadConversationCore (real vendored core)', () => {
  it('loads the WASM, checks CORE_API and the schema, and reports the versions and the vendoring stamp', async () => {
    const loaded = await loadConversationCore();
    expect(loaded.dir).toBe(vendored);
    expect(loaded.versions.coreApi).toBe(1);
    expect(loaded.versions.schema).toMatch(/^1\.\d+\.\d+$/);
    expect(loaded.versions.stamp).toMatch(/^\d+\.\d+\.\d+\+/);
    const masked = loaded.facade.util({ fn: 'maskSecrets', text: 'Bearer abcdefghijklmnopqrstuvwxyz' });
    expect(JSON.stringify(masked)).not.toContain('abcdefghijklmnopqrstuvwxyz');
  });

  it('loads once: the second call shares the first', async () => {
    const first = loadConversationCore();
    expect(loadConversationCore()).toBe(first);
    await first;
    expect(loadConversationCore()).toBe(first);
  });
});

describe('loadConversationCore (refusals)', () => {
  it('CORE_NOT_VENDORED when the folder has no WASM, and the failure is not cached', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'vx-core-empty-'));
    dirs.push(empty);
    expect(await codeOf(loadConversationCore({ dir: empty }))).toBe('CORE_NOT_VENDORED');
    expect(await codeOf(loadConversationCore({ dir: empty }))).toBe('CORE_NOT_VENDORED');
    expect((await loadConversationCore({ dir: fakeRelease() })).versions.core).toBe('0.0.0-fake');
  });

  it('INCOMPATIBLE_CORE_API when the façade says so, WASM_LOAD_FAILED for any other failure of the load', async () => {
    const incompatible = fakeRelease({ init: "throw Object.assign(new Error('core speaks 2'), { code: 'INCOMPATIBLE_CORE_API' });" });
    expect(await codeOf(loadConversationCore({ dir: incompatible }))).toBe('INCOMPATIBLE_CORE_API');
    const broken = fakeRelease({ init: "throw new Error('no memory');" });
    expect(await codeOf(loadConversationCore({ dir: broken }))).toBe('WASM_LOAD_FAILED');
  });

  it('SCHEMA_REFUSED when the kit does not accept the core schema', async () => {
    const refused = fakeRelease({ schema: '9.0.0', assertSchema: "throw new Error('schema ' + found + ' refused');" });
    expect(await codeOf(loadConversationCore({ dir: refused }))).toBe('SCHEMA_REFUSED');
  });

  it('a successful fake load returns the façade of that folder and its stamp', async () => {
    const dir = fakeRelease();
    const loaded = await loadConversationCore({ dir });
    expect((loaded.facade as unknown as { marker: string }).marker).toBe('fake');
    expect(loaded.versions).toEqual({ stamp: '0.0.0+fake', coreApi: 1, schema: '1.5.0', core: '0.0.0-fake' });
  });
});

describe('resolveConversationCoreDir', () => {
  it('uses the explicit folder, else the vendored core/ beside the sources', () => {
    expect(resolveConversationCoreDir('/somewhere/else')).toBe('/somewhere/else');
    expect(resolveConversationCoreDir()).toBe(vendored);
  });
});

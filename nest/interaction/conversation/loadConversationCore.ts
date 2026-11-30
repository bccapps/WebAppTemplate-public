/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import * as fs from 'fs';
import * as path from 'path';
import type * as Facade from '../core/facade/cjs/index';
import type * as NodeFacade from '../core/facade/cjs/node';
import type * as KitSchema from '../core/kits/nest/core/schema';

/** The compiled CommonJS façade of the vendored core (`ConversationCore`, `util`, `coreVersions`…), as its `.d.ts` describe it. */
export type ConversationCoreFacade = typeof Facade;

/** Why the core could not be loaded (the trace `interaction.core.loaded` carries it as `code`). */
export type ConversationCoreLoadCode = 'CORE_NOT_VENDORED' | 'WASM_LOAD_FAILED' | 'INCOMPATIBLE_CORE_API' | 'SCHEMA_REFUSED';

/** The vendored core is missing, cannot be instantiated, speaks another `CORE_API` or another schema than the kit accepts. */
export class ConversationCoreLoadError extends Error {
  constructor(
    readonly code: ConversationCoreLoadCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ConversationCoreLoadError';
  }
}

/** Versions reported by the loaded core, plus the vendoring stamp (`core/VERSION`, null when unreadable). */
export interface ConversationCoreVersions {
  stamp: string | null;
  coreApi: number;
  schema: string;
  core: string;
}

export interface LoadedConversationCore {
  facade: ConversationCoreFacade;
  versions: ConversationCoreVersions;
  /** The vendored folder the core was loaded from. */
  dir: string;
}

const REQUIRED_FILES = [path.join('node', 'vx_conversation_core_bg.wasm'), path.join('facade', 'cjs', 'index.js')];

const isComplete = (dir: string): boolean => REQUIRED_FILES.every((file) => fs.existsSync(path.join(dir, file)));

/**
 * The vendored folder: the `dir` option, else `core/` beside the compiled sources (the app's build copies it: tsc emits neither
 * the `.wasm` nor the `.js` that have a `.d.ts`), else the sources' own copy (`nest start`, cwd = the back's folder).
 */
export function resolveConversationCoreDir(explicit?: string): string {
  if (explicit) return path.resolve(explicit);
  const beside = path.join(__dirname, '..', 'core');
  if (isComplete(beside)) return beside;
  const sources = path.join(process.cwd(), 'src', 'modules_shared', 'interaction', 'core');
  return isComplete(sources) ? sources : beside;
}

/** `require()` of a vendored file by absolute path (a computed path: the build never bundles it). */
function requireVendored<T>(dir: string, ...segments: string[]): T {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(path.join(dir, ...segments)) as T;
}

function readStamp(dir: string): string | null {
  try {
    return fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

/** What the façade threw while loading: its own `INCOMPATIBLE_CORE_API` is kept, anything else is a failed WASM load. */
function asLoadError(thrown: unknown): ConversationCoreLoadError {
  if (thrown instanceof ConversationCoreLoadError) return thrown;
  const code = thrown && typeof thrown === 'object' && 'code' in thrown ? (thrown as { code: unknown }).code : undefined;
  const reason = thrown instanceof Error ? thrown.message : String(thrown);
  if (code === 'INCOMPATIBLE_CORE_API') return new ConversationCoreLoadError('INCOMPATIBLE_CORE_API', reason, { cause: thrown });
  return new ConversationCoreLoadError('WASM_LOAD_FAILED', `the conversation core could not be loaded: ${reason}`, { cause: thrown });
}

async function instantiate(dir: string): Promise<LoadedConversationCore> {
  if (!isComplete(dir)) throw new ConversationCoreLoadError('CORE_NOT_VENDORED', `interaction: the conversation core is not vendored in ${dir} (run scripts/vendor-core.mjs --from <archive>)`);
  try {
    await requireVendored<typeof NodeFacade>(dir, 'facade', 'cjs', 'node.js').initFromDirectory(path.join(dir, 'node'));
    const facade = requireVendored<ConversationCoreFacade>(dir, 'facade', 'cjs', 'index.js');
    const versions = { stamp: readStamp(dir), ...facade.coreVersions() };
    assertSchema(dir, versions.schema);
    return { facade, versions, dir };
  } catch (thrown) {
    throw asLoadError(thrown);
  }
}

/** The kit refuses a schema outside its range (`SchemaRefusedError`): the module must not start on it. */
function assertSchema(dir: string, schema: string): void {
  try {
    requireVendored<typeof KitSchema>(dir, 'kits', 'nest', 'core', 'schema.js').assertSchemaAccepted(schema);
  } catch (thrown) {
    throw new ConversationCoreLoadError('SCHEMA_REFUSED', `the conversation core speaks schema ${schema}, outside what the server kit accepts`, { cause: thrown });
  }
}

let state: { dir: string; loaded: Promise<LoadedConversationCore> } | null = null;

/**
 * Loads the vendored core once per process (concurrent callers share the load; a failed load is retried by the next call):
 * the WASM, the façade, the `CORE_API` check and the kit's schema range. Called only when the app passes the `core` option.
 */
export function loadConversationCore(options: { dir?: string } = {}): Promise<LoadedConversationCore> {
  const dir = resolveConversationCoreDir(options.dir);
  if (state && state.dir === dir) return state.loaded;
  const loaded = instantiate(dir);
  const mine = { dir, loaded };
  state = mine;
  loaded.catch(() => {
    if (state === mine) state = null;
  });
  return loaded;
}

/** Forgets the loaded core (tests). The WASM module stays in the process; the next call loads it again from the façade's cache. */
export function resetConversationCoreForTests(): void {
  state = null;
}

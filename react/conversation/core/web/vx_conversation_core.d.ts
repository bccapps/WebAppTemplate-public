/* tslint:disable */
/* eslint-disable */
export function apiVersion(): number;
export function coreVersion(): string;
export function schemaVersion(): string;
/**
 * `UtilRequest` JSON → `UtilResponse` JSON.
 */
export function util(request_json: string): string;
/**
 * One conversation. Constructors throw an `Error` whose `message` is the `CoreError` JSON.
 */
export class ConversationCore {
  free(): void;
  /**
   * Throws (`INVALID_JSON`, `INVALID_REQUEST`) when the configuration is refused.
   */
  constructor(config_json: string);
  /**
   * `StepResult` JSON; never throws for a bad event.
   */
  step(events_json: string): string;
  /**
   * Throws an `Error` whose `message` is the `CoreError` JSON when the state cannot be captured.
   */
  snapshot(): string;
  static restore(snapshot_json: string): ConversationCore;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly apiVersion: () => number;
  readonly coreVersion: (a: number) => void;
  readonly schemaVersion: (a: number) => void;
  readonly __wbg_conversationcore_free: (a: number, b: number) => void;
  readonly conversationcore_new: (a: number, b: number, c: number) => void;
  readonly conversationcore_step: (a: number, b: number, c: number, d: number) => void;
  readonly conversationcore_snapshot: (a: number, b: number) => void;
  readonly conversationcore_restore: (a: number, b: number, c: number) => void;
  readonly util: (a: number, b: number, c: number) => void;
  readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
  readonly __wbindgen_export_0: (a: number, b: number, c: number) => void;
  readonly __wbindgen_export_1: (a: number, b: number) => number;
  readonly __wbindgen_export_2: (a: number, b: number, c: number, d: number) => number;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

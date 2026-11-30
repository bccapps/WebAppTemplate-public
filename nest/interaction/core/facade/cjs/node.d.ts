import type { WasmGlue } from './glue.js';
/** `node/` of the release archive: `facade/cjs/` is two levels below the archive root. */
export declare const DEFAULT_WASM_DIRECTORY: string;
/**
 * Node helper: loads the CommonJS glue and the `.wasm` from a wasm-bindgen `--target nodejs` directory (default: the archive's
 * `node/`) and initialises the facade, which checks `CORE_API`.
 */
export declare function initFromDirectory(directory?: string): Promise<WasmGlue>;

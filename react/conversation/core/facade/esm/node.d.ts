import type { WasmGlue } from './glue.js';
/** `web/` of the release archive: `facade/esm/` is two levels below the archive root. */
export declare const DEFAULT_WASM_DIRECTORY: string;
/**
 * Node helper: loads the glue and the `.wasm` from a wasm-bindgen `--target web` directory (default: the archive's `web/`)
 * and initialises the facade, which checks `CORE_API`.
 */
export declare function initFromDirectory(directory?: string): Promise<WasmGlue>;

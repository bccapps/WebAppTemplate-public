/** Where the `.wasm` comes from: bytes, a compiled module, a URL, or a `fetch` response (browser: `fetch(url)`). */
export type WasmSource = BufferSource | WebAssembly.Module | URL | string | Response | Promise<BufferSource | WebAssembly.Module | URL | string | Response>;
/** The WASM instance of one conversation (`ConversationCore` of the wasm-bindgen glue). */
export interface WasmConversation {
    step(eventsJson: string): string;
    snapshot(): string;
    free(): void;
}
/** The wasm-bindgen glue module (`core/wasm/pkg/vx_conversation_core.js`), as far as the facade uses it. */
export interface WasmGlue {
    default(input?: {
        module_or_path: unknown;
    }): Promise<unknown>;
    apiVersion(): number;
    coreVersion(): string;
    schemaVersion(): string;
    util(requestJson: string): string;
    ConversationCore: {
        new (configJson: string): WasmConversation;
        restore(snapshotJson: string): WasmConversation;
    };
}
/** Versions the loaded core reports. */
export interface CoreVersions {
    coreApi: number;
    schema: string;
    core: string;
}
/**
 * Instantiates the WASM and checks `CORE_API` before any other call (docs/contract.md §1.3): a core speaking another
 * `CORE_API` is refused with `IncompatibleCoreApi` and nothing is kept. Calling it again with the same glue is a no-op.
 * (Node: `initFromDirectory` in `node.ts`; browser: pass `fetch(url)` as `wasm`.)
 */
export declare function initConversationCore(glue: WasmGlue, wasm: WasmSource): Promise<void>;
/** The loaded glue; `NOT_INITIALISED` before `initConversationCore` succeeded. */
export declare function requireGlue(): WasmGlue;
/** Versions of the loaded core. */
export declare function coreVersions(): CoreVersions;
/** Runs a call into the WASM; whatever it throws comes out as a `ConversationCoreError`. */
export declare function guard<T>(call: () => T): T;

// vx-conversation-core — ESM entry. `initCore(bytes | URL | Response | Promise<…>)` once, then use ConversationCore / util.
// Node:    await initCore(fs.readFileSync(new URL('./vx_conversation_core_bg.wasm', import.meta.url)))
// Browser: await initCore(fetch(wasmUrl))   (Vite: import wasmUrl from '.../vx_conversation_core_bg.wasm?url')
import init, { initSync } from './vx_conversation_core.js';
export { ConversationCore, apiVersion, coreVersion, schemaVersion, util } from './vx_conversation_core.js';
export { initSync };
export async function initCore(input) {
  return init({ module_or_path: await input });
}

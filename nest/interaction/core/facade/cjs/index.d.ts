/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { initConversationCore, coreVersions } from './glue.js';
export type { CoreVersions, WasmConversation, WasmGlue, WasmSource } from './glue.js';
export { ConversationCoreError, IncompatibleCoreApi } from './errors.js';
export type { CoreError, CoreErrorCode, ErrorDetails, FacadeErrorCode } from './errors.js';
export { ConversationCore } from './conversation.js';
export { util } from './util.js';
export { CORE_API, SCHEMA_VERSION } from './types.js';
export type * from './types.js';

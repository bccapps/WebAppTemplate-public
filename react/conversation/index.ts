/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Public surface of the front module.

export { ConversationCoreUnavailableError, conversationCoreLoader, createLazyLoader } from './loadConversationCore';
export type { LazyLoader } from './loadConversationCore';
export { plugin } from './plugin';

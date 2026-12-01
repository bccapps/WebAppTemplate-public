/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DraftsPort } from './types.js';
/** An in-memory `DraftsPort`: what the provider uses when the app gives none, and a model for an app's own storage. */
export declare function createMemoryDrafts(): DraftsPort;

/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ValueTransformer } from 'typeorm';
/**
 * Epoch milliseconds in a `bigint` column: portable on Postgres and SQLite (no timestamp, no time zone, no `NOW()`), and
 * the unit of the core's `t`. Postgres hands a `bigint` back as a string: it is read as a number (safe up to 2^53).
 */
export declare const epochMillis: ValueTransformer;

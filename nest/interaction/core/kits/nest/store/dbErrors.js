"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isUniqueViolation = isUniqueViolation;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const POSTGRES_UNIQUE = '23505';
function codeOf(error) {
    if (typeof error !== 'object' || error === null)
        return '';
    const own = error.code;
    const driver = error.driverError?.code;
    if (typeof driver === 'string')
        return driver;
    return typeof own === 'string' ? own : '';
}
/** A unique or primary key violation, on Postgres (`23505`) and on SQLite (`SQLITE_CONSTRAINT_PRIMARYKEY` / `_UNIQUE`). */
function isUniqueViolation(error) {
    const code = codeOf(error);
    return code === POSTGRES_UNIQUE || code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || code === 'SQLITE_CONSTRAINT_UNIQUE';
}

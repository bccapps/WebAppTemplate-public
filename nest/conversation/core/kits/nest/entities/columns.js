"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.epochMillis = void 0;
/**
 * Epoch milliseconds in a `bigint` column: portable on Postgres and SQLite (no timestamp, no time zone, no `NOW()`), and
 * the unit of the core's `t`. Postgres hands a `bigint` back as a string: it is read as a number (safe up to 2^53).
 */
exports.epochMillis = {
    to: (value) => value ?? null,
    from: (value) => (value === null || value === undefined ? null : Number(value)),
};

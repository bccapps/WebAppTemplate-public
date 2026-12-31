/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * Characters a spreadsheet may skip (or ignore) before it reads a cell as a formula: whitespace, C0/C1 controls, no-break and
 * zero-width spaces, BOM, line/paragraph separators.
 */
const FORMULA_LEADING_SKIPPABLE = '\\s\\u0000-\\u001f\\u007f-\\u009f\\u00a0\\u200b-\\u200f\\u2028\\u2029\\ufeff';
/** Formula starters: ASCII = + - @, tab / CR / LF (DDE and cell-separator tricks), and the fullwidth variants of = + - @. */
const FORMULA_STARTER = '=+\\-@\\t\\r\\n\uff1d\uff0b\uff0d\uff20';
const FORMULA_CELL = new RegExp(`^[${FORMULA_LEADING_SKIPPABLE}]*[${FORMULA_STARTER}]`);
const CSV_STRIPPED = new RegExp(`[${String.fromCharCode(0)}\\u2028\\u2029\\u0085]`, 'g');

/** `text` with a `'` in front when a spreadsheet could read it as a formula. For text only: a negative number would get one too. */
export function neutralizeFormula(text: string): string {
  return FORMULA_CELL.test(text) ? `'${text}` : text;
}

/**
 * One CSV cell. EVERY cell is double-quoted (inner quotes doubled), whatever the separator a spreadsheet is told to use
 * (`,` `;` tab depending on the locale): a cell written by somebody else (a form, an unauthenticated request) can then never be split into cells that start with a formula. A cell that could be read as a formula, after
 * any leading whitespace/control characters, gets a `'` prefix. NUL and line/paragraph separators are stripped.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  const raw = value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value);
  return `"${neutralizeFormula(raw.replace(CSV_STRIPPED, '')).replace(/"/g, '""')}"`;
}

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

/** A run of separators and skippable characters inside a text, with the formula starter that may follow it. */
const INNER_RUN = new RegExp(`[${FORMULA_LEADING_SKIPPABLE};,]+[=+\\-@\uff1d\uff0b\uff0d\uff20]?`, 'g');
const SEPARATOR = /[;,\t\r\n]/;

/** `=` after a separator: a spreadsheet told to split on it would start a cell there. */
function neutralizeInnerFormulas(text: string): string {
  return text.replace(INNER_RUN, (run) => {
    const last = run.slice(-1);
    return /[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(last) && SEPARATOR.test(run) ? `${run.slice(0, -1)}'${last}` : run;
  });
}

/**
 * `text` with a `'` before what a spreadsheet could read as a formula: at its start, and after a separator inside it (`,` `;` tab, line
 * break). For text only: a negative number would get one too.
 */
export function neutralizeFormula(text: string): string {
  const inner = neutralizeInnerFormulas(text);
  return FORMULA_CELL.test(text) ? `'${inner}` : inner;
}

/**
 * One CSV cell, double-quoted (inner quotes doubled). The quotes are not enough for a text written by somebody else (a form, an
 * unauthenticated request): a spreadsheet that splits on another separator than the file's (`;` in a French one) only honours them at
 * the start of ITS cells. So `neutralizeFormula` also marks what follows a separator inside the text. NUL and line/paragraph
 * separators are stripped.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  const raw = value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value);
  return `"${neutralizeFormula(raw.replace(CSV_STRIPPED, '')).replace(/"/g, '""')}"`;
}

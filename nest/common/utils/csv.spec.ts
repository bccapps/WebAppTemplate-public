/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { csvCell, neutralizeFormula } from './csv';

describe('csvCell', () => {
  it('quotes every cell and doubles the inner quotes', () => {
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
    expect(csvCell(12)).toBe('"12"');
    expect(csvCell(new Date('2026-12-31T00:00:00Z'))).toBe('"2026-12-31T00:00:00.000Z"');
  });

  it.each(['=HYPERLINK("https://evil.test")', '+1', '-1', '@SUM(A1)', ' =1', '\u200b=1', '\uff1d1'])('%j cannot be read as a formula', (text) => {
    expect(csvCell(text)).toMatch(/^"'/);
    expect(neutralizeFormula(text)).toBe(`'${text}`);
  });

  it.each([
    ['x;=1+1;y', "x;'=1+1;y"],
    ['x, +1', "x, '+1"],
    ['a\n=1', "a\n'=1"],
    ['a\r\n\u200b@x', "a\r\n\u200b'@x"],
    ['\t=1', "'\t'=1"],
    [';\uff1d1', ";'\uff1d1"],
  ])('%j: no formula after a separator either, whichever one the spreadsheet splits on', (text, expected) => {
    expect(neutralizeFormula(text)).toBe(expected);
    expect(csvCell(text)).toBe(`"${expected}"`);
  });

  it('stays fast on a long run of separators', () => {
    const started = Date.now();
    neutralizeFormula('\t'.repeat(200_000));
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('leaves ordinary text alone', () => {
    expect(neutralizeFormula('Paris, France; a - b, c=d')).toBe('Paris, France; a - b, c=d');
    expect(neutralizeFormula('person+tag@example.com')).toBe('person+tag@example.com');
  });
});

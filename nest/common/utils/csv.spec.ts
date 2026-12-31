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

  it.each(['=HYPERLINK("https://evil.test")', '+1', '-1', '@SUM(A1)', ' =1', '\t=1', '\u200b=1', '\uff1d1'])('%j cannot be read as a formula', (text) => {
    expect(csvCell(text)).toMatch(/^"'/);
    expect(neutralizeFormula(text)).toBe(`'${text}`);
  });

  it('leaves ordinary text alone', () => {
    expect(neutralizeFormula('person+tag@example.com')).toBe('person+tag@example.com');
  });
});

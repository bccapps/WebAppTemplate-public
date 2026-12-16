/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { appLogoSources, markLogoSourceFailed, readDocumentIcons, resetFailedLogoSources } from './appLogoSources';

describe('appLogoSources', () => {
  beforeEach(() => resetFailedLogoSources());

  it('tries the logo first, then the favicons: SVG first, then the largest, then page order', () => {
    const icons = [
      { href: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { href: '/icon-192.png', type: 'image/png', sizes: '192x192' },
      { href: '/apple-touch-icon.png' },
      { href: '/favicon.svg', type: 'image/svg+xml' },
    ];
    expect(appLogoSources('/images/logo.svg', icons)).toEqual(['/images/logo.svg', '/favicon.svg', '/icon-192.png', '/favicon.ico', '/apple-touch-icon.png']);
  });

  it('skips the sources that failed, duplicates and empty values', () => {
    markLogoSourceFailed('/images/logo.svg');
    expect(appLogoSources('/images/logo.svg', [{ href: '/favicon.svg' }, { href: '/favicon.svg' }, { href: ' ' }])).toEqual(['/favicon.svg']);
  });

  it('is empty when neither a logo nor a favicon can be shown (the logo then renders nothing)', () => {
    markLogoSourceFailed('/images/logo.svg');
    markLogoSourceFailed('/vite.svg');
    expect(appLogoSources('/images/logo.svg', [{ href: '/vite.svg' }])).toEqual([]);
    expect(appLogoSources('', [])).toEqual([]);
  });

  it('reads no icon outside a browser, and the declared ones from a document', () => {
    expect(readDocumentIcons(undefined)).toEqual([]);
    const links = [
      { href: '/favicon.svg', type: 'image/svg+xml', sizes: null },
      { href: '', type: null, sizes: null },
    ];
    const doc = {
      querySelectorAll: () => links.map((link) => ({ getAttribute: (name: keyof typeof link) => link[name] })),
    } as unknown as Document;
    expect(readDocumentIcons(doc)).toEqual([{ href: '/favicon.svg', type: 'image/svg+xml', sizes: null }]);
  });
});

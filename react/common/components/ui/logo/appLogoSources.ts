/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** An icon the page declares in its `<head>` (`<link rel="icon">`, `<link rel="apple-touch-icon">`). */
export interface IconLink {
  href: string;
  type?: string | null;
  sizes?: string | null;
}

/** Sources that failed to load in this page: never tried again (a second loader must not flash a broken logo). */
const failedSources = new Set<string>();

export function markLogoSourceFailed(src: string): void {
  failedSources.add(src);
}

/** Specs only. */
export function resetFailedLogoSources(): void {
  failedSources.clear();
}

function isSvg(icon: IconLink): boolean {
  return icon.type === 'image/svg+xml' || /\.svg(\?|#|$)/i.test(icon.href);
}

/** Largest side declared by `sizes` (`any` = scalable, first; none = 0). */
function largestSide(sizes: string | null | undefined): number {
  if (!sizes) return 0;
  if (/\bany\b/i.test(sizes)) return Number.POSITIVE_INFINITY;
  return Math.max(0, ...sizes.split(/\s+/).map((size) => Number(size.split(/x/i)[0]) || 0));
}

/**
 * The images to try for the app's logo, in order: the logo (`primary`: the theme's `logoMain` or a caller's own), then the favicons the page
 * declares (SVG first, then the largest), skipping duplicates, empty values and the sources that already failed. Empty = show no logo.
 */
export function appLogoSources(primary: string | null | undefined, icons: IconLink[]): string[] {
  const favicons = icons
    .map((icon, order) => ({ icon, order }))
    .sort((a, b) => Number(isSvg(b.icon)) - Number(isSvg(a.icon)) || largestSide(b.icon.sizes) - largestSide(a.icon.sizes) || a.order - b.order)
    .map(({ icon }) => icon.href);
  const sources = [primary, ...favicons].filter((src): src is string => Boolean(src?.trim()) && !failedSources.has(src as string));
  return [...new Set(sources)];
}

/** The icons declared by the current page (none outside a browser). */
export function readDocumentIcons(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): IconLink[] {
  if (!doc) return [];
  return Array.from(doc.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]'))
    .map((link) => ({ href: link.getAttribute('href') ?? '', type: link.getAttribute('type'), sizes: link.getAttribute('sizes') }))
    .filter((icon) => icon.href !== '');
}

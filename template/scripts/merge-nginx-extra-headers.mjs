#!/usr/bin/env node
/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * Adds an app's own response headers (optional `scripts-local/nginx-extra-headers.conf`) to the template's `front/nginx.conf`, in ADDITION to
 * the template's headers — never instead of them. Run by deploy-full.sh on the staged front copy, after `merge-nginx-locations.mjs` and before
 * the `nginx-security-headers.mjs` guard, so the prebuilt image (which ships `nginx.conf` alone, no `include`) carries the result.
 *
 * Each `# @app-extra-headers` marker line of nginx.conf is replaced by the file's `add_header` lines. The template puts the marker only in the
 * locations that serve the app's documents and scripts (`location /` = the SPA and its HTML fallback, the PWA files, the hashed assets): nginx
 * gives every location that sets an `add_header` its own header set (the server block's are NOT inherited), which is why the lines are inserted in each of
 * them. Never in `/api`, the `/oauth` pages, an app's own locations (`nginx.locations.conf`: `/connectors/oauth`, `.well-known`…): they carry no marker.
 *
 * The file is validated, the build fails on anything else: only blank lines, `#` comments and single `add_header <Name> <value> always;` statements; no
 * name the template already sets (a duplicated security header is a different header set, not an override), no `add_header_inherit`, no second statement
 * on a line, no brace or variable in a value.
 *
 * Usage: node merge-nginx-extra-headers.mjs <nginx.conf> <nginx-extra-headers.conf>
 * No extra-headers file = nothing to do (nginx.conf untouched, byte for byte: every app of the template that has none is unaffected).
 * A file but no marker (an app-owned nginx.conf without it) = exit 1.
 */

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_EXTRA_HEADERS_MARKER = /^([ \t]*)# @app-extra-headers\b.*$/gm;

/** Headers the template's locations already set: an app adds ones, it never repeats or redefines these. */
export const TEMPLATE_HEADERS = Object.freeze([
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
  'content-security-policy-report-only',
  'content-security-policy',
  'cache-control',
]);

const STATEMENT = /^add_header\s+([A-Za-z0-9-]+)\s+("[^"\\${};]*"|'[^'\\${};]*')\s+always\s*;$/;

/** The `add_header` lines of the file (comments and blanks dropped), or an Error naming the first line that is not exactly one allowed statement. */
export function parseExtraHeaders(text) {
  const lines = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return;
    const match = STATEMENT.exec(line);
    if (!match) {
      throw new Error(`line ${index + 1}: only \`add_header <Name> "<value>" always;\` is allowed (one statement, quoted value without $ { } ; \\), got: ${line.slice(0, 80)}`);
    }
    if (TEMPLATE_HEADERS.includes(match[1].toLowerCase())) {
      throw new Error(`line ${index + 1}: ${match[1]} is already set by the template's locations (a second add_header would send it twice): not an app header`);
    }
    lines.push(`add_header ${match[1]} ${match[2]} always;`);
  });
  return lines;
}

/** nginx.conf with every marker line replaced by the headers (same indentation); throws on an invalid file or when there is no marker. */
export function mergeNginxExtraHeaders(nginxConf, extraHeaders) {
  const lines = parseExtraHeaders(extraHeaders);
  if (!new RegExp(APP_EXTRA_HEADERS_MARKER.source, 'm').test(nginxConf)) {
    throw new Error('nginx.conf has no "# @app-extra-headers" marker line: cannot add the app\'s extra headers');
  }
  return nginxConf.replace(APP_EXTRA_HEADERS_MARKER, (_marker, indent) => lines.map((line) => `${indent}${line}`).join('\n') || `${indent}# (no extra header)`);
}

function main([nginxFile, extraFile]) {
  if (!nginxFile || !extraFile) {
    console.error('usage: merge-nginx-extra-headers.mjs <nginx.conf> <nginx-extra-headers.conf>');
    return 2;
  }
  if (!existsSync(extraFile) || !existsSync(nginxFile)) return 0;
  try {
    writeFileSync(nginxFile, mergeNginxExtraHeaders(readFileSync(nginxFile, 'utf8'), readFileSync(extraFile, 'utf8')));
  } catch (error) {
    console.error(`✖ ${extraFile}: ${error.message}`);
    return 1;
  }
  console.log(`==> [LOCAL] ${extraFile} merged into ${nginxFile}`);
  return 0;
}

// Compare REAL paths (see merge-nginx-locations.mjs: a project's `scripts/` is a symlink into `.libs/`).
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(process.argv[1]))) {
  process.exit(main(process.argv.slice(2)));
}

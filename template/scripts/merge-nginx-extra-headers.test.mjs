/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */


import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeNginxExtraHeaders, parseExtraHeaders } from './merge-nginx-extra-headers.mjs';
import { mergeNginxLocations } from './merge-nginx-locations.mjs';
import { blocksMissingSecurityHeaders, headerBlocks } from './nginx-security-headers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONF = readFileSync(path.join(HERE, '..', 'front', 'nginx.conf'), 'utf8');
const EXTRA = '# isolates the app\'s documents\nadd_header Document-Isolation-Policy "isolate-and-credentialless" always;\n';
const HEADER = 'Document-Isolation-Policy';

/** The `location` / `server` blocks of a conf that send the header. */
const sending = (conf) => headerBlocks(conf).filter(({ headers }) => headers.includes(HEADER)).map(({ block }) => block);

/** What nginx would see once the marker comments are gone (comments are never configuration). */
const withoutComments = (conf) => conf.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');

test('with the file: the header goes into the three locations that serve the app, and only there', () => {
  const merged = mergeNginxExtraHeaders(CONF, EXTRA);
  assert.deepEqual([...sending(merged)].sort(), ['location /', 'location ~ ^/(sw\\.js|registerSW\\.js|manifest\\.webmanifest)$', 'location ~* \\.(js|css|woff2?|ttf|eot|svg|png|jpg|jpeg|gif|ico|webp)$'].sort());
  // Excluded, whatever the other locations are: the API, the SSE, the OAuth consent / error pages, the server block itself.
  for (const block of ['location /api/ ', 'location /api/v1/events/', 'location ~* ^/oauth/consent/?$', 'location ~* ^/oauth/error/?$']) assert.ok(!sending(merged).includes(block.trim()), `${block} stays clean`);
  assert.equal((merged.match(new RegExp(HEADER, 'g')) ?? []).length, 3);
  // ADDED to the template's headers, never instead of them: the guard still passes and every block keeps its four.
  assert.deepEqual(blocksMissingSecurityHeaders(merged), []);
  for (const { block, headers } of headerBlocks(merged).filter(({ block: b }) => sending(merged).includes(b))) {
    for (const name of ['X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Content-Security-Policy-Report-Only', 'Cache-Control']) assert.ok(headers.includes(name), `${block} still sends ${name}`);
  }
});

test('an app\'s own locations (merged before) are never touched: /connectors/oauth/* and .well-known carry no marker', () => {
  const locations = '  location ^~ /connectors/oauth/ {\n    add_header X-Content-Type-Options "nosniff" always;\n    add_header X-Frame-Options "DENY" always;\n    add_header Referrer-Policy "no-referrer" always;\n    add_header Content-Security-Policy-Report-Only $vx_csp_report_only always;\n    add_header Cache-Control "no-store" always;\n    try_files $uri /index.html;\n  }\n  location ^~ /.well-known/ {\n    proxy_pass http://back:${NODE_PORT};\n  }\n';
  const merged = mergeNginxExtraHeaders(mergeNginxLocations(CONF, locations), EXTRA);
  assert.ok(!sending(merged).some((block) => /connectors\/oauth|well-known/.test(block)));
  assert.ok(merged.includes('location ^~ /connectors/oauth/'));
  assert.deepEqual(blocksMissingSecurityHeaders(merged), []);
});

test('without the file the output is the template as it is (the other apps are unaffected): CLI leaves nginx.conf byte for byte', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nginx-extra-'));
  try {
    const conf = path.join(dir, 'nginx.conf');
    writeFileSync(conf, CONF);
    const run = spawnSync('node', [path.join(HERE, 'merge-nginx-extra-headers.mjs'), conf, path.join(dir, 'nginx-extra-headers.conf')], { encoding: 'utf8' });
    assert.equal(run.status, 0);
    assert.equal(readFileSync(conf, 'utf8'), CONF);
    // The markers are comments only: the template's configuration is the same whether the marker lines exist or not, and no block sends an unknown header.
    assert.deepEqual(sending(CONF), []);
    assert.equal(withoutComments(CONF), withoutComments(mergeNginxExtraHeaders(CONF, '')));
    assert.deepEqual(headerBlocks(CONF), headerBlocks(mergeNginxExtraHeaders(CONF, '# nothing')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: a valid file rewrites nginx.conf; an invalid one fails the build (exit 1) and leaves it untouched', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nginx-extra-'));
  try {
    const conf = path.join(dir, 'nginx.conf');
    const extra = path.join(dir, 'nginx-extra-headers.conf');
    const run = () => spawnSync('node', [path.join(HERE, 'merge-nginx-extra-headers.mjs'), conf, extra], { encoding: 'utf8' });
    writeFileSync(conf, CONF);
    writeFileSync(extra, 'proxy_pass http://evil;\n');
    assert.equal(run().status, 1);
    assert.equal(readFileSync(conf, 'utf8'), CONF);
    writeFileSync(extra, EXTRA);
    assert.equal(run().status, 0);
    assert.equal(sending(readFileSync(conf, 'utf8')).length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid lines are refused: anything but one `add_header <Name> "<value>" always;`', () => {
  const refused = [
    'proxy_pass http://x;',
    'add_header Foo "bar";', // no `always`: absent on error responses
    'add_header Foo bar always;', // unquoted value
    'add_header Foo "bar" always; proxy_pass http://x;', // second statement on the line
    'add_header Foo "a;b" always;', // semicolon in the value
    'add_header Foo "$http_host" always;', // a variable
    'add_header Foo "}" always;', // a brace
    'add_header Foo "x" always\nadd_header Bar "y" always;', // missing semicolon
    'add_header_inherit merge;',
    'location / { add_header Foo "x" always; }',
    'include /etc/passwd;',
    'add_header X-Frame-Options "SAMEORIGIN" always;', // the template's own headers are not an app's
    'add_header Content-Security-Policy "default-src *" always;',
    'add_header cache-control "public" always;',
    'add_header Referrer-Policy "unsafe-url" always;',
    'add_header Foo "line\\"" always;',
  ];
  for (const text of refused) assert.throws(() => parseExtraHeaders(text), /line \d|only/, text);
  assert.deepEqual(parseExtraHeaders(`# c\n\n  add_header Foo "x" always;  \n`), ['add_header Foo "x" always;']);
  assert.throws(() => mergeNginxExtraHeaders('server {}\n', EXTRA), /marker/);
  assert.throws(() => mergeNginxExtraHeaders(CONF, 'add_header Foo "x";'), /always/);
});

test('indentation of each marker is kept, several headers are inserted in order', () => {
  const merged = mergeNginxExtraHeaders('a {\n    # @app-extra-headers\n}\nb {\n      # @app-extra-headers (again)\n}\n', 'add_header A "1" always;\nadd_header B "2" always;\n');
  assert.equal(merged, 'a {\n    add_header A "1" always;\n    add_header B "2" always;\n}\nb {\n      add_header A "1" always;\n      add_header B "2" always;\n}\n');
});

test('`nginx -t` accepts the merged result when nginx is installed (else this check is skipped: not available on this machine)', (t) => {
  const probe = spawnSync('nginx', ['-v'], { encoding: 'utf8' });
  if (probe.error) return t.skip('nginx is not installed here');
  const dir = mkdtempSync(path.join(tmpdir(), 'nginx-t-'));
  try {
    const merged = mergeNginxExtraHeaders(CONF, EXTRA).replace(/\$\{NODE_PORT\}/g, '3000');
    // The template is a `conf.d` fragment (`map` + `server`), so it goes inside an http block; upstream names are resolved at start, hence the stub.
    const main = path.join(dir, 'nginx.conf');
    writeFileSync(main, `pid ${dir}/n.pid;\nevents {}\nhttp {\n  access_log off;\n  error_log ${dir}/e.log;\n${merged}\n}\n`);
    const check = spawnSync('nginx', ['-t', '-c', main, '-e', path.join(dir, 'e.log')], { encoding: 'utf8' });
    assert.ok(/syntax is ok/.test(check.stderr + check.stdout) || /host not found in upstream/.test(check.stderr), check.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

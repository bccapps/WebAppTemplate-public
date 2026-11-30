"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "verifiedFixture", { enumerable: true, get: function () { return verifiedFixture; } });
Object.defineProperty(exports, "assertParseRefusesUnverified", { enumerable: true, get: function () { return assertParseRefusesUnverified; } });
Object.defineProperty(exports, "assertHttpClientConformance", { enumerable: true, get: function () { return assertHttpClientConformance; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Test helpers for connector lots (N1-N9). TEST-ONLY and deliberately NOT a package export: it holds the one way to
// brand a body as verified outside `ingest*`. A lot under `connectors/ts/<channel>/` imports it by RELATIVE path
// (`../../core/src/testing.ts`) from its tests; production code never imports it (nothing in `index.ts` does).
const strict_1 = __importDefault(require("node:assert/strict"));
const node_crypto_1 = require("node:crypto");
const node_http_1 = __importDefault(require("node:http"));
const webhook_js_1 = require("./webhook.js");
/** A fixture's JSON as the `VerifiedUpdate` `parseUpdate` takes. */
function verifiedFixture(body, via = 'webhook', source) {
    return (0, webhook_js_1.brandVerified)(body, via, source);
}
/** What a hostile caller can build without `brandVerified`: the brand symbol copied off a real one, a spread, a look-alike, junk. */
function forgeries(real, body) {
    const [brand] = Object.getOwnPropertySymbols(real);
    const withSymbol = brand === undefined ? {} : { [brand]: true };
    return [{ ...withSymbol, via: 'webhook', body }, { ...real, body }, { via: 'webhook', body }, { body }, body, null, undefined];
}
function produced(connector, update, context) {
    try {
        return connector.parseUpdate(update, context).length;
    }
    catch {
        return 0;
    }
}
/**
 * The conformance check every N lot calls (docs/connectors.md §7, rule (a)): `parseUpdate` refuses an object that is
 * not a `VerifiedUpdate` this package built (it throws, or returns no update), even when it carries a body the
 * connector would parse. `validBody` is a fixture the connector turns into at least one update when verified.
 */
function assertParseRefusesUnverified(connector, context, validBody) {
    const real = (0, webhook_js_1.brandVerified)(validBody, 'webhook');
    strict_1.default.ok((0, webhook_js_1.isVerified)(real), 'the testing brand must be recognised');
    strict_1.default.ok(produced(connector, real, context) > 0, 'validBody must give at least one update when verified');
    for (const forged of forgeries(real, validBody)) {
        strict_1.default.equal(produced(connector, forged, context), 0, 'parseUpdate must refuse an unverified update (check isVerified first)');
    }
}
/** Every byte value, twice over, then bytes no UTF-8 decoder keeps: a body a text path would corrupt. */
const CONFORMANCE_BYTES = Uint8Array.from({ length: 700 }, (_, i) => (i < 512 ? i & 0xff : (i * 37 + 0xc3) & 0xff));
const sha256 = (bytes) => (0, node_crypto_1.createHash)('sha256').update(bytes).digest('hex');
/** A loopback server for the conformance check: `/echo` hashes and echoes the bytes it got, `/error` answers a JSON 500, `/hang` never answers. */
async function conformanceServer(hits) {
    const server = node_http_1.default.createServer((req, res) => {
        const chunks = [];
        hits.push({ path: req.url ?? '', closed: new Promise((resolve) => req.socket.once('close', () => resolve())) });
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
            const body = Buffer.concat(chunks);
            if (req.url === '/hang')
                return;
            if (req.url === '/error')
                return void res.writeHead(500, { 'content-type': 'application/json' }).end('{"ok":false,"description":"boom \u00e9"}');
            res.writeHead(200, { 'content-type': 'application/octet-stream', 'x-received-sha256': sha256(body), 'x-received-length': String(body.length) }).end(body);
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    return { origin: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
const conformanceRequest = (url, extra) => ({ method: 'POST', url, sourceId: 'conformance:test', timeoutMs: 10_000, ...extra });
/**
 * The conformance check of an `HttpClient` (docs/connectors.md §3: the contract every connector relies on; run it on a host
 * adapter over `throttledFetch` too). The client must reach a LOOPBACK address (a guarded client is built with `allowPrivate`).
 * It sends `bodyBytes` exactly (non-UTF-8 bytes included), returns `bytes` for a `responseType: 'bytes'` 2xx and decodes a
 * non-2xx body as text, and honours `signal`: aborted mid-exchange, it answers `TIMEOUT` at once and the connection is closed
 * (the server sees it), and an already aborted signal sends nothing.
 */
async function assertHttpClientConformance(client) {
    const hits = [];
    const server = await conformanceServer(hits);
    try {
        const sent = await client.request(conformanceRequest(`${server.origin}/echo`, { bodyBytes: CONFORMANCE_BYTES, responseType: 'bytes', headers: { 'content-type': 'application/octet-stream' } }));
        strict_1.default.equal(sent.status, 200, 'a 2xx answer');
        strict_1.default.equal(sent.headers['x-received-sha256'], sha256(CONFORMANCE_BYTES), 'bodyBytes must reach the server byte for byte (never UTF-8 re-encoded, never `body`)');
        strict_1.default.equal(sent.headers['x-received-length'], String(CONFORMANCE_BYTES.length));
        strict_1.default.ok(sent.bytes instanceof Uint8Array, 'a 2xx answer to responseType "bytes" must come back as `bytes`');
        strict_1.default.equal(sha256(sent.bytes), sha256(CONFORMANCE_BYTES), '`bytes` must be the exact body, binary-safe');
        strict_1.default.equal(sent.body, '', '`body` is empty when `bytes` carries the answer');
        const failure = await client.request(conformanceRequest(`${server.origin}/error`, { method: 'GET', responseType: 'bytes' }));
        strict_1.default.equal(failure.status, 500);
        strict_1.default.equal(failure.bytes, undefined, 'a non-2xx answer is text, never `bytes`');
        strict_1.default.equal(failure.body, '{"ok":false,"description":"boom é"}', 'a non-2xx body is decoded as UTF-8 text');
        const early = new AbortController();
        early.abort();
        const before = hits.length;
        const refused = await client.request(conformanceRequest(`${server.origin}/hang`, { method: 'GET', signal: early.signal }));
        strict_1.default.equal(refused.error, 'TIMEOUT', 'an already aborted signal ends the call as TIMEOUT');
        await new Promise((resolve) => setTimeout(resolve, 50));
        strict_1.default.equal(hits.length, before, 'an already aborted signal sends nothing');
        const live = new AbortController();
        const started = Date.now();
        const pending = client.request(conformanceRequest(`${server.origin}/hang`, { method: 'GET', timeoutMs: 30_000, signal: live.signal }));
        setTimeout(() => live.abort(), 50);
        const aborted = await pending;
        strict_1.default.equal(aborted.error, 'TIMEOUT', 'an aborted signal ends the call as TIMEOUT (not NETWORK)');
        strict_1.default.ok(Date.now() - started < 5_000, 'the call ended at the abort, not at its 30 s deadline');
        const hung = hits.find((hit) => hit.path === '/hang');
        strict_1.default.ok(hung !== undefined, 'the request reached the server');
        await Promise.race([hung.closed, new Promise((_resolve, reject) => setTimeout(() => reject(new Error('the connection of an aborted request stayed open')), 5_000).unref())]);
    }
    finally {
        await server.close();
    }
}

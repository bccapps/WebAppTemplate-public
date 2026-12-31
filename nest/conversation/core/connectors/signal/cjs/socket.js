"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SignalSocketTransport = void 0;
Object.defineProperty(exports, "connectSignalTransport", { enumerable: true, get: function () { return connectSignalTransport; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The reference transport: a client of the daemon's JSON-RPC socket (one JSON object per line), over a Unix socket or an opted-in
// loopback TCP socket. It does NOT start `signal-cli` (the host does) and opens nothing but this one connection. Safety:
//  - a Unix socket is used only if it is a socket, owned by this user (or `trustedOwnerUid`), writable by nobody else but the group
//    `trustedGid` (never by others), in a folder under the same rules, with no folder above it writable by others without the sticky
//    bit (`socketSafety.ts`; `UNSAFE_ENDPOINT` otherwise): a socket anyone can write to is a socket anyone can send through;
//  - lines are bounded (`LineReader`; only the answer of a call that names `maxReplyBytes` may be longer, while it is awaited), the buffer of notifications is bounded in lines and bytes (the excess is DROPPED AND COUNTED,
//    newest first, so a flood of messages cannot grow memory nor starve the reader), a garbled line is dropped and counted;
//  - a response is matched by the numeric `id` of its request, so a notification can never be taken for one (nor the reverse).
// It reconnects on the next `drain` / `call` after the connection is lost, until `close()`, which is FINAL. Nothing is logged; no
// error carries the path. Receive modes: `on-connection` (default: the transport subscribes to nothing and the daemon pushes, whether it
// runs `--receive-mode on-start`, signal-cli's own default, or `on-connection`); `manual` subscribes with `subscribeReceive` after every
// (re)connect (a subscription is bound to its connection; the daemon accepts it in ALL its modes, so a line that subscribes to a daemon not in
// manual mode may get each message in both shapes) and keeps only the integer id; `subscribeAccount` names the one account a line subscribes to
// on a multi-account daemon (else the line is subscribed to every account); a line with `receives: false` never subscribes and never buffers
// a notification (a send-only line). A call in flight belongs to its connection: a late `close` of an earlier one never fails a later one.
const node_fs_1 = require("node:fs");
const node_net_1 = require("node:net");
const endpoint_js_1 = require("./endpoint.js");
const ids_js_1 = require("./ids.js");
const lineReader_js_1 = require("./lineReader.js");
const socketSafety_js_1 = require("./socketSafety.js");
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** The options of the receive mode, checked at construction (an error never echoes the value). */
function checkReceiveOptions(options) {
    if (options.receiveMode !== undefined && options.receiveMode !== 'on-connection' && options.receiveMode !== 'manual')
        throw new Error("SignalSocketTransport: receiveMode is 'on-connection' or 'manual'");
    if (options.receives !== undefined && typeof options.receives !== 'boolean')
        throw new Error('SignalSocketTransport: receives is a boolean');
    if (options.subscribeAccount !== undefined && !(0, ids_js_1.isPhoneNumber)(options.subscribeAccount))
        throw new Error('SignalSocketTransport: subscribeAccount is a phone number in E.164 form');
}
/** The subscription id of a `subscribeReceive` answer: a non-negative safe integer in `result`; null for anything else (an error answer has none). */
function subscriptionIdOf(line) {
    try {
        const answer = JSON.parse(line);
        if (!isRecord(answer))
            return null;
        return typeof answer.result === 'number' && Number.isSafeInteger(answer.result) && answer.result >= 0 ? answer.result : null;
    }
    catch {
        return null;
    }
}
class SignalSocketTransport {
    #endpoint;
    #o;
    #subscribeParams;
    #trust;
    #lines = [];
    #waiters = new Set();
    #pending = new Map();
    #bytes = 0;
    #dropped = 0;
    #nextId = 1;
    #closed = false;
    #subscription = null;
    #socket = null;
    #connecting = null;
    constructor(endpoint, options = {}) {
        (0, socketSafety_js_1.checkTrust)(options);
        checkReceiveOptions(options);
        this.#endpoint = endpoint;
        this.#trust = { ...(options.trustedOwnerUid === undefined ? {} : { trustedOwnerUid: options.trustedOwnerUid }), ...(options.trustedGid === undefined ? {} : { trustedGid: options.trustedGid }) };
        this.#o = { maxLineBytes: options.maxLineBytes ?? 256 * 1024, maxBufferedLines: options.maxBufferedLines ?? 1000, maxBufferedBytes: options.maxBufferedBytes ?? 4 * 1024 * 1024, connectTimeoutMs: options.connectTimeoutMs ?? 5000, receiveMode: options.receiveMode ?? 'on-connection', receives: options.receives ?? true };
        this.#subscribeParams = options.subscribeAccount === undefined ? undefined : { account: options.subscribeAccount };
    }
    /** Notification lines held for the next drain (always 0 after `close()`: message plaintext is not kept). */
    get buffered() {
        return this.#lines.length;
    }
    /** The id of the current `subscribeReceive` subscription (`manual` mode, a receiving line), or null: nothing else of the answer is kept. */
    get subscription() {
        return this.#subscription;
    }
    /**
     * FINAL. Closes the connection (pending calls end `DISCONNECTED`, waiting drains are released) and forgets the buffered lines (message plaintext
     * is not kept past the line); a connection being opened is destroyed when it completes; afterwards `call` and `drain` answer `UNREACHABLE`
     * without touching the network.
     */
    close() {
        this.#closed = true;
        this.#subscription = null;
        this.#lines.length = 0;
        this.#bytes = 0;
        const socket = this.#socket;
        this.#socket = null;
        socket?.destroy();
        this.#release(null);
    }
    async drain(options) {
        const connected = await this.#connect();
        if (this.#lines.length === 0) {
            if (connected !== 'ok')
                return { ok: false, code: connected };
            if (options.waitMs > 0)
                await this.#waitForLine(options.waitMs);
        }
        if (this.#closed)
            return { ok: false, code: 'UNREACHABLE' };
        const lines = this.#lines.splice(0, Math.max(1, options.maxLines));
        this.#bytes = this.#lines.reduce((sum, line) => sum + Buffer.byteLength(line, 'utf8'), 0);
        const dropped = this.#dropped;
        this.#dropped = 0;
        return { ok: true, lines, dropped };
    }
    async call(request) {
        const connected = await this.#connect();
        const socket = this.#socket;
        if (connected !== 'ok' || socket === null)
            return { ok: false, code: connected === 'ok' ? 'UNREACHABLE' : connected };
        return this.#request(socket, request.method, request.params, request.timeoutMs, request.maxReplyBytes);
    }
    /** One JSON-RPC request on `socket` and the response line of its id (`params` left out when undefined). */
    #request(socket, method, params, timeoutMs, maxReplyBytes = 0) {
        const id = this.#nextId++;
        return new Promise((resolve) => {
            const timer = setTimeout(() => this.#settle(id, { ok: false, code: 'TIMEOUT' }), timeoutMs);
            this.#pending.set(id, {
                socket,
                maxReplyBytes,
                settle: (reply) => {
                    clearTimeout(timer);
                    resolve(reply);
                },
            });
            socket.write(`${JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }), id })}\n`, (error) => {
                if (error)
                    this.#settle(id, { ok: false, code: 'DISCONNECTED' });
            });
        });
    }
    /** The calls written on `socket` (every call when null: the final `close()`) end `DISCONNECTED`; waiting drains are released. Another connection's calls are untouched. */
    #release(socket) {
        for (const [id, pending] of [...this.#pending]) {
            if (socket === null || pending.socket === socket)
                this.#settle(id, { ok: false, code: 'DISCONNECTED' });
        }
        for (const wake of [...this.#waiters])
            wake();
    }
    #settle(id, reply) {
        const pending = this.#pending.get(id);
        this.#pending.delete(id);
        pending?.settle(reply);
    }
    #waitForLine(ms) {
        return new Promise((resolve) => {
            const done = () => {
                clearTimeout(timer);
                this.#waiters.delete(done);
                resolve();
            };
            const timer = setTimeout(done, ms);
            this.#waiters.add(done);
        });
    }
    #onLine(line) {
        let message;
        try {
            message = JSON.parse(line);
        }
        catch {
            this.#dropped += 1;
            return;
        }
        if (!isRecord(message))
            return;
        const id = message.method === undefined && typeof message.id === 'number' ? message.id : null;
        if (this.#isTooLong(line, id)) {
            this.#dropped += 1;
            return;
        }
        if (message.method === 'receive')
            return this.#buffer(line);
        if (id !== null)
            this.#settle(id, { ok: true, line });
    }
    /** A line above the usual bound is only ever the answer of a call that asked for one: a notification keeps the usual bound. */
    #isTooLong(line, id) {
        const size = Buffer.byteLength(line, 'utf8');
        return size > this.#o.maxLineBytes && (id === null || size > (this.#pending.get(id)?.maxReplyBytes ?? 0));
    }
    /** The line bound of one connection now: the usual one, or more while a call written on it awaits a long answer. */
    #lineBound(socket) {
        let bound = this.#o.maxLineBytes;
        for (const pending of this.#pending.values())
            if (pending.socket === socket && pending.maxReplyBytes > bound)
                bound = pending.maxReplyBytes;
        return bound;
    }
    #buffer(line) {
        if (!this.#o.receives) {
            this.#dropped += 1;
            return;
        }
        const size = Buffer.byteLength(line, 'utf8');
        if (this.#lines.length >= this.#o.maxBufferedLines || this.#bytes + size > this.#o.maxBufferedBytes) {
            this.#dropped += 1;
            return;
        }
        this.#lines.push(line);
        this.#bytes += size;
        for (const wake of [...this.#waiters])
            wake();
    }
    #connect() {
        if (this.#closed)
            return Promise.resolve('UNREACHABLE');
        if (this.#connecting !== null)
            return this.#connecting;
        if (this.#socket !== null && !this.#socket.destroyed)
            return Promise.resolve('ok');
        this.#connecting = this.#open().finally(() => {
            this.#connecting = null;
        });
        return this.#connecting;
    }
    #open() {
        if (this.#endpoint.kind === 'unix' && !(0, socketSafety_js_1.isSafeUnixSocket)(this.#endpoint.path, this.#trust))
            return Promise.resolve(existsAsSocket(this.#endpoint.path) ? 'UNSAFE_ENDPOINT' : 'UNREACHABLE');
        return new Promise((resolve) => {
            const socket = this.#endpoint.kind === 'unix' ? (0, node_net_1.connect)({ path: this.#endpoint.path }) : (0, node_net_1.connect)({ host: this.#endpoint.host, port: this.#endpoint.port });
            const fail = (code) => {
                socket.destroy();
                resolve(code);
            };
            socket.setTimeout(this.#o.connectTimeoutMs, () => fail('UNREACHABLE'));
            socket.once('error', () => fail('UNREACHABLE'));
            socket.once('connect', () => {
                if (this.#closed)
                    return fail('UNREACHABLE');
                if (socket.remoteAddress !== undefined && !(0, endpoint_js_1.isLoopbackLiteral)(socket.remoteAddress.replace(/^::ffff:/, '')))
                    return fail('UNSAFE_ENDPOINT');
                void this.#ready(socket).then(resolve);
            });
        });
    }
    /** Attaches the connection; in `manual` mode a receiving line subscribes BEFORE anyone uses it, and a refused subscription ends the connection. */
    async #ready(socket) {
        this.#attach(socket);
        if (this.#o.receiveMode !== 'manual' || !this.#o.receives)
            return 'ok';
        const reply = await this.#request(socket, 'subscribeReceive', this.#subscribeParams, this.#o.connectTimeoutMs);
        const id = reply.ok ? subscriptionIdOf(reply.line) : null;
        if (id !== null && !this.#closed && this.#socket === socket) {
            this.#subscription = id;
            return 'ok';
        }
        if (this.#socket === socket)
            this.#socket = null;
        socket.destroy();
        return 'UNREACHABLE';
    }
    #attach(socket) {
        socket.setTimeout(0);
        socket.unref();
        socket.removeAllListeners('error');
        socket.on('error', () => undefined);
        // One reader per connection: the half line a lost connection left behind must never be glued to the first line of the next one.
        const reader = new lineReader_js_1.LineReader(() => this.#lineBound(socket), (line) => this.#onLine(line), () => void (this.#dropped += 1));
        socket.on('data', (chunk) => reader.push(chunk));
        socket.once('close', () => {
            if (this.#socket === socket) {
                this.#socket = null;
                this.#subscription = null;
            }
            this.#release(socket);
        });
        this.#socket = socket;
    }
}
Object.defineProperty(exports, "SignalSocketTransport", { enumerable: true, get: function () { return SignalSocketTransport; } });
function existsAsSocket(path) {
    try {
        return (0, node_fs_1.lstatSync)(path).isSocket();
    }
    catch {
        return false;
    }
}
/**
 * The reference transport for an endpoint written `unix:/absolute/path` (recommended) or, with `allowTcpLoopback: true`,
 * `tcp:127.0.0.1:7583`. Throws (without echoing the value) for anything that is not local: see `parseSignalEndpoint`.
 */
function connectSignalTransport(spec, options = {}) {
    return new SignalSocketTransport((0, endpoint_js_1.parseSignalEndpoint)(spec, options), options);
}

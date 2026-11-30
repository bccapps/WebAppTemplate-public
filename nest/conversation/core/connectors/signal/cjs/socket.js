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
//  - lines are bounded (`LineReader`), the buffer of notifications is bounded in lines and bytes (the excess is DROPPED AND COUNTED,
//    newest first, so a flood of messages cannot grow memory nor starve the reader), a garbled line is dropped and counted;
//  - a response is matched by the numeric `id` of its request, so a notification can never be taken for one (nor the reverse).
// It reconnects on the next `drain` / `call` after the connection is lost. Nothing is logged; no error carries the path.
const node_fs_1 = require("node:fs");
const node_net_1 = require("node:net");
const endpoint_js_1 = require("./endpoint.js");
const lineReader_js_1 = require("./lineReader.js");
const socketSafety_js_1 = require("./socketSafety.js");
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
class SignalSocketTransport {
    #endpoint;
    #o;
    #trust;
    #lines = [];
    #waiters = new Set();
    #pending = new Map();
    #bytes = 0;
    #dropped = 0;
    #nextId = 1;
    #socket = null;
    #connecting = null;
    constructor(endpoint, options = {}) {
        (0, socketSafety_js_1.checkTrust)(options);
        this.#endpoint = endpoint;
        this.#trust = { ...(options.trustedOwnerUid === undefined ? {} : { trustedOwnerUid: options.trustedOwnerUid }), ...(options.trustedGid === undefined ? {} : { trustedGid: options.trustedGid }) };
        this.#o = { maxLineBytes: options.maxLineBytes ?? 256 * 1024, maxBufferedLines: options.maxBufferedLines ?? 1000, maxBufferedBytes: options.maxBufferedBytes ?? 4 * 1024 * 1024, connectTimeoutMs: options.connectTimeoutMs ?? 5000 };
    }
    /** Closes the connection; pending calls end `DISCONNECTED`. The transport reconnects if used again. */
    close() {
        this.#socket?.destroy();
    }
    async drain(options) {
        const connected = await this.#connect();
        if (this.#lines.length === 0) {
            if (connected !== 'ok')
                return { ok: false, code: connected };
            if (options.waitMs > 0)
                await this.#waitForLine(options.waitMs);
        }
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
        const id = this.#nextId++;
        return new Promise((resolve) => {
            const timer = setTimeout(() => this.#settle(id, { ok: false, code: 'TIMEOUT' }), request.timeoutMs);
            this.#pending.set(id, (reply) => {
                clearTimeout(timer);
                resolve(reply);
            });
            socket.write(`${JSON.stringify({ jsonrpc: '2.0', method: request.method, params: request.params, id })}\n`, (error) => {
                if (error)
                    this.#settle(id, { ok: false, code: 'DISCONNECTED' });
            });
        });
    }
    #settle(id, reply) {
        const pending = this.#pending.get(id);
        this.#pending.delete(id);
        pending?.(reply);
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
        if (message.method === 'receive')
            return this.#buffer(line);
        if (message.method === undefined && typeof message.id === 'number')
            this.#settle(message.id, { ok: true, line });
    }
    #buffer(line) {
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
        if (this.#socket !== null && !this.#socket.destroyed)
            return Promise.resolve('ok');
        this.#connecting ??= this.#open().finally(() => {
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
                if (socket.remoteAddress !== undefined && !(0, endpoint_js_1.isLoopbackLiteral)(socket.remoteAddress.replace(/^::ffff:/, '')))
                    return fail('UNSAFE_ENDPOINT');
                this.#attach(socket);
                resolve('ok');
            });
        });
    }
    #attach(socket) {
        socket.setTimeout(0);
        socket.unref();
        socket.removeAllListeners('error');
        socket.on('error', () => undefined);
        // One reader per connection: the half line a lost connection left behind must never be glued to the first line of the next one.
        const reader = new lineReader_js_1.LineReader(this.#o.maxLineBytes, (line) => this.#onLine(line), () => void (this.#dropped += 1));
        socket.on('data', (chunk) => reader.push(chunk));
        socket.once('close', () => {
            if (this.#socket === socket)
                this.#socket = null;
            for (const id of [...this.#pending.keys()])
                this.#settle(id, { ok: false, code: 'DISCONNECTED' });
            for (const wake of [...this.#waiters])
                wake();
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

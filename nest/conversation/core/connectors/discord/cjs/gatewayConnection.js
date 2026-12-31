"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// ONE connection to Discord's Gateway, from the socket's opening to its end (docs.discord.com events/gateway, read 2026-12-26): Hello
// (op 10) starts the heartbeat (the first after `interval × random`, then every `interval`) and sends the handshake the line chose
// (Identify or Resume); READY or RESUMED makes it ready; an unacknowledged heartbeat, Reconnect (op 7), Invalid Session (op 9) or a
// deadline ends it. It is ended ONCE, with a cause, and closed with a code that is neither 1000 nor 1001: those two would invalidate the
// session, any other leaves it to be resumed. The heartbeat has its own timers: it never waits for the host's poll. A frame that is
// too long or not JSON is counted and skipped. Nothing is logged; no cause carries a payload (the Identify and Resume payloads hold the token).
Object.defineProperty(exports, "__esModule", { value: true });
exports.GatewayConnection = exports.MAX_FRAME_CHARS = exports.READY_TIMEOUT_MS = exports.RESUMABLE_CLOSE = void 0;
/** The close code the line ends a connection with: the session stays resumable (any code but 1000 and 1001). */
exports.RESUMABLE_CLOSE = 4900;
/** From the opening of the socket to READY or RESUMED, ms. */
exports.READY_TIMEOUT_MS = 20_000;
/** A frame longer than this (UTF-16 units) is skipped and counted. */
exports.MAX_FRAME_CHARS = 1024 * 1024;
const MIN_HEARTBEAT_MS = 1_000;
const MAX_HEARTBEAT_MS = 600_000;
const OP_DISPATCH = 0;
const OP_HEARTBEAT = 1;
const OP_VOICE_STATE = 4;
const OP_RECONNECT = 7;
const OP_INVALID_SESSION = 9;
const OP_HELLO = 10;
const OP_HEARTBEAT_ACK = 11;
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** One frame as an object, or null (binary, too long, not JSON, not an object). */
function readFrame(data) {
    if (typeof data !== 'string' || data.length > exports.MAX_FRAME_CHARS)
        return null;
    try {
        const frame = JSON.parse(data);
        return isRecord(frame) ? frame : null;
    }
    catch {
        return null;
    }
}
function heartbeatMsOf(hello) {
    const interval = isRecord(hello) ? hello.heartbeat_interval : undefined;
    const ms = typeof interval === 'number' && Number.isFinite(interval) ? interval : 41_250;
    return Math.min(Math.max(ms, MIN_HEARTBEAT_MS), MAX_HEARTBEAT_MS);
}
class GatewayConnection {
    #o;
    #ready;
    #settle = () => undefined;
    #socket = null;
    #heartbeat = null;
    #deadline = null;
    #greeted = false;
    #acknowledged = true;
    #ended = false;
    constructor(options) {
        this.#o = options;
        this.#ready = new Promise((resolve) => {
            this.#settle = resolve;
        });
    }
    /** Opens the socket; true once READY or RESUMED came, false when the connection ended before (the cause went to `onEnd`). */
    open() {
        this.#deadline = setTimeout(() => this.end({ why: 'timeout' }), exports.READY_TIMEOUT_MS);
        try {
            const socket = this.#o.socket(this.#o.url);
            this.#socket = socket;
            socket.addEventListener('message', (event) => this.#onFrame(event.data));
            socket.addEventListener('close', (event) => this.end({ why: 'closed', code: typeof event.code === 'number' ? event.code : null }));
            // Always followed by `close`, except when the socket never opened on some implementations: ending twice is harmless.
            socket.addEventListener('error', () => this.end({ why: 'closed', code: null }));
        }
        catch {
            this.end({ why: 'closed', code: null });
        }
        return this.#ready;
    }
    /** The line saw READY or RESUMED go by. */
    markReady() {
        this.#clearDeadline();
        this.#settle(true);
    }
    /** Asks to join or leave a voice channel (op 4), the one thing sent besides the handshake and the heartbeats; false once the connection ended. */
    voiceState(d) {
        if (this.#ended)
            return false;
        this.#send({ op: OP_VOICE_STATE, d });
        return !this.#ended;
    }
    /** Ends the connection, once: timers cleared, the socket closed so that the session stays resumable, the cause told to the line. */
    end(cause) {
        if (this.#ended)
            return;
        this.#ended = true;
        this.#clearDeadline();
        if (this.#heartbeat !== null)
            clearTimeout(this.#heartbeat);
        try {
            this.#socket?.close(exports.RESUMABLE_CLOSE);
        }
        catch {
            // A socket that never opened, or already gone: there is nothing left to close.
        }
        this.#settle(false);
        this.#o.onEnd(cause);
    }
    #clearDeadline() {
        if (this.#deadline !== null)
            clearTimeout(this.#deadline);
        this.#deadline = null;
    }
    #onFrame(data) {
        if (this.#ended)
            return;
        const frame = readFrame(data);
        if (frame === null)
            return this.#o.onUnreadable();
        switch (frame.op) {
            case OP_HELLO: return this.#greet(heartbeatMsOf(frame.d));
            case OP_HEARTBEAT: return this.#beat();
            case OP_HEARTBEAT_ACK:
                this.#acknowledged = true;
                return;
            case OP_RECONNECT: return this.end({ why: 'reconnect' });
            case OP_INVALID_SESSION: return this.end({ why: 'invalid', resumable: frame.d === true });
            case OP_DISPATCH: return this.#dispatch(frame, String(data).length);
            default: return undefined;
        }
    }
    #dispatch(frame, size) {
        const { t, d, s } = frame;
        if (typeof t !== 'string' || typeof s !== 'number' || !Number.isSafeInteger(s) || s < 0)
            return this.#o.onUnreadable();
        this.#o.onDispatch({ t, d: isRecord(d) ? d : {}, s, size });
    }
    /** Hello: the handshake at once, the first heartbeat after `interval × random` (Discord asks for the jitter). A second Hello is ignored. */
    #greet(interval) {
        if (this.#greeted)
            return;
        this.#greeted = true;
        this.#send(this.#o.handshake());
        this.#schedule(interval, Math.floor(interval * Math.min(Math.max(this.#o.random(), 0), 1)));
    }
    #schedule(interval, wait) {
        if (this.#ended)
            return;
        this.#heartbeat = setTimeout(() => {
            // No acknowledgement since the last heartbeat: the connection is dead whatever the socket says.
            if (!this.#acknowledged)
                return this.end({ why: 'zombie' });
            this.#acknowledged = false;
            this.#beat();
            this.#schedule(interval, interval);
        }, wait);
        this.#heartbeat.unref();
    }
    #beat() {
        this.#send({ op: OP_HEARTBEAT, d: this.#o.seq() });
    }
    #send(payload) {
        try {
            this.#socket?.send(JSON.stringify(payload));
        }
        catch {
            this.end({ why: 'closed', code: null });
        }
    }
}
Object.defineProperty(exports, "GatewayConnection", { enumerable: true, get: function () { return GatewayConnection; } });

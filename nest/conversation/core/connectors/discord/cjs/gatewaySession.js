"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatPosition = exports.isSessionId = exports.gatewayAddress = exports.DEFAULT_GATEWAY_URL = void 0;
Object.defineProperty(exports, "gatewayHostOf", { enumerable: true, get: function () { return gatewayHostOf; } });
Object.defineProperty(exports, "parsePosition", { enumerable: true, get: function () { return parsePosition; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Where a Gateway session stands, and which addresses the bot token may be sent to. The POSITION (`dg1|<session>|<seq>|<host>`, then
// `|<intents>` for a session that carries more than direct messages: a session keeps what it was asked with for as long as it lives) is
// what a host keeps between two processes to RESUME instead of starting anew: Discord replays what came after `seq`, for as long as
// it keeps the session (« a few minutes », no figure in its docs). It names a session of the bot, no person and no message; without
// the bot token it is worth nothing. The resume address comes from the network, so it is judged like one: `wss`, a host under
// `discord.gg`, no credentials, no port.
const gatewayIntents_js_1 = require("./gatewayIntents.js");
/** The one Gateway address the line uses when Discord named none it may trust. */
exports.DEFAULT_GATEWAY_URL = 'wss://gateway.discord.gg';
const GATEWAY_HOST = /^(?:[a-z0-9-]{1,63}\.){1,4}discord\.gg$/;
const SESSION_ID = /^[A-Za-z0-9_-]{8,128}$/;
const POSITION = /^dg1\|([A-Za-z0-9_-]{8,128})\|(\d{1,15})\|([a-z0-9.-]{1,253})(?:\|(\d{1,10}))?$/;
/** The host of a Gateway address the token may go to, or null (another scheme or host, credentials, a port, not a URL). */
function gatewayHostOf(url) {
    if (typeof url !== 'string' || url.length > 512)
        return null;
    try {
        const { protocol, hostname, port, username, password } = new URL(url);
        return protocol === 'wss:' && port === '' && username === '' && password === '' && GATEWAY_HOST.test(hostname) ? hostname : null;
    }
    catch {
        return null;
    }
}
/** The address a connection is opened at: API v10, JSON, no compression. `host` was judged by `gatewayHostOf` or `parsePosition`. */
const gatewayAddress = (host) => `wss://${host}/?v=10&encoding=json`;
Object.defineProperty(exports, "gatewayAddress", { enumerable: true, get: function () { return gatewayAddress; } });
const isSessionId = (value) => typeof value === 'string' && SESSION_ID.test(value);
Object.defineProperty(exports, "isSessionId", { enumerable: true, get: function () { return isSessionId; } });
/** The position as one opaque visible-ASCII word (at most 512 characters: what a host's store keeps). */
const formatPosition = (session) => `dg1|${session.id}|${session.seq}|${session.host}${session.intents === gatewayIntents_js_1.GATEWAY_INTENTS ? '' : `|${session.intents}`}`;
Object.defineProperty(exports, "formatPosition", { enumerable: true, get: function () { return formatPosition; } });
/** The session a stored position names, or null for anything `formatPosition` did not write (the line then starts a new session). */
function parsePosition(position) {
    const match = typeof position === 'string' ? POSITION.exec(position) : null;
    if (match === null)
        return null;
    const [, id = '', seq = '', host = '', intents] = match;
    return GATEWAY_HOST.test(host) ? { id, seq: Number(seq), host, intents: intents === undefined ? gatewayIntents_js_1.GATEWAY_INTENTS : Number(intents) } : null;
}

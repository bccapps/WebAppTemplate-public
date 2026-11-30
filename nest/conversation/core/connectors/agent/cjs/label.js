"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "cleanAgentName", { enumerable: true, get: function () { return cleanAgentName; } });
Object.defineProperty(exports, "senderLabelOf", { enumerable: true, get: function () { return senderLabelOf; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The display name of an inbound sender (`senderLabel`): `<peer label> / <agent>`. The PEER comes first and is never cut: the
// peer label is the administrator's, the agent part is whatever the peer's agent wrote about itself. A host binding interface
// shows a label cut at `SENDER_LABEL_MAX` code points (the framework's cap), so the agent part is the one that gives way: an
// agent cannot push the peer out of the label, nor fake a peer with `@` or `/`, nor hide behind zero-width or bidi characters.
const index_js_1 = require("../../core/cjs/index.js");
const SEPARATOR = ' / ';
// Format characters (zero-width, bidi, soft hyphen), controls, line and paragraph separators, lone surrogates, and what the
// label uses as syntax: `@`, `/`, `\` and their look-alikes (fraction slash, division slash, big solidus, full-width, small @).
const NAME_DROPPED = /[\p{Cf}\p{Cc}\p{Zl}\p{Zp}\p{Cs}@/\\⁄∕⧸／＼＠﹫]/gu;
/** The agent's own name made inert: no invisible character, no syntax character, blanks folded, trimmed. */
function cleanAgentName(raw) {
    return raw.replace(NAME_DROPPED, '').replace(/\s+/g, ' ').trim();
}
/**
 * `<peer label> / <agent>` within `SENDER_LABEL_MAX` code points, the peer part intact. The agent part is its cleaned label,
 * else its cleaned id, cut to what is left; when nothing is left (or the agent has no readable name) the label is the peer's alone.
 */
function senderLabelOf(peerLabel, agentLabel, agentId) {
    const room = index_js_1.SENDER_LABEL_MAX - Array.from(peerLabel).length - SEPARATOR.length;
    const name = cleanAgentName(agentLabel ?? '') || cleanAgentName(agentId);
    const agent = room < 1 ? '' : Array.from(name).slice(0, room).join('').trim();
    return agent === '' ? peerLabel : `${peerLabel}${SEPARATOR}${agent}`;
}

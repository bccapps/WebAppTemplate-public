"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LegacyVerifier = exports.LEGACY_KEY_BYTES = exports.LEGACY_PREFIX = void 0;
Object.defineProperty(exports, "isLegacyData", { enumerable: true, get: function () { return isLegacyData; } });
Object.defineProperty(exports, "parseLegacyCallback", { enumerable: true, get: function () { return parseLegacyCallback; } });
Object.defineProperty(exports, "checkedLegacyPolicy", { enumerable: true, get: function () { return checkedLegacyPolicy; } });
Object.defineProperty(exports, "verifyLegacyPress", { enumerable: true, get: function () { return verifyLegacyPress; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The legacy `ix:` buttons of vx-public (`interaction/pure/telegramCallback.ts`), READ-ONLY during the migration to the
// signed `x1` format (docs/connectors.md §4): a message sent before the switch keeps its buttons, so a press of one is still
// understood, but this connector never writes one. `callback_data` = `ix:<cardKey>:<i>:<mac>` (cardKey 12 base64url
// characters, i the action index 0-3, mac the first 8 base64url characters of HMAC-SHA256(key, "ix|<botRef>|<cardKey>|<i>")).
// Order as in `resolvePress`: shape, then MAC (constant time), then the migration cutoff, all before anything is read; the
// card behind `cardKey` and its binding stay the host's (its own table, `pressMatchesBinding`). The old format signs no
// expiry of its own, so the policy is a hard cutoff the host sets (`acceptUntilMs`), plus whatever expiry the host's card
// row has: past the cutoff every `ix:` press is refused, whatever its MAC says.
const index_js_1 = require("../../core/cjs/index.js");
exports.LEGACY_PREFIX = 'ix:';
const PATTERN = /^ix:([A-Za-z0-9_-]{12}):([0-3]):([A-Za-z0-9_-]{8})$/;
const MAC_CHARS = 8;
/** True for data in the legacy format's namespace (well-formed or not): the host routes by prefix. */
function isLegacyData(data) {
    return data.startsWith(exports.LEGACY_PREFIX);
}
/** The parts of a well-formed `ix:` callback, or null. */
function parseLegacyCallback(data) {
    const match = PATTERN.exec(data);
    if (match === null)
        return null;
    return { cardKey: match[1] ?? '', index: Number(match[2]), mac: match[3] ?? '' };
}
/** The key length vx-public derives (`InteractionKeyService.callbackKey()`: HKDF-SHA256, 32 bytes); a shorter key is refused. */
exports.LEGACY_KEY_BYTES = 32;
function macOf(key, botRef, cardKey, index) {
    return (0, index_js_1.hmacBase64url)(key, `ix|${botRef}|${cardKey}|${index}`).slice(0, MAC_CHARS);
}
/** A policy a press may be judged by; throws (a setup error, never at run time) on a key shorter than vx-public's or an empty `botRef`. */
function checkedLegacyPolicy(policy) {
    if (!(policy.key instanceof Uint8Array) || policy.key.length < exports.LEGACY_KEY_BYTES)
        throw new Error(`LegacyPolicy: the callback key is ${exports.LEGACY_KEY_BYTES} bytes or more`);
    if (typeof policy.botRef !== 'string' || policy.botRef === '')
        throw new Error('LegacyPolicy: botRef is required');
    return policy;
}
/** The legacy verifier of one policy: the policy is checked ONCE, at construction. */
class LegacyVerifier {
    #policy;
    constructor(policy) {
        this.#policy = checkedLegacyPolicy(policy);
    }
    verify(data, nowMs) {
        return verifyChecked(this.#policy, data, nowMs);
    }
}
Object.defineProperty(exports, "LegacyVerifier", { enumerable: true, get: function () { return LegacyVerifier; } });
/** `new LegacyVerifier(policy).verify(data, nowMs)` in one call: throws on a bad policy, otherwise never. */
function verifyLegacyPress(policy, data, nowMs) {
    return verifyChecked(checkedLegacyPolicy(policy), data, nowMs);
}
/** Checks a legacy press WITHOUT reading anything: shape, signature (this bot's `botRef` and key), then the cutoff. */
function verifyChecked(policy, data, nowMs) {
    const callback = parseLegacyCallback(data);
    if (callback === null)
        return { ok: false, code: 'MALFORMED' };
    if (!(0, index_js_1.constantTimeEqual)(callback.mac, macOf(policy.key, policy.botRef, callback.cardKey, callback.index)))
        return { ok: false, code: 'BAD_MAC' };
    if (!Number.isFinite(policy.acceptUntilMs) || nowMs >= policy.acceptUntilMs)
        return { ok: false, code: 'EXPIRED' };
    return { ok: true, cardKey: callback.cardKey, index: callback.index };
}

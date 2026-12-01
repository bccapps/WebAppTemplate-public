"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Redaction before output (RB3 e, plan §7). A plan projected by the core is already masked (`project` runs every text
// through `mask_known_secrets`, core/src/util/secrets.rs); the registry masks it again with the host's `Redactor` before
// `execute` (defence in depth: a plan built by hand, a connector's own legend) and the tracer refuses any value the
// redactor would change. `maskKnownSecrets` below is the TypeScript ORIGINAL the core's Rust function was ported from
// (vx-public `nest/interaction/utils/maskKnownSecrets.ts`, MIT, same owner), same patterns in the same order: the
// core's `util maskSecrets` (contract 1.4.0; the Discord and Meta token shapes since 1.5.0) gives a host that has the core the same masking through the facade; this
// copy is the default for hosts without WASM, and test/redaction.test.ts pins both implementations to the same outputs
// (`util maskSecrets`) so they cannot drift. The copy is LINEAR on hostile input: the private-key pattern of the original
// (`BEGIN … [\s\S]*? … END`) is quadratic on a text with many `BEGIN` markers and no `END` (each marker scans to the end),
// so the key block is found by `maskPrivateKeys` below instead; the JWT pattern starts at the start of a run of its alphabet
// (look-behind), not at a `\b`, which fires after every `-` of the alphabet and made `eyJ-eyJ-…` quadratic (the Rust copy, which
// has no look-behind, captures the boundary character and masks group 1 only: the same spans); the Meta token is `EAA` + 80 or
// more alphanumerics (real Graph tokens are about 150 to 250 characters) that is neither preceded nor followed by a base64
// character (`+`, `/`, `=` included), so base64 data (an embedded audio file) is not taken for one. vx-public's
// `maskKnownSecrets` has the same patterns and the same linearity (docs/connectors.md §5.5).
Object.defineProperty(exports, "__esModule", { value: true });
exports.SECRET_MASK = void 0;
Object.defineProperty(exports, "maskKnownSecrets", { enumerable: true, get: function () { return maskKnownSecrets; } });
Object.defineProperty(exports, "redactDeep", { enumerable: true, get: function () { return redactDeep; } });
Object.defineProperty(exports, "fixtureLeaks", { enumerable: true, get: function () { return fixtureLeaks; } });
/** What replaces a masked secret (core: `SECRET_MASK`). */
exports.SECRET_MASK = '[secret hidden]';
const TOKEN_PATTERNS = [
    /\bsk-[A-Za-z0-9_-]{20,}/g, // OpenAI, Anthropic (`sk-ant-…`), OpenRouter (`sk-or-…`), DeepSeek
    /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g, // Stripe secret / restricted keys
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, // GitHub
    /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
    /\bglpat-[A-Za-z0-9_-]{20,}/g, // GitLab
    /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
    /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
    /\bAIza[0-9A-Za-z_-]{35}/g, // Google API key
    /\bac_live_[A-Za-z0-9_-]{16,}/g, // AgentHub API keys
    /\bwhsec_[A-Za-z0-9_-]{16,}/g, // webhook signing keys
    /\b\d{6,12}:[A-Za-z0-9_-]{30,}/g, // Telegram bot token (`<bot id>:<secret>`)
    /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT, from the start of a run (`\b` also fires after each `-`: quadratic on `eyJ-eyJ-…`)
    // Discord bot token (contract 1.5.0): `<base64url of the bot's user id>.<6 characters>.<27 or more>`; the first part is the base64url of a
    // decimal snowflake, so it starts with `M`, `N` or `O` and has 23 to 26 characters.
    /\b[MNO][A-Za-z0-9_-]{22,25}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}/g,
    /(?<![A-Za-z0-9+/])EAA[A-Za-z0-9]{80,}(?![A-Za-z0-9+/=])/g, // Meta (Facebook, WhatsApp Cloud API) access token: never inside a base64 run
    // Synapse (Matrix) access token: `syt_<base64url of the localpart>_<20 letters>_<6 character checksum>`, at least 30 characters after the
    // prefix (a one-letter localpart is 2 base64 characters). From the start of a run of its alphabet (look-behind, as the JWT: no start after each `-`/`_`).
    /(?<![A-Za-z0-9_-])syt_[A-Za-z0-9_-]{30,}/g,
];
/** `Authorization: Bearer <token>`: the scheme stays readable. */
const AUTH_HEADER = /\b(Bearer|Basic|Token)(\s+)([A-Za-z0-9._~+/=-]{20,})/gi;
const PRIVATE_KEY_BEGIN = /-----BEGIN [A-Z ]*PRIVATE KEY-----/g;
const PRIVATE_KEY_END = /-----END [A-Z ]*PRIVATE KEY-----/g;
/**
 * Every `-----BEGIN … PRIVATE KEY----- … -----END … PRIVATE KEY-----` block replaced by `SECRET_MASK`: the same blocks as
 * the original single pattern (leftmost `BEGIN`, first `END` after it), found in one pass. A `BEGIN` with no `END` after
 * it leaves the text alone, and so does every later `BEGIN` (an `END` after a later one would be after this one too), so
 * the first failed `END` search ends the scan: linear, where the lazy `[\s\S]*?` re-scanned the rest for each marker.
 */
function maskPrivateKeys(text) {
    if (!text.includes('-----BEGIN '))
        return text;
    let out = '';
    let position = 0;
    for (;;) {
        PRIVATE_KEY_BEGIN.lastIndex = position;
        const begin = PRIVATE_KEY_BEGIN.exec(text);
        if (begin === null)
            break;
        PRIVATE_KEY_END.lastIndex = begin.index + begin[0].length;
        const end = PRIVATE_KEY_END.exec(text);
        if (end === null)
            break;
        out += text.slice(position, begin.index) + exports.SECRET_MASK;
        position = end.index + end[0].length;
    }
    return out + text.slice(position);
}
/** `text` with every well-known key / token shape replaced by `SECRET_MASK` (the default `Redactor`). Linear. */
function maskKnownSecrets(text) {
    let out = maskPrivateKeys(text);
    for (const pattern of TOKEN_PATTERNS)
        out = out.replace(pattern, exports.SECRET_MASK);
    return out.replace(AUTH_HEADER, (_match, scheme, space) => `${scheme}${space}${exports.SECRET_MASK}`);
}
/** Every string of a JSON-shaped value through `redact` (keys untouched); other values as they are. */
function mapStrings(value, redact) {
    if (typeof value === 'string')
        return redact(value);
    if (Array.isArray(value))
        return value.map((item) => mapStrings(item, redact));
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStrings(item, redact)]));
    }
    return value;
}
/**
 * A copy of a contract value (a `RenderPlan`) with every string masked: chunks, labels, block texts, attachment names,
 * ids. Masking is idempotent and only touches secret shapes, so an already masked plan comes back equal.
 */
function redactDeep(value, redact) {
    return mapStrings(value, redact);
}
const LEAK_SHAPES = [
    ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/],
    ['phone', /\+\d[\d ().-]{7,}\d/],
];
/**
 * What an anonymised fixture must not contain (docs/connectors.md §6): known secret shapes, e-mail addresses (other
 * than `@example.org` / `@example.com` / `.invalid`) and international phone numbers. Returns the kinds found.
 */
function fixtureLeaks(text) {
    const found = [];
    if (maskKnownSecrets(text) !== text)
        found.push('secret');
    const scrubbed = text.replace(/@example\.(?:org|com)\b/g, '').replace(/@[A-Za-z0-9.-]+\.invalid\b/g, '');
    for (const [kind, shape] of LEAK_SHAPES)
        if (shape.test(scrubbed))
            found.push(kind);
    return found;
}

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
// (vx-public `nest/interaction/utils/maskKnownSecrets.ts`, MIT, same owner), grown since, same patterns in the same order in both: the
// core's `util maskSecrets` (contract 1.4.0; the Discord and Meta token shapes since 1.5.0) gives a host that has the core the same masking through the facade; this
// copy is the default for hosts without WASM, and test/redaction.test.ts pins both implementations to the same outputs
// (`util maskSecrets`) so they cannot drift. The copy is LINEAR on hostile input: the private-key pattern of the original
// (`BEGIN … [\s\S]*? … END`) is quadratic on a text with many `BEGIN` markers and no `END` (each marker scans to the end),
// so the key block is found by `maskPrivateKeys` below instead; a JWT is found by the hand-written scan of `maskJwts`, wherever it
// stands (glued to `session-` or `token_` included) and before every other shape (one that eats its head would leave its claims readable),
// where a `\b` start was quadratic on `eyJ-eyJ-…`: the Rust copy has the same scan; the Meta token is `EAA` + 80 or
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
/**
 * Where a token may start: a word boundary, or right after what a log or a URL glues to it, though it ends in a word
 * character: an escaped `\n` / `\r` / `\t`, an ANSI colour (its ESC often stripped already), a percent escape (core: `GLUE`).
 */
const GLUE = String.raw `\\[nrt]|\[[0-9;]{0,16}m|%[0-9A-Fa-f]{2}`;
/** The shapes known by their head; the start is kept as group 1, only the shape is masked. */
const HEADED_SHAPES = [
    /sk-[A-Za-z0-9_-]{20,}/, // OpenAI, Anthropic (`sk-ant-…`), OpenRouter (`sk-or-…`), DeepSeek
    /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/, // Stripe secret / restricted keys
    /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/, // GitHub
    /github_pat_[A-Za-z0-9_]{20,}/,
    /glpat-[A-Za-z0-9_-]{20,}/, // GitLab
    /xox[abprs]-[A-Za-z0-9-]{10,}/, // Slack
    /(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/, // AWS access key id (long-term, temporary)
    /AIza[0-9A-Za-z_-]{35}/, // Google API key
    /ac_(?:live|test)_[A-Za-z0-9_-]{16,}/, // AgentHub API keys
    /ah[refik]_[A-Za-z0-9_-]{20,}/, // AgentHub runner (`ahr_`), enrolment (`ahe_`), federation (`ahf_`), issue intake (`ahi_`) tokens
    /(?:hf_oauth_[A-Za-z0-9_-]{30,}|(?:hf_|api_org_)[A-Za-z0-9]{30,})/, // Hugging Face
    /gsk_[A-Za-z0-9]{30,}/, // Groq
    /npm_[A-Za-z0-9]{30,}/, // npm
    /xai-[A-Za-z0-9_]{30,}/, // xAI
    /pplx-[A-Za-z0-9]{30,}/, // Perplexity
    /r8_[A-Za-z0-9_-]{20,}/, // Replicate
    /(?:bot)?\d{6,12}(?::|%3[Aa])[A-Za-z0-9_-]{30,}/, // Telegram bot token (`<bot id>:<secret>`, `/bot<id>:<secret>/` in an API URL)
    // Discord bot token (contract 1.5.0): `<base64url of the bot's user id>.<6 characters>.<27 or more>`; the first part is the base64url of a
    // decimal snowflake, so it starts with `M`, `N` or `O` and has 23 to 26 characters.
    /[MNO][A-Za-z0-9_-]{22,25}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}/,
];
/** `shape` at a word boundary or after [`GLUE`], that start captured so that it is kept. */
const headed = (shape) => new RegExp(`(\\b|${GLUE})(?:${shape.source})`, 'g');
/** The start of a shape with a boundary of its own: none of `alphabet` before it, or [`GLUE`]. */
const bounded = (alphabet, shape) => new RegExp(`(^|[^${alphabet}]|${GLUE})(?:${shape})`, 'g');
const TOKEN_PATTERNS = [
    ...HEADED_SHAPES.map(headed),
    // Meta (Facebook, WhatsApp Cloud API) access token: never inside a base64 run.
    bounded('A-Za-z0-9+/', 'EAA[A-Za-z0-9]{80,}(?![A-Za-z0-9+/=])'),
    // Synapse (Matrix) access token: `syt_<base64url of the localpart>_<20 letters>_<6 character checksum>`, at least 30 characters after the
    // prefix (a one-letter localpart is 2 base64 characters). From the start of a run of its alphabet (no start after each `-`/`_`).
    bounded('A-Za-z0-9_-', 'syt_[A-Za-z0-9_-]{30,}'),
    // Webhook signing keys (Stripe, Svix: standard base64). Last: it runs through `/` and `=`, so it would eat the head of a token after them.
    headed(/whsec_[A-Za-z0-9+/=_-]{16,}/),
];
/** A mask with what the JWT scan left of a token glued to it, applied before the header rule: one mask for the whole (core: `LEFT_AFTER_A_MASK`). */
const LEFT_AFTER_A_MASK = /\[secret hidden\](?:(?::|%3[Aa])[A-Za-z0-9_-]{30,}|\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,})+/g;
/** `Authorization: Bearer <token>`: the scheme stays readable. A token a pattern has already masked in part (`hf_…_…`) is masked to its end. */
const AUTH_HEADER = /\b(Bearer|Basic|Token)(\s+)((?:[A-Za-z0-9._~+/=-]*\[secret hidden\]|[A-Za-z0-9._~+/=-]{20,})(?:[A-Za-z0-9._~+/=-]|\[secret hidden\]|(?::|%3A)[A-Za-z0-9_-]{30,})*)/gi;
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
/** A run of the JWT alphabet, read from `lastIndex`. */
const JWT_RUN = /[A-Za-z0-9_-]*/y;
/** Characters a JWT part has at least after its `eyJ` (the base64url of `{"`), and its signature in all. */
const JWT_PART_MIN = 8;
const JWT_HEAD = 'eyJ';
function runEnd(text, at) {
    JWT_RUN.lastIndex = at;
    return at + (JWT_RUN.exec(text)?.[0].length ?? 0);
}
/** The end of the part of at least `min` characters that follows a dot at `dot`, or `null`. */
function partEnd(text, dot, min) {
    if (text[dot] !== '.')
        return null;
    const end = runEnd(text, dot + 1);
    return end - dot > min ? end : null;
}
/**
 * The end of the claims and the signature of a JWT whose header ends at `at` (`.eyJ…` then `.…`), or `null`. A signature that holds an `eyJ`
 * may be the header of a token glued to it: the dotted parts that follow go too, as long as the last one holds an `eyJ`. Any other part is
 * left for its own pattern (a Telegram or Discord token after the dot).
 */
function jwtTailEnd(text, at) {
    if (!text.startsWith(JWT_HEAD, at + 1))
        return null;
    let dot = partEnd(text, at, JWT_HEAD.length + JWT_PART_MIN);
    let end = dot === null ? null : partEnd(text, dot, JWT_PART_MIN);
    while (dot !== null && end !== null && text.slice(dot, end).includes(JWT_HEAD)) {
        const further = partEnd(text, end, JWT_PART_MIN);
        if (further === null)
            break;
        [dot, end] = [end, further];
    }
    return end;
}
/**
 * Every JWT (`eyJ….eyJ….…`) replaced by `SECRET_MASK`, from the first `eyJ` of the run its header ends: what is glued before it stays.
 * Each run is read a few times at most (as a header, claims, a signature): linear. The scan of the core's `mask_jwts`.
 */
function maskJwts(text) {
    let out = '';
    let copied = 0;
    let start = text.indexOf(JWT_HEAD);
    while (start !== -1) {
        let next = runEnd(text, start);
        const end = next - start >= JWT_HEAD.length + JWT_PART_MIN ? jwtTailEnd(text, next) : null;
        if (end !== null) {
            out += text.slice(copied, start) + exports.SECRET_MASK;
            copied = next = end;
        }
        start = text.indexOf(JWT_HEAD, next);
    }
    return out + text.slice(copied);
}
/** `text` with every well-known key / token shape replaced by `SECRET_MASK` (the default `Redactor`). Linear. */
function maskKnownSecrets(text) {
    let out = maskJwts(maskPrivateKeys(text));
    for (const pattern of TOKEN_PATTERNS)
        out = out.replace(pattern, `$1${exports.SECRET_MASK}`);
    out = out.replace(LEFT_AFTER_A_MASK, exports.SECRET_MASK);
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

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectorTracer = void 0;
Object.defineProperty(exports, "looksRandom", { enumerable: true, get: function () { return looksRandom; } });
Object.defineProperty(exports, "sanitizeFields", { enumerable: true, get: function () { return sanitizeFields; } });
const redaction_js_1 = require("./redaction.js");
const KEY_SHAPE = /^[a-z][A-Za-z0-9]{0,31}$/;
const TAG_SHAPE = /^conv\.connector\.[a-z_]{1,48}$/;
const VALUE_SHAPE = /^[A-Za-z0-9_.:-]{1,64}$/;
/** Key words that name content, an address or a credential: a field whose key contains one is never written. */
const FORBIDDEN_KEY_WORDS = [
    'token', 'secret', 'password', 'passwd', 'auth', 'cookie', 'key', 'signature', 'mac', 'text', 'body', 'content',
    'args', 'url', 'link', 'address', 'email', 'phone', 'chat', 'name', 'label', 'header', 'raw', 'payload', 'data', 'html',
];
const RANDOM_RUN = /[A-Za-z0-9_-]{32,}/g;
/** A run of 32+ url-safe characters mixing lower case, upper case and digits: the shape of a random secret or code. */
function looksRandom(value) {
    for (const run of value.match(RANDOM_RUN) ?? []) {
        if (/[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run))
            return true;
    }
    return false;
}
function keyAllowed(key) {
    if (!KEY_SHAPE.test(key))
        return false;
    const lower = key.toLowerCase();
    return !FORBIDDEN_KEY_WORDS.some((word) => lower.includes(word));
}
function valueAllowed(value, redact) {
    if (typeof value === 'boolean')
        return true;
    if (typeof value === 'number')
        return Number.isFinite(value);
    return VALUE_SHAPE.test(value) && redact(value) === value && !looksRandom(value);
}
/** The fields that may be written, and how many were dropped. */
function sanitizeFields(fields, redact = redaction_js_1.maskKnownSecrets) {
    const kept = {};
    let dropped = 0;
    for (const [key, value] of Object.entries(fields)) {
        if (keyAllowed(key) && valueAllowed(value, redact))
            kept[key] = value;
        else
            dropped += 1;
    }
    return { fields: kept, dropped };
}
/** Writes sanitized traces to a sink; without a sink, nothing. Never throws. */
class ConnectorTracer {
    #sink;
    #redact;
    constructor(sink, redact = redaction_js_1.maskKnownSecrets) {
        this.#sink = sink;
        this.#redact = redact;
    }
    emit(tag, level, fields = {}) {
        if (this.#sink === undefined || !TAG_SHAPE.test(tag))
            return;
        const clean = sanitizeFields(fields, this.#redact);
        const written = clean.dropped > 0 ? { ...clean.fields, dropped: clean.dropped } : clean.fields;
        try {
            this.#sink.write({ tag, level, fields: written });
        }
        catch {
            // A broken sink never breaks a delivery.
        }
    }
}
Object.defineProperty(exports, "ConnectorTracer", { enumerable: true, get: function () { return ConnectorTracer; } });

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PreAuthenticatedDoor = void 0;
Object.defineProperty(exports, "createPreAuthenticatedDoor", { enumerable: true, get: function () { return createPreAuthenticatedDoor; } });
const ingest_js_1 = require("./ingest.js");
/** A source: an id the host chose for what it authenticated (`a2a.<key id>`), never a credential. */
const SOURCE_SHAPE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
/** Every prefix ends in one of these, so `a2a.` cannot vouch for `a2a-evil` nor `a2aevil` (RB3 L3). */
const SEPARATORS = '.:';
const MINT = Symbol('vcc.preauth.mint');
const DOORS = new WeakSet();
/**
 * The host's capability to hand bodies it authenticated itself to a connector that accepts them. Create it with
 * `createPreAuthenticatedDoor`, once, at startup. HOST ONLY: see this file's header.
 */
class PreAuthenticatedDoor {
    #prefixes;
    constructor(mint, prefixes) {
        if (mint !== MINT)
            throw new Error('PreAuthenticatedDoor: use createPreAuthenticatedDoor');
        this.#prefixes = prefixes;
        DOORS.add(this);
        Object.freeze(this);
    }
    /**
     * A body the host already authenticated (`body` is the decoded value, not bytes), parsed like a webhook's: refused
     * `NOT_SUPPORTED` when the connector does not accept pre-authenticated bodies, `BAD_SOURCE` when `source` is malformed or not
     * one the door vouches for; otherwise the same checks and the same untrusted, unidentified output as `ingestWebhook`.
     * The connector's `parseUpdate` sees `via: 'host'` and `source`.
     */
    ingest(connector, body, options) {
        if (!DOORS.has(this))
            throw new Error('PreAuthenticatedDoor: not a door of this package');
        if (connector.acceptsPreAuthenticated !== true)
            return (0, ingest_js_1.refuse)(connector, 'NOT_SUPPORTED', options.tracer);
        const { source } = options;
        if (typeof source !== 'string' || !SOURCE_SHAPE.test(source) || !this.#prefixes.some((prefix) => source.startsWith(prefix) && source.length > prefix.length)) {
            return (0, ingest_js_1.refuse)(connector, 'BAD_SOURCE', options.tracer);
        }
        return (0, ingest_js_1.parseVerified)(connector, body, 'host', options, source);
    }
}
Object.defineProperty(exports, "PreAuthenticatedDoor", { enumerable: true, get: function () { return PreAuthenticatedDoor; } });
/** Creates the door; throws (setup error) unless `sourcePrefixes` is a non-empty list of well-formed prefixes, each ending in `.` or `:`. */
function createPreAuthenticatedDoor(options) {
    const { sourcePrefixes } = options;
    const valid = Array.isArray(sourcePrefixes) && sourcePrefixes.length > 0
        && sourcePrefixes.every((prefix) => typeof prefix === 'string' && prefix.length <= 32 && SOURCE_SHAPE.test(prefix) && SEPARATORS.includes(prefix.slice(-1)));
    if (!valid)
        throw new Error('createPreAuthenticatedDoor: name the source prefixes it vouches for (1-32 characters of [A-Za-z0-9_.:-] each, ending in `.` or `:`)');
    return new PreAuthenticatedDoor(MINT, [...sourcePrefixes]);
}

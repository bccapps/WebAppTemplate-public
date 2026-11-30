"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.KitTracer = void 0;
const ID = /^[A-Za-z0-9_.:-]{1,128}$/;
/**
 * A string field is kept only when it looks like an identifier or a code; anything else is replaced. The kit's traces carry
 * ids, counts and codes (S8); this is the safety net, not the licence to pass content.
 */
function idOnly(fields) {
    const clean = {};
    for (const [key, value] of Object.entries(fields))
        clean[key] = typeof value === 'string' && !ID.test(value) ? '[redacted]' : value;
    return clean;
}
/** The kit's own traces (`conv.kit.*`), sent to the same sink as the core's relayed records. */
class KitTracer {
    sink;
    constructor(sink) {
        this.sink = sink;
    }
    info(tag, conversationId, fields = {}) {
        this.#write('info', tag, conversationId, fields);
    }
    warn(tag, conversationId, fields = {}) {
        this.#write('warn', tag, conversationId, fields);
    }
    error(tag, conversationId, fields = {}) {
        this.#write('error', tag, conversationId, fields);
    }
    #write(level, tag, conversationId, fields) {
        try {
            this.sink.write({ tag, level, fields: idOnly({ conversationId, ...fields }) }, conversationId);
        }
        catch {
            // A broken sink never breaks the cycle.
        }
    }
}
exports.KitTracer = KitTracer;

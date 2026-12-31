"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_RECEIPT_REFS = exports.DEFAULT_MAX_WEBHOOK_BYTES = void 0;
Object.defineProperty(exports, "refuse", { enumerable: true, get: function () { return refuse; } });
Object.defineProperty(exports, "parseVerified", { enumerable: true, get: function () { return parseVerified; } });
Object.defineProperty(exports, "ingestWebhook", { enumerable: true, get: function () { return ingestWebhook; } });
Object.defineProperty(exports, "ingestPolled", { enumerable: true, get: function () { return ingestPolled; } });
Object.defineProperty(exports, "withIdentity", { enumerable: true, get: function () { return withIdentity; } });
const delivery_js_1 = require("./delivery.js");
const httpAnswer_js_1 = require("./httpAnswer.js");
const inboundMeta_js_1 = require("./inboundMeta.js");
const redaction_js_1 = require("./redaction.js");
const webhook_js_1 = require("./webhook.js");
/** Bytes of a webhook body accepted before anything else (default). */
exports.DEFAULT_MAX_WEBHOOK_BYTES = 1024 * 1024;
function refuse(connector, code, tracer, detail) {
    tracer?.emit('conv.connector.inbound_refused', 'warn', { channel: connector.channel, reason: code, ...(detail === undefined ? {} : { detail }) });
    return detail === undefined ? { ok: false, code } : { ok: false, code, detail };
}
/** The shape of the cause of a failed poll: an UPPER_SNAKE word (`WEBHOOK_SET`), so a host name, an address, a chat id or a handle never fits. */
const POLL_DETAIL_SHAPE = /^[A-Z][A-Z0-9_]{1,63}$/;
/**
 * The code a failed `poll` carries: the `code` of its error, else its message, only when it is an UPPER_SNAKE word that
 * passes `isSafeCode` with the host's redactor (a fixed word, never a token, a URL, a host, a number or a sentence);
 * anything else is dropped. Undefined when none.
 */
function pollFailureCode(thrown, redact) {
    if (!(thrown instanceof Error))
        return undefined;
    const { code } = thrown;
    return [code, thrown.message].find((candidate) => typeof candidate === 'string' && POLL_DETAIL_SHAPE.test(candidate) && (0, delivery_js_1.isSafeCode)(candidate, redact));
}
function isFields(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** The input and the event fields only the host may set: a press, a reply binding (`replyTo`, `replyToCard`, `replyToAuthor`), a speaker, an `nlu`. */
function carriesHostFields(envelope) {
    if (envelope.nlu !== undefined)
        return true;
    const { input } = envelope;
    if (input === undefined)
        return false;
    if (!isFields(input))
        return true;
    return input.type === 'press' || input.replyTo !== undefined || input.replyToCard !== undefined || input.replyToAuthor !== undefined || input.speaker !== undefined;
}
/** True when the envelope names another channel or surface than the connector's, or an `updateRef` outside its namespace. */
function claimsOtherOrigin(connector, envelope) {
    if (envelope.channel !== connector.channel)
        return true;
    if (envelope.surface !== undefined && envelope.surface !== connector.profile)
        return true;
    const { updateRef } = envelope;
    return typeof updateRef !== 'string' || !updateRef.startsWith(`${connector.channel}:${connector.instance}:`);
}
/** True when the envelope left identity and trust to the host (RB3 d: external input is untrusted until the host says). */
function grantsTrust(connector, envelope, sender) {
    if (envelope.trust !== 'untrusted' || sender.assurance !== 'none' || sender.participantId !== undefined)
        return true;
    return claimsOtherOrigin(connector, envelope) || carriesHostFields(envelope);
}
/** Messages one receipt may name. */
exports.MAX_RECEIPT_REFS = 500;
/** A `receipt` names at least one message and carries no input: it is no event of the conversation. */
function isReceiptShape(update, envelope) {
    const refs = update.messageRefs;
    return envelope.input === undefined && Array.isArray(refs) && refs.length > 0 && refs.length <= exports.MAX_RECEIPT_REFS;
}
/** The envelope of an `inbound` / `press` / `receipt` (with its sender), null for the other kinds; throws on a malformed one. */
function envelopeOf(update) {
    const raw = update.type === 'inbound' ? update.inbound : update.type === 'press' || update.type === 'receipt' ? update.envelope : null;
    if (raw === null)
        return null;
    if (!isFields(raw) || !isFields(raw.sender))
        throw new Error('malformed envelope');
    if (update.type === 'press' && (typeof update.data !== 'string' || !isFields(update.origin)))
        throw new Error('malformed press');
    if (update.type === 'receipt' && !isReceiptShape(update, raw))
        throw new Error('malformed receipt');
    return { envelope: raw, sender: raw.sender };
}
/** A `ChannelTarget`: a non-empty address string and an optional thread string, nothing else. */
function isChannelTarget(value) {
    if (!isFields(value))
        return false;
    const { address, thread, ...rest } = value;
    return Object.keys(rest).length === 0 && typeof address === 'string' && address !== '' && (thread === undefined || typeof thread === 'string');
}
/** `ignored` and `handshake` carry only codes and strings the connector wrote; anything else is malformed (throws). A handshake is the answer the host will give: it passes `isHttpAnswer` as a `200` (RB3 L2). */
function checkInert(update) {
    const ok = update.type === 'ignored' ? (0, delivery_js_1.isSafeCode)(update.code) && (update.reply === undefined || isChannelTarget(update.reply))
        : update.type === 'handshake' ? typeof update.contentType === 'string' && (0, httpAnswer_js_1.isHttpAnswer)({ status: 200, body: update.response, contentType: update.contentType }) : false;
    if (!ok)
        throw new Error('malformed update');
}
/** True when one update grants trust or identity; throws when it is malformed. */
function grantsTrustOrThrows(connector, update) {
    if (!isFields(update))
        throw new Error('malformed update');
    if (update.answer !== undefined && !(0, httpAnswer_js_1.isHttpAnswer)(update.answer))
        throw new Error('malformed answer');
    const found = envelopeOf(update);
    if (found === null) {
        checkInert(update);
        return false;
    }
    return grantsTrust(connector, found.envelope, found.sender);
}
/** A `ParseContext` whose `refOf` records every ref it hands out, to check that the parse emits no other ref. */
function recordingContext(context, produced) {
    return {
        ...context,
        refOf: (rawId) => {
            const ref = context.refOf(rawId);
            produced.add(ref);
            return ref;
        },
    };
}
/** The message refs an update carries, whatever its kind. */
function messageRefsOf(update) {
    if (update.type === 'receipt')
        return [...update.messageRefs];
    return update.type === 'inbound' ? [update.messageRef, update.replyToRef].filter((ref) => ref !== undefined) : [];
}
/** Throws unless every ref of the update (`messageRef`, `replyToRef`, `messageRefs`, `sender.ref`) came out of `refOf` during this parse (RB3: keyed refs only). */
function checkRefsProduced(update, produced) {
    const found = envelopeOf(update);
    if (found === null)
        return;
    const refs = [found.sender.ref, ...messageRefsOf(update)];
    if (!refs.every((ref) => typeof ref === 'string' && produced.has(ref)))
        throw new Error('a ref was not produced by refOf');
}
/** The verified body parsed and every update forced to the untrusted state; `source` only with `via: 'host'` (the door). Package-internal. */
function parseVerified(connector, body, via, options, source) {
    let updates;
    let granted;
    try {
        const produced = new Set();
        const parsed = connector.parseUpdate((0, webhook_js_1.brandVerified)(body, via, source), recordingContext(options.context, produced));
        if (!Array.isArray(parsed))
            throw new Error('parseUpdate did not return a list');
        granted = parsed.map((update) => grantsTrustOrThrows(connector, update)).some(Boolean);
        const redact = options.redactor ?? redaction_js_1.maskKnownSecrets;
        if (!granted)
            parsed.forEach((update) => checkRefsProduced(update, produced));
        updates = granted ? [] : parsed.map((update) => ({ ...(0, inboundMeta_js_1.withCheckedMeta)(update, redact), instance: connector.instance }));
    }
    catch {
        return refuse(connector, 'PARSE_FAILED', options.tracer);
    }
    return granted ? refuse(connector, 'CONNECTOR_GRANTED_TRUST', options.tracer) : { ok: true, updates };
}
/** The body of a verified call: the connector's own `decodeBody`, else UTF-8 then JSON. Throws when it cannot be read. */
function decodedBody(connector, request) {
    if (connector.decodeBody === undefined)
        return (0, webhook_js_1.decodeJsonBody)(request.rawBody);
    const body = connector.decodeBody(request.rawBody, request);
    if (body === undefined)
        throw new Error('the body could not be decoded');
    return body;
}
/**
 * A webhook call, verified before any read: size, then `verifyWebhook` (raw bytes), and only after a positive verdict the body is
 * decoded (`Connector.decodeBody`, else JSON) and parsed. A decoder that throws or answers `undefined` is `NOT_JSON`.
 */
function ingestWebhook(connector, request, options) {
    if (request.rawBody.length > (options.maxBytes ?? exports.DEFAULT_MAX_WEBHOOK_BYTES))
        return refuse(connector, 'TOO_LARGE', options.tracer);
    let verdict;
    try {
        verdict = connector.verifyWebhook(request);
    }
    catch {
        return refuse(connector, 'BAD_SIGNATURE', options.tracer);
    }
    if (!verdict.ok)
        return refuse(connector, verdict.code, options.tracer);
    let body;
    try {
        body = decodedBody(connector, request);
    }
    catch {
        return refuse(connector, 'NOT_JSON', options.tracer);
    }
    return parseVerified(connector, body, 'webhook', options);
}
/**
 * The poll of a connector that polls (Telegram `getUpdates`): the body comes from the connector's OWN authenticated
 * fetch (`Connector.poll`, over TLS with the bot token), never from a value the caller hands in, so an outsider's
 * body cannot be branded `poll`. A connector without `poll` is `NOT_SUPPORTED`; one whose `poll` throws, `POLL_FAILED`
 * with the failure's own code as `detail` (sanitised to a code shape, so a host can show « webhook set » or « token
 * refused » next to the channel instead of a bare « poll failed »).
 */
async function ingestPolled(connector, options) {
    if (connector.poll === undefined)
        return refuse(connector, 'NOT_SUPPORTED', options.tracer);
    let body;
    try {
        body = await connector.poll();
    }
    catch (thrown) {
        return refuse(connector, 'POLL_FAILED', options.tracer, pollFailureCode(thrown, options.redactor ?? redaction_js_1.maskKnownSecrets));
    }
    return parseVerified(connector, body, 'poll', options);
}
/** The input with the host's identity: `participantId`, `assurance`, `trust`. Everything else unchanged. */
function withIdentity(event, identity) {
    const sender = identity.participantId === undefined
        ? { ref: event.sender.ref, assurance: identity.assurance }
        : { ref: event.sender.ref, participantId: identity.participantId, assurance: identity.assurance };
    return { ...event, sender, trust: identity.trust };
}

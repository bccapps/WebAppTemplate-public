"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentConnector = void 0;
Object.defineProperty(exports, "agentConnectorForTests", { enumerable: true, get: function () { return agentConnectorForTests; } });
const index_js_1 = require("../../core/cjs/index.js");
const envelope_js_1 = require("./envelope.js");
const ids_js_1 = require("./ids.js");
const label_js_1 = require("./label.js");
const peers_js_1 = require("./peers.js");
const seen_js_1 = require("./seen.js");
const signature_js_1 = require("./signature.js");
/** Guards the test factory attached to an options object: the ONLY way a custom resolver reaches a connector. */
const SEAM_GUARDS = new WeakMap();
/** TESTS ONLY. Not exported by `index.ts`: a connector whose guard resolves a test name to a local server. */
function agentConnectorForTests(options, guard) {
    const own = { ...options };
    SEAM_GUARDS.set(own, guard);
    return new AgentConnector(own);
}
const DEFAULTS = { timeoutMs: 10_000, maxResponseBytes: 16 * 1024 };
const MAX_TIMEOUT_MS = 60_000;
const USER_AGENT = 'vx-conversation-core-agent/1';
function positive(name, value, fallback, max) {
    const chosen = value ?? fallback;
    if (!Number.isInteger(chosen) || chosen < 1 || chosen > max)
        throw new Error(`AgentConnector: ${name} must be an integer from 1 to ${max}`);
    return chosen;
}
/** True when the (already authenticated) body's own `peer` is the one the signed headers named: a peer cannot speak as another. */
function bodyNamesPeer(rawBody, peerId) {
    try {
        const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBody));
        return typeof body === 'object' && body !== null && body.peer === peerId;
    }
    catch {
        return 'NOT_JSON';
    }
}
const refused = (failure, code) => ({ ok: false, result: (0, index_js_1.failedResult)(failure, code) });
class AgentConnector {
    channel = 'agent';
    profile = 'webhook';
    instance;
    /** Accepts bodies the host authenticated itself (A2A API key, opened federation envelope) through its `PreAuthenticatedDoor`: `parseUpdate` then reads them for a `preAuthenticated` pseudo-peer only. */
    acceptsPreAuthenticated = true;
    #peers;
    #signingKey;
    #refOf;
    #agent;
    #client;
    #now;
    #timeoutMs;
    #maxRequestBytes;
    #maxResponseBytes;
    #maxTextChars;
    #windowMs;
    #redact;
    #tracer;
    #seen;
    constructor(options) {
        this.instance = options.instance;
        if (!peers_js_1.PEER_ID_SHAPE.test(this.instance))
            throw new Error('AgentConnector: instance must match [A-Za-z0-9._-], 3 to 64 characters');
        this.#peers = options.peers;
        this.#signingKey = options.signingKey;
        this.#refOf = options.refOf;
        if (options.signingKey !== undefined && options.signingKey.asymmetricKeyType !== 'ed25519')
            throw new Error('AgentConnector: signingKey must be an Ed25519 key');
        this.#agent = options.agent ?? { id: 'hub' };
        if (!ids_js_1.AGENT_ID_SHAPE.test(this.#agent.id))
            throw new Error('AgentConnector: agent.id must match [A-Za-z0-9._:@-], 64 characters at most');
        this.#client = (0, index_js_1.guardedHttpClient)(SEAM_GUARDS.get(options) ?? (0, index_js_1.defaultAddressGuard)(options.guard?.allowPrivate === true));
        this.#now = options.now ?? Date.now;
        this.#timeoutMs = positive('timeoutMs', options.timeoutMs, DEFAULTS.timeoutMs, MAX_TIMEOUT_MS);
        this.#maxRequestBytes = positive('maxRequestBytes', options.maxRequestBytes, envelope_js_1.DEFAULT_MAX_REQUEST_BYTES, 16 * 1024 * 1024);
        this.#maxResponseBytes = positive('maxResponseBytes', options.maxResponseBytes, DEFAULTS.maxResponseBytes, 1024 * 1024);
        this.#maxTextChars = positive('maxTextChars', options.maxTextChars, envelope_js_1.DEFAULT_MAX_TEXT_CHARS, envelope_js_1.MAX_TEXT_CHARS_LIMIT);
        this.#windowMs = positive('replayWindowMs', options.replayWindowMs, signature_js_1.DEFAULT_REPLAY_WINDOW_MS, signature_js_1.MAX_REPLAY_WINDOW_MS);
        this.#redact = options.redactor ?? index_js_1.maskKnownSecrets;
        this.#tracer = options.tracer ?? new index_js_1.ConnectorTracer();
        this.#seen = new seen_js_1.SeenCache(2 * this.#windowMs);
    }
    /**
     * Raw bytes and headers only, nothing parsed before the signature: method, size, then the peer's Ed25519 signature over
     * (sender, audience, timestamp, body). An unknown, switched-off or malformed peer is checked against decoy keys (every check
     * is `MAX_PEER_KEYS` verifications) and refused as `BAD_SIGNATURE` whatever the check says (a stranger learns neither which
     * peers exist nor that one is off).
     * Only once the call is authentic is the body read, to check that its own `peer` is the one that signed.
     */
    verifyWebhook(request) {
        if (request.method.toUpperCase() !== 'POST')
            return { ok: false, code: 'BAD_METHOD' };
        if (request.rawBody.length > this.#maxRequestBytes)
            return { ok: false, code: 'TOO_LARGE' };
        const peerId = (0, index_js_1.headerOf)(request, signature_js_1.HEADER_PEER);
        const timestamp = (0, index_js_1.headerOf)(request, signature_js_1.HEADER_TIMESTAMP);
        const signature = (0, index_js_1.headerOf)(request, signature_js_1.HEADER_SIGNATURE);
        if (peerId === undefined || timestamp === undefined || signature === undefined || signature.trim() === '')
            return { ok: false, code: 'MISSING_SIGNATURE' };
        const found = peers_js_1.PEER_ID_SHAPE.test(peerId) ? (0, peers_js_1.lookupPeer)(this.#peers, (directory) => directory.peer(peerId)) : undefined;
        const peer = found?.preAuthenticated === true ? undefined : found;
        const verdict = (0, signature_js_1.verifyAgentSignature)({
            publicKeys: peer?.publicKeys ?? [], senderId: peerId, audience: `${this.channel}:${this.instance}`, timestamp, signature,
            body: request.rawBody, windowMs: this.#windowMs, nowMs: this.#now(),
        });
        if (peer === undefined)
            return { ok: false, code: 'BAD_SIGNATURE' };
        if (!verdict.ok)
            return verdict;
        const named = bodyNamesPeer(request.rawBody, peerId);
        return named === true ? { ok: true } : { ok: false, code: named === 'NOT_JSON' ? 'NOT_JSON' : 'BAD_SIGNATURE' };
    }
    /**
     * One verified message → one `text` input: `trust: untrusted`, `assurance: none`, no participant (the host binds the
     * sender ref to a participant of kind `external`), `updateRef` = `agent:<instance>:<hash of peer and message id>`, sender ref
     * keyed from peer AND agent id. Everything else the contract lets a connector say is absent: no press, no command, no
     * `replyTo*` (the peer's `inReplyTo` only becomes the keyed `replyToRef` the host resolves), no speaker, no `nlu`.
     */
    parseUpdate(update, context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        const read = (0, envelope_js_1.readAgentMessage)(update.body, this.#maxTextChars);
        if (!read.ok)
            return [{ type: 'ignored', code: read.code }];
        const peer = (0, peers_js_1.lookupPeer)(this.#peers, (directory) => directory.peer(read.message.peer));
        if (peer === undefined)
            return [{ type: 'ignored', code: 'PEER_UNKNOWN' }];
        const refusal = this.#provenanceRefusal(update, peer);
        if (refusal !== null)
            return [{ type: 'ignored', code: refusal }];
        if (peer.agents !== undefined && !peer.agents.includes(read.message.agentId))
            return [{ type: 'ignored', code: 'AGENT_NOT_ALLOWED' }];
        if (this.#seen.seen(peer.id, read.message.messageId, this.#now()))
            return [{ type: 'ignored', code: 'REPLAYED' }];
        return [this.#inbound(read.message, peer, context)];
    }
    /**
     * A body is heard through the door it came in by: a signed webhook for a peer with keys (`via: 'webhook'`), the host's
     * pre-authenticated door for a gateway pseudo-peer (`via: 'host'`, `source` = its id, which the body's own `peer` must equal:
     * a gateway speaks as itself only). A pseudo-peer through a webhook, or a real peer through the door, is `PEER_UNKNOWN`.
     */
    #provenanceRefusal(update, peer) {
        const gateway = peer.preAuthenticated === true;
        if (update.via === 'host')
            return gateway ? (update.source === peer.id ? null : 'SOURCE_MISMATCH') : 'PEER_UNKNOWN';
        return gateway ? 'PEER_UNKNOWN' : null;
    }
    #inbound(message, peer, context) {
        const inbound = {
            t: context.t, channel: this.channel, surface: this.profile,
            sender: { ref: context.refOf((0, ids_js_1.senderRawId)(peer.id, message.agentId)), assurance: 'none' }, trust: 'untrusted',
            updateRef: (0, ids_js_1.agentUpdateRef)(this.instance, peer.id, message.messageId), input: { type: 'text', text: message.text },
        };
        const replyToRef = message.inReplyTo === undefined ? undefined : context.refOf((0, ids_js_1.sentMessageRawId)(peer.id, message.inReplyTo));
        return {
            type: 'inbound', inbound, messageRef: context.refOf((0, ids_js_1.inboundMessageRawId)(peer.id, message.messageId)),
            ...(replyToRef === undefined ? {} : { replyToRef }),
            senderLabel: (0, label_js_1.senderLabelOf)(peer.label, message.agentLabel, message.agentId),
            ...(peer.endpoint === undefined ? {} : { reply: { address: peer.endpoint, thread: message.messageId } }),
        };
    }
    /** Never throws. `sent` carries the wire id of the message (`refOf(outboundMessageRawId(peer, key))`): `sentMessageRawId(peer, id)` is its raw id for `replyToRef`. */
    async execute(request) {
        const started = this.#now();
        let outcome;
        try {
            outcome = await this.#deliver(request);
        }
        catch {
            outcome = { result: (0, index_js_1.failedResult)('transient', 'AGENT_FAILED'), sent: [] };
        }
        const { result } = outcome;
        this.#tracer.emit('conv.connector.agent_sent', result.status === 'sent' ? 'info' : 'warn', {
            channel: this.channel, delivery: request.key, status: result.status, ms: Math.max(0, this.#now() - started), ...(result.code === undefined ? {} : { code: result.code }),
        });
        return outcome;
    }
    async #deliver(request) {
        const prepared = this.#prepare(request);
        if (!prepared.ok)
            return { result: prepared.result, sent: [] };
        const response = await this.#client.request({
            method: 'POST', url: request.target.address, headers: prepared.headers, body: prepared.body,
            timeoutMs: this.#timeoutMs, maxBodyBytes: this.#maxResponseBytes, sourceId: `${this.channel}:${this.instance}`,
        });
        const result = (0, index_js_1.classifyHttp)(response, this.#now());
        return { result, sent: result.status === 'sent' ? [prepared.messageId] : [] };
    }
    /** The signed call, or the failed result that says why there is none: nothing is sent unless every check passed. */
    #prepare(request) {
        const { key, target } = request;
        if (!ids_js_1.MESSAGE_ID_SHAPE.test(key))
            return refused('permanent', 'KEY_INVALID');
        if (target.thread !== undefined && !ids_js_1.MESSAGE_ID_SHAPE.test(target.thread))
            return refused('permanent', 'THREAD_INVALID');
        if (this.#signingKey === undefined)
            return refused('permanent', 'NO_SIGNING_KEY');
        if (this.#refOf === undefined)
            return refused('permanent', 'NO_REF_KEY');
        const peer = (0, peers_js_1.lookupPeer)(this.#peers, (directory) => directory.peerByEndpoint(target.address));
        if (peer === undefined)
            return refused('permanent', 'PEER_UNKNOWN');
        if ((0, peers_js_1.endpointIsAmbiguous)(this.#peers, target.address))
            return refused('permanent', 'PEER_AMBIGUOUS');
        const messageId = this.#refOf((0, ids_js_1.outboundMessageRawId)(peer.id, key));
        if (!ids_js_1.MESSAGE_ID_SHAPE.test(messageId))
            return refused('permanent', 'REF_INVALID');
        const message = (0, index_js_1.redactDeep)((0, envelope_js_1.buildAgentMessage)(request, this.instance, this.#agent, messageId), this.#redact);
        if ((0, envelope_js_1.cleanText)(message.text) === '')
            return refused('permanent', 'PLAN_EMPTY');
        if (message.text.length > this.#maxTextChars)
            return refused('permanent', 'TEXT_TOO_LARGE');
        const body = JSON.stringify(message);
        if (Buffer.byteLength(body) > this.#maxRequestBytes)
            return refused('permanent', 'PAYLOAD_TOO_LARGE');
        const { timestamp, signature } = (0, signature_js_1.signAgentRequest)(this.#signingKey, this.instance, `${this.channel}:${peer.id}`, Math.floor(this.#now() / 1000), body);
        const headers = {
            'content-type': 'application/json', 'user-agent': USER_AGENT,
            [signature_js_1.HEADER_PEER]: this.instance, [signature_js_1.HEADER_TIMESTAMP]: timestamp, [signature_js_1.HEADER_SIGNATURE]: signature, [signature_js_1.HEADER_IDEMPOTENCY]: messageId,
        };
        return { ok: true, peer, messageId, headers, body };
    }
}
Object.defineProperty(exports, "AgentConnector", { enumerable: true, get: function () { return AgentConnector; } });

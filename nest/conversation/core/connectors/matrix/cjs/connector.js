"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MatrixConnector = exports.matrixGuardOf = exports.MAX_QUEUED_PER_ROOM = void 0;
Object.defineProperty(exports, "matrixConnectorForTests", { enumerable: true, get: function () { return matrixConnectorForTests; } });
Object.defineProperty(exports, "homeserverBase", { enumerable: true, get: function () { return homeserverBase; } });
const index_js_1 = require("../../core/cjs/index.js");
const api_js_1 = require("./api.js");
const events_js_1 = require("./events.js");
const failures_js_1 = require("./failures.js");
const files_js_1 = require("./files.js");
const ids_js_1 = require("./ids.js");
const recent_js_1 = require("./recent.js");
const rooms_js_1 = require("./rooms.js");
const sender_js_1 = require("./sender.js");
const syncer_js_1 = require("./syncer.js");
const INSTANCE_SHAPE = /^[A-Za-z0-9_.:-]{1,128}$/;
/** Event ids this process sent that are remembered, to drop a person's « edit » of one of them. */
const OWN_EVENTS_MAX = 4_096;
/** Deliveries waiting for one room: beyond, a delivery is refused (`QUEUE_FULL`, transient) rather than queued for ever. */
exports.MAX_QUEUED_PER_ROOM = 20;
const SERVER_SHAPE = /^[a-z0-9.-]{1,253}(?::\d{1,5})?$/;
/** The test seam (a fake client or a resolver to a local server), attached to an options object: never a host option. */
const SEAMS = new WeakMap();
/** TESTS ONLY (not exported by `index.ts`): a connector over a fake client, or over the real guarded client with a test resolver. */
function matrixConnectorForTests(options, seam) {
    const own = { ...options };
    SEAMS.set(own, seam);
    return new MatrixConnector(own);
}
/** A URL host that is an IP literal (the WHATWG parser writes IPv4 as dotted decimal whatever the input form, IPv6 in brackets). */
const isIpLiteral = (hostname) => hostname.startsWith('[') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
/** The guard of a connector over the real network: the system resolver and the framework's ranges, and the strict administrator mode (see `AddressGuard.strictPrivate`). */
const matrixGuardOf = (allowPrivate) => (0, index_js_1.defaultAddressGuard)(allowPrivate, true);
Object.defineProperty(exports, "matrixGuardOf", { enumerable: true, get: function () { return matrixGuardOf; } });
const strictGuardOf = (allowPrivate) => ({ allowPrivate, strictPrivate: true, isBlocked: index_js_1.isBlockedAddress, resolve: () => Promise.resolve([]) });
/**
 * The homeserver base URL without a trailing slash; throws (without echoing the value) when it is not a bare https origin, or, in
 * the administrator mode, when it is an IP literal the strict guard refuses (a metadata address, a public address over `http`): a
 * name is judged when the socket connects (it cannot be resolved here).
 */
function homeserverBase(value, allowPrivate) {
    const verdict = (0, index_js_1.validateTargetUrl)(value, { admin: allowPrivate });
    if (!verdict.ok || verdict.url.search !== '' || (verdict.url.pathname !== '/' && verdict.url.pathname !== ''))
        throw new Error('MatrixConnector: the homeserver is a bare https URL (no path, query or credentials)');
    const host = verdict.url.hostname.replace(/^\[|\]$/g, '');
    if (allowPrivate && isIpLiteral(verdict.url.hostname) && (0, index_js_1.isAddressRefused)(host, strictGuardOf(true), verdict.url.protocol === 'http:'))
        throw new Error('MatrixConnector: the homeserver address is refused (a link-local or metadata address, or a public address over plain http)');
    return verdict.url.origin;
}
function instanceOf(options) {
    const instance = options.instance ?? (0, ids_js_1.instanceOfUser)(options.userId);
    if (instance === null || !INSTANCE_SHAPE.test(instance))
        throw new Error('MatrixConnector: name an instance ([A-Za-z0-9_.:-], 128 characters at most)');
    return instance;
}
function serversOf(list) {
    if (list === undefined)
        return undefined;
    const servers = list.map((server) => server.toLowerCase());
    if (servers.some((server) => !SERVER_SHAPE.test(server)))
        throw new Error('MatrixConnector: allowedServers are server names (example.org, example.org:8448)');
    return new Set(servers);
}
class MatrixConnector {
    channel = 'matrix';
    profile = 'matrix';
    instance;
    #userId;
    #allowedServers;
    #api;
    #syncer;
    #sender;
    #now;
    #queue = new index_js_1.KeyedSerialQueue(exports.MAX_QUEUED_PER_ROOM);
    constructor(options) {
        if (!(0, api_js_1.isAccessToken)(options.accessToken))
            throw new Error('MatrixConnector: the access token is visible ASCII without blanks');
        if (!(0, ids_js_1.isUserId)(options.userId))
            throw new Error('MatrixConnector: userId is a Matrix user id (@bot:example.org)');
        const seam = SEAMS.get(options);
        const allowPrivate = options.guard?.allowPrivate === true;
        this.instance = instanceOf(options);
        this.#userId = options.userId;
        this.#allowedServers = serversOf(options.allowedServers);
        this.#now = options.now ?? Date.now;
        const http = seam?.http ?? (0, index_js_1.guardedHttpClient)(seam?.guard === undefined ? (0, exports.matrixGuardOf)(allowPrivate) : { ...seam.guard, strictPrivate: true });
        this.#api = new api_js_1.MatrixApi(homeserverBase(options.homeserver, allowPrivate || seam?.guard?.allowPrivate === true), options.accessToken, http, `${this.channel}:${this.instance}`);
        const rooms = new rooms_js_1.RoomDirectory(this.#api, options.userId, this.#now, this.#allowedServers);
        const own = new recent_js_1.RecentSet(OWN_EVENTS_MAX);
        const invites = { self: options.userId, autoJoin: options.autoJoin ?? 'direct', ...(this.#allowedServers === undefined ? {} : { allowedServers: this.#allowedServers }) };
        const redactor = options.redactor ?? index_js_1.maskKnownSecrets;
        this.#syncer = new syncer_js_1.Syncer({ api: this.#api, rooms, channel: this.channel, since: options.since ?? null, invites, own, notices: options.notices ?? {}, redactor, now: this.#now, ...(options.tracer === undefined ? {} : { tracer: options.tracer }) });
        this.#sender = new sender_js_1.MatrixSender(this.#api, rooms, this.#now, own);
    }
    /** The `/sync` token every handed-on batch came before: persist it to resume after a restart (opaque, not secret). */
    get since() {
        return this.#syncer.since;
    }
    pollHealth() {
        return this.#syncer.health();
    }
    /** Polling only: an application service's pushed transactions would be another lot. Refused before any read. */
    verifyWebhook(_request) {
        return { ok: false, code: 'NOT_SUPPORTED' };
    }
    poll() {
        return this.#syncer.poll();
    }
    parseUpdate(update, context) {
        if (!(0, index_js_1.isVerified)(update))
            throw new Error('parseUpdate: unverified update');
        return (0, events_js_1.parseMatrixBody)(update.body, { channel: this.channel, profile: this.profile, instance: this.instance, self: this.#userId, ...(this.#allowedServers === undefined ? {} : { allowedServers: this.#allowedServers }) }, context);
    }
    /** The bytes of an audio a person sent (`InboundEvent.input.ref`), from the bot's own homeserver. Never throws. */
    fetchAttachment(ref, options) {
        return (0, files_js_1.fetchMedia)(this.#api, ref, this.#now(), options);
    }
    execute(request) {
        return this.#queued(request.target.address, () => this.#sender.send(request));
    }
    edit(request) {
        return this.#queued(request.target.address, () => this.#sender.edit(request));
    }
    async delete(request) {
        return (await this.#queued(request.target.address, async () => ({ result: await this.#sender.remove(request), sent: [] }))).result;
    }
    /** `Connector.markSeen`: outside the queue of the messages, like `typing`. Never throws. */
    async markSeen(request) {
        try {
            return await this.#sender.markSeen(request);
        }
        catch {
            return (0, index_js_1.failedResult)('transient', 'MATRIX_ERROR');
        }
    }
    /** `GET /account/whoami`: `sent` when the token is this bot's; `ACCOUNT_MISMATCH` when it belongs to another account. */
    async checkAccount() {
        const outcome = await this.#api.call({ method: 'GET', path: '/_matrix/client/v3/account/whoami', lane: 'room', idempotent: true });
        if (!outcome.ok)
            return (0, failures_js_1.failureResult)(outcome, this.#now());
        return outcome.json.user_id === this.#userId ? (0, index_js_1.sentResult)() : (0, index_js_1.failedResult)('unauthorized', 'ACCOUNT_MISMATCH');
    }
    /**
     * Runs a send in the queue of its room (one per room: two deliveries to the same room never interleave their chunks, two rooms
     * still send in parallel); never throws (a bug is a transient failure the core relaunches).
     */
    async #queued(room, work) {
        try {
            const outcome = await this.#queue.run(room, work);
            return outcome === index_js_1.QUEUE_FULL ? { result: (0, index_js_1.failedResult)('transient', 'QUEUE_FULL'), sent: [] } : outcome;
        }
        catch {
            return { result: (0, index_js_1.failedResult)('transient', 'MATRIX_ERROR'), sent: [] };
        }
    }
}
Object.defineProperty(exports, "MatrixConnector", { enumerable: true, get: function () { return MatrixConnector; } });

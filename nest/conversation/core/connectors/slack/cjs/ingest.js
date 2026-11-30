"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "decodeSlackForm", { enumerable: true, get: function () { return decodeSlackForm; } });
Object.defineProperty(exports, "isSlackRoute", { enumerable: true, get: function () { return isSlackRoute; } });
Object.defineProperty(exports, "decodeSlackBody", { enumerable: true, get: function () { return decodeSlackBody; } });
Object.defineProperty(exports, "ingestSlackWebhook", { enumerable: true, get: function () { return ingestSlackWebhook; } });
const index_js_1 = require("../../core/cjs/index.js");
const COMMAND_FIELDS = ['command', 'text', 'user_id', 'channel_id', 'team_id', 'api_app_id', 'trigger_id'];
/** Fields of an interactivity payload no parser needs and no log may hold: a capability URL and a deprecated shared token. */
const DROPPED_FIELDS = ['response_url', 'response_urls', 'token'];
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** The text of a form body, or null when it is not UTF-8 or looks like JSON (first non-blank byte `{` or `[`: a JSON body is never a form). */
function formText(rawBody) {
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(rawBody);
    }
    catch {
        return null;
    }
    const first = text.trimStart().charAt(0);
    return first === '{' || first === '[' ? null : text;
}
/**
 * The JSON object a form body stands for on its route: `interactivity` is the decoded `payload` (and carries no `command`),
 * `commands` the fields of a slash command (and carries no `payload`); null for anything else.
 */
function decodeSlackForm(rawBody, route) {
    const text = formText(rawBody);
    if (text === null)
        return null;
    const params = new URLSearchParams(text);
    const payload = params.get('payload');
    const command = params.get('command');
    if (route === 'interactivity')
        return payload !== null && command === null ? decodePayload(payload) : null;
    if (command === null || payload !== null)
        return null;
    const fields = COMMAND_FIELDS.flatMap((name) => (params.has(name) ? [[name, params.get(name)]] : []));
    return { type: 'slash_command', ...Object.fromEntries(fields) };
}
function decodePayload(payload) {
    try {
        const parsed = JSON.parse(payload);
        if (!isRecord(parsed))
            return null;
        for (const name of DROPPED_FIELDS)
            delete parsed[name];
        return parsed;
    }
    catch {
        return null;
    }
}
/** True for the routes of the host's endpoints. */
function isSlackRoute(value) {
    return value === 'events' || value === 'interactivity' || value === 'commands';
}
/**
 * The body of a verified Slack call on its route (`SlackConnector.decodeBody`): the events route is JSON (the framework's own
 * reading), the two form routes the decoded object of `decodeSlackForm`. Throws when the body is not of the route's shape.
 */
function decodeSlackBody(rawBody, route) {
    if (route === 'events')
        return (0, index_js_1.decodeJsonBody)(rawBody);
    const decoded = decodeSlackForm(rawBody, route);
    if (decoded === null)
        throw new Error('not a form of this route');
    return decoded;
}
/**
 * A Slack webhook call of the route the host declares, verified before any read. The host answers as soon as this returns (before
 * it runs the core: Slack wants the answer within 3 s): `httpAnswerOf(updates)`, an empty 200 for what the connector parsed, the
 * challenge for a `handshake`. One endpoint per route: a body of another shape than the route's is `NOT_JSON`, whatever Content-Type
 * the request claims.
 */
function ingestSlackWebhook(connector, request, options) {
    if (!isSlackRoute(options.route))
        throw new Error('ingestSlackWebhook: unknown route');
    return (0, index_js_1.ingestWebhook)(connector, { ...request, endpoint: options.route }, options);
}

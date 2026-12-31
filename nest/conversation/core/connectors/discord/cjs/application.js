"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "readApplication", { enumerable: true, get: function () { return readApplication; } });
Object.defineProperty(exports, "allowMessageContent", { enumerable: true, get: function () { return allowMessageContent; } });
const discordApi_js_1 = require("./discordApi.js");
const gatewayIntents_js_1 = require("./gatewayIntents.js");
const ids_js_1 = require("./ids.js");
/** « Message Content Intent », as the settings page of a bot in few servers turns it on (`GATEWAY_MESSAGE_CONTENT_LIMITED`): one of the three flags a bot may set itself. */
const CONTENT_LIMITED = 1 << 19;
const MAX_NAME = 100;
const MALFORMED = { ok: false, status: 200, kind: 'OTHER' };
const nameOf = (value) => (typeof value === 'string' ? [...value].slice(0, MAX_NAME).join('') : '');
const LEGACY_NUMBER = /^(?!0+$)\d{1,4}$/;
function handleOf({ username, discriminator }) {
    const name = nameOf(username);
    return name !== '' && typeof discriminator === 'string' && LEGACY_NUMBER.test(discriminator) ? `${name}#${discriminator}` : name;
}
function ownerOf(body) {
    const owner = body.owner;
    if ((body.team !== null && body.team !== undefined) || typeof owner !== 'object' || owner === null || !(0, ids_js_1.isSnowflake)(owner.id))
        return null;
    return { id: owner.id, name: handleOf(owner) };
}
function applicationOf(body) {
    if (!(0, ids_js_1.isSnowflake)(body.id))
        return null;
    return { id: body.id, name: nameOf(body.name), owner: ownerOf(body), botPublic: typeof body.bot_public === 'boolean' ? body.bot_public : null, content: (0, gatewayIntents_js_1.contentAllowed)(body.flags) };
}
const apiOf = (token, http, { userAgent }) => new discordApi_js_1.DiscordApi(token, (0, discordApi_js_1.botUserIdOf)(token) ?? 'unknown', http, userAgent ?? discordApi_js_1.DEFAULT_USER_AGENT);
/** The application a bot token opens. Throws for a string that is not a token (`isBotToken` first); any refusal of Discord's is an outcome (`TOKEN_INVALID`: it opens nothing any more). */
async function readApplication(token, http, options = {}) {
    const answer = await apiOf(token, http, options).application();
    if (!answer.ok)
        return answer;
    const application = applicationOf(answer.body);
    return application === null ? MALFORMED : { ok: true, application };
}
/**
 * Turns « Message Content Intent » on for the application of the token, its other flags untouched; nothing is written when it is on already or when Discord did not say what is set.
 * The outcome is the application as it is afterwards. Discord refuses it to an application in a hundred servers or more: its owner asks Discord for it.
 */
async function allowMessageContent(token, http, options = {}) {
    const api = apiOf(token, http, options);
    const before = await api.application();
    if (!before.ok)
        return before;
    const known = applicationOf(before.body);
    if (known === null)
        return MALFORMED;
    if (known.content !== false)
        return { ok: true, application: known };
    const after = await api.setApplicationFlags(before.body.flags | CONTENT_LIMITED);
    if (!after.ok)
        return after;
    const application = applicationOf(after.body);
    return application === null ? MALFORMED : { ok: true, application };
}

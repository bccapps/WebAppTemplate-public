"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SessionIntents = exports.covers = exports.RENEW_CHECK_MS = exports.CONTENT_INTENT = exports.VOICE_INTENT = exports.SERVER_INTENTS = exports.GATEWAY_INTENTS = void 0;
Object.defineProperty(exports, "contentAllowed", { enumerable: true, get: function () { return contentAllowed; } });
Object.defineProperty(exports, "serverChangeOf", { enumerable: true, get: function () { return serverChangeOf; } });
const ids_js_1 = require("./ids.js");
/** `DIRECT_MESSAGES` (1 << 12): not privileged; the content of a direct message with the bot is readable without `MESSAGE_CONTENT`. */
exports.GATEWAY_INTENTS = 1 << 12;
/** `DIRECT_MESSAGES`, `GUILDS` (1 << 0) and `GUILD_MESSAGES` (1 << 9): none is privileged. */
exports.SERVER_INTENTS = exports.GATEWAY_INTENTS | (1 << 0) | (1 << 9);
/** `GUILD_VOICE_STATES` (1 << 7): not privileged; asked for only with `servers.onVoice`. */
exports.VOICE_INTENT = 1 << 7;
/** `MESSAGE_CONTENT` (1 << 15): privileged. */
exports.CONTENT_INTENT = 1 << 15;
/** How often a session that does not carry what the line wants is looked at again (the text of the servers may have been allowed since). */
exports.RENEW_CHECK_MS = 5 * 60_000;
/** « Disallowed intent »: with `MESSAGE_CONTENT` asked for, that is the one (the others are not privileged). */
const CONTENT_CLOSE = 4014;
/** The application flags that say `MESSAGE_CONTENT` may be asked for: approved by Discord, or turned on in the settings of a bot in few servers. */
const CONTENT_FLAGS = (1 << 18) | (1 << 19);
/** Whether an application's `flags` allow `MESSAGE_CONTENT`; null when Discord did not say. */
function contentAllowed(flags) {
    return typeof flags === 'number' && Number.isSafeInteger(flags) && flags >= 0 ? (flags & CONTENT_FLAGS) !== 0 : null;
}
/** Whether a session asked with `intents` carries all of `wanted`. */
const covers = (intents, wanted) => (intents & wanted) === wanted;
Object.defineProperty(exports, "covers", { enumerable: true, get: function () { return covers; } });
/** What a server event says changed, or null (another event, an outage: the server is still the bot's, a malformed one). */
function serverChangeOf({ t, d }) {
    if (t === 'CHANNEL_DELETE')
        return (0, ids_js_1.isSnowflake)(d.guild_id) && (0, ids_js_1.isSnowflake)(d.id) ? { kind: 'salon_deleted', server: d.guild_id, salon: d.id } : null;
    if (!(0, ids_js_1.isSnowflake)(d.id) || d.unavailable === true)
        return null;
    if (t === 'GUILD_CREATE' || t === 'GUILD_UPDATE')
        return { kind: 'present', server: d.id, owner: (0, ids_js_1.isSnowflake)(d.owner_id) ? d.owner_id : null };
    return t === 'GUILD_DELETE' ? { kind: 'gone', server: d.id } : null;
}
/** What one line asks its sessions to carry. */
class SessionIntents {
    #api;
    #clock;
    #servers;
    /** What a session of servers carries, the text apart. */
    #base;
    /** Discord refused the text although its flags did not say so: not asked for again by this line. */
    #refused = false;
    #lookAt = 0;
    /** What the last Identify asked for. */
    asked = exports.GATEWAY_INTENTS;
    constructor(api, clock, servers, voice = false) {
        this.#api = api;
        this.#clock = clock;
        this.#servers = servers;
        this.#base = exports.SERVER_INTENTS | (voice ? exports.VOICE_INTENT : 0);
    }
    /** Before an Identify. A doubt (Discord did not say) asks for the text: a refusal is told apart and costs one connection. */
    async choose() {
        const content = this.#servers && !this.#refused && (await this.#contentFlag()) !== false;
        this.#lookAt = this.#clock() + exports.RENEW_CHECK_MS;
        this.asked = this.#servers ? this.#base | (content ? exports.CONTENT_INTENT : 0) : exports.GATEWAY_INTENTS;
    }
    /** Whether a session that carries `intents` should be replaced by a new one, now. */
    async outgrown(intents) {
        const kept = this.#servers ? (0, exports.covers)(intents, this.#base) : intents === exports.GATEWAY_INTENTS;
        const whole = !this.#servers || this.#refused || (0, exports.covers)(intents, exports.CONTENT_INTENT);
        if ((kept && whole) || this.#clock() < this.#lookAt)
            return false;
        this.#lookAt = this.#clock() + exports.RENEW_CHECK_MS;
        return !kept || (await this.#contentFlag()) === true;
    }
    /** True when a close code refuses the text of the servers, which the next Identify then does without. */
    refusedBy(code) {
        if (code !== CONTENT_CLOSE || !(0, exports.covers)(this.asked, exports.CONTENT_INTENT))
            return false;
        this.#refused = true;
        return true;
    }
    async #contentFlag() {
        const application = await this.#api.application();
        return application.ok ? contentAllowed(application.body.flags) : null;
    }
}
Object.defineProperty(exports, "SessionIntents", { enumerable: true, get: function () { return SessionIntents; } });

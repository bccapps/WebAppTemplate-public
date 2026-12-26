"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ignored = exports.PONG_BODY = exports.MAX_ARGS = exports.INBOUND_MAX_CHARS = void 0;
Object.defineProperty(exports, "isRecord", { enumerable: true, get: function () { return isRecord; } });
Object.defineProperty(exports, "envelopeOf", { enumerable: true, get: function () { return envelopeOf; } });
Object.defineProperty(exports, "labelOf", { enumerable: true, get: function () { return labelOf; } });
Object.defineProperty(exports, "parseDiscordBody", { enumerable: true, get: function () { return parseDiscordBody; } });
const index_js_1 = require("../../core/cjs/index.js");
const ids_js_1 = require("./ids.js");
const md_js_1 = require("./md.js");
/** Text kept from one command (Discord allows 6000 across options; the core's inbound text is bounded to 4000 code points like Telegram's and Slack's). */
exports.INBOUND_MAX_CHARS = 4000;
/** At most this many arguments of a command are read. */
exports.MAX_ARGS = 100;
const COMMAND_NAME = /^[-_\p{L}\p{N}]{1,32}$/u;
const CUSTOM_ID = /^[\x21-\x7e]{1,100}$/;
/** Discord's PONG: `{"type":1}` with a JSON content type (docs.discord.com interactions/overview, read 2026-11-29). */
exports.PONG_BODY = '{"type":1}';
// Interaction types and option types (docs.discord.com interactions/receiving-and-responding, application-commands).
const PING = 1;
const APPLICATION_COMMAND = 2;
const MESSAGE_COMPONENT = 3;
const CHAT_INPUT = 1;
const BUTTON = 2;
const BOT_DM = 1;
const DM_CHANNEL = 1;
const OPTION_SUB_COMMAND = 1;
const OPTION_SUB_COMMAND_GROUP = 2;
const OPTION_STRING = 3;
const OPTION_INTEGER = 4;
const OPTION_BOOLEAN = 5;
const OPTION_NUMBER = 10;
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const ignored = (code, updateRef) => (updateRef === undefined ? { type: 'ignored', code } : { type: 'ignored', code, updateRef });
Object.defineProperty(exports, "ignored", { enumerable: true, get: function () { return ignored; } });
function envelopeOf(site, context, updateRef, user) {
    return {
        t: context.t, channel: site.channel, surface: site.profile, trust: 'untrusted',
        sender: { ref: context.refOf((0, ids_js_1.userRawId)(user)), assurance: 'none' }, updateRef,
    };
}
/** The user of an interaction: `user` in a DM, `member.user` in a guild. */
function userOf(body) {
    const direct = body.user;
    const member = isRecord(body.member) ? body.member.user : undefined;
    const user = isRecord(direct) ? direct : isRecord(member) ? member : null;
    return user !== null && (0, ids_js_1.isSnowflake)(user.id) ? user : null;
}
/** The channel the interaction came from (`channel_id`, else the partial `channel`). */
function channelOf(body) {
    const nested = isRecord(body.channel) ? body.channel.id : undefined;
    const id = body.channel_id ?? nested;
    return (0, ids_js_1.isSnowflake)(id) ? id : null;
}
/**
 * Whether an interaction was typed in a direct message with the bot: no guild, no member (Discord sends `user`, not `member`,
 * in a DM), `context` BOT_DM when given (not a group DM or someone else's DM), and a DM channel (`type` 1) when the partial
 * channel says its type. To be confirmed on a real interaction (docs/connectors.md N5).
 */
function isDirect(body) {
    if (body.guild_id !== undefined || body.member !== undefined)
        return false;
    if (body.context !== undefined && body.context !== BOT_DM)
        return false;
    return !isRecord(body.channel) || body.channel.type === undefined || body.channel.type === DM_CHANNEL;
}
/** The arguments of a slash command: sub-command names, then the string, number and boolean options in order (strings split on blanks, like a typed line). Users, channels, roles and files are not read. */
function argsOf(options, depth = 0) {
    if (!Array.isArray(options) || depth > 3)
        return [];
    return options.flatMap((option) => {
        if (!isRecord(option))
            return [];
        switch (option.type) {
            case OPTION_SUB_COMMAND:
            case OPTION_SUB_COMMAND_GROUP:
                return [...(typeof option.name === 'string' && COMMAND_NAME.test(option.name) ? [option.name.toLowerCase()] : []), ...argsOf(option.options, depth + 1)];
            case OPTION_STRING:
                return typeof option.value === 'string' ? (0, md_js_1.cleanInbound)(option.value).split(/\s+/).filter((arg) => arg !== '') : [];
            case OPTION_INTEGER:
            case OPTION_NUMBER:
                return typeof option.value === 'number' && Number.isFinite(option.value) ? [String(option.value)] : [];
            case OPTION_BOOLEAN:
                return typeof option.value === 'boolean' ? [String(option.value)] : [];
            default:
                return [];
        }
    });
}
function boundedArgs(options) {
    const joined = (0, md_js_1.boundCodePoints)(argsOf(options).slice(0, exports.MAX_ARGS).join(' '), exports.INBOUND_MAX_CHARS);
    return joined === '' ? [] : joined.split(' ');
}
/** The sender's display label (`global_name`, else `username`): personal data, cleaned and masked by `ingest*`, never traced. */
function labelOf(user) {
    const name = typeof user.global_name === 'string' && user.global_name.trim() !== '' ? user.global_name : user.username;
    return typeof name === 'string' && name.trim() !== '' ? { senderLabel: name } : {};
}
/**
 * A slash command (`/vx link code:ABC`): `command { name, args }`. Only a command typed in a direct message with the bot is read
 * (`NOT_DIRECT` otherwise: a command typed in a server is never acted on); the answer goes to the bot's DM with that person
 * (`user:<id>`: the sender sends there whatever channel the interaction claims, `channel_id` is only checked). Never traced.
 */
function commandUpdate(body, site, context) {
    if (!(0, ids_js_1.isSnowflake)(body.id) || !isRecord(body.data))
        return (0, exports.ignored)('MALFORMED_COMMAND');
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, `i:${body.id}`);
    if (body.application_id !== site.instance)
        return (0, exports.ignored)('OTHER_APP', updateRef);
    const { data } = body;
    if (data.type !== undefined && data.type !== CHAT_INPUT)
        return (0, exports.ignored)('UNSUPPORTED_COMMAND', updateRef);
    if (typeof data.name !== 'string' || !COMMAND_NAME.test(data.name))
        return (0, exports.ignored)('MALFORMED_COMMAND', updateRef);
    const user = userOf(body);
    const channel = channelOf(body);
    if (user === null)
        return (0, exports.ignored)('NO_SENDER', updateRef);
    if (channel === null)
        return (0, exports.ignored)('MALFORMED_COMMAND', updateRef);
    if (!isDirect(body))
        return (0, exports.ignored)('NOT_DIRECT', updateRef);
    const lang = (0, index_js_1.normalizeLang)(body.locale);
    const input = { type: 'command', name: data.name.toLowerCase(), args: boundedArgs(data.options) };
    const inbound = { ...envelopeOf(site, context, updateRef, String(user.id)), input };
    return { type: 'inbound', inbound, reply: { address: (0, ids_js_1.userAddress)(String(user.id)) }, ...(lang === undefined ? {} : { lang }), ...labelOf(user) };
}
/** The press origin: the account, conversation, user and message for the host's binding check; the interaction token rides in its secret slot. */
function originOf(site, ids, token) {
    return (0, index_js_1.pressOriginOf)({
        application: site.instance, channel: ids.channel, user: ids.user, message: ids.message,
        sentRef: (0, ids_js_1.sentRefOf)(ids.channel, ids.message), interaction: ids.interaction,
    }, token);
}
/** A pressed button of a message. The signed `custom_id` stays in `data`; the origin names the application, conversation, user and message. */
function pressUpdate(body, site, context) {
    if (!(0, ids_js_1.isSnowflake)(body.id) || !(0, ids_js_1.isInteractionToken)(body.token))
        return (0, exports.ignored)('MALFORMED_PRESS');
    const updateRef = (0, index_js_1.namespacedUpdateRef)(site.channel, site.instance, `i:${body.id}`);
    if (body.application_id !== site.instance)
        return (0, exports.ignored)('OTHER_APP', updateRef);
    const user = userOf(body);
    const channel = channelOf(body);
    const message = isRecord(body.message) ? body.message.id : undefined;
    if (user === null)
        return (0, exports.ignored)('NO_SENDER', updateRef);
    if (channel === null || !(0, ids_js_1.isSnowflake)(message))
        return (0, exports.ignored)('MALFORMED_PRESS', updateRef);
    const { data } = body;
    const customId = isRecord(data) && data.component_type === BUTTON ? data.custom_id : undefined;
    if (typeof customId !== 'string' || !CUSTOM_ID.test(customId))
        return (0, exports.ignored)('NO_DATA', updateRef);
    const userId = String(user.id);
    const origin = originOf(site, { channel, user: userId, message, interaction: body.id }, body.token);
    return { type: 'press', envelope: envelopeOf(site, context, updateRef, userId), data: customId, origin, reply: { address: channel } };
}
/**
 * A verified body: `PING` (the handshake), a slash command or a pressed button. Any other shape is one `ignored` (never a throw).
 */
function parseDiscordBody(body, site, context) {
    if (!isRecord(body))
        return [(0, exports.ignored)('MALFORMED_BODY')];
    switch (body.type) {
        case PING: return [{ type: 'handshake', response: exports.PONG_BODY, contentType: 'application/json' }];
        case APPLICATION_COMMAND: return [commandUpdate(body, site, context)];
        case MESSAGE_COMPONENT: return [pressUpdate(body, site, context)];
        default: return [(0, exports.ignored)('UNSUPPORTED_INTERACTION')];
    }
}

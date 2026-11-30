"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ButtonCodec = exports.MAX_BUTTON_INDEX = exports.MAX_BUTTON_PAYLOAD_BYTES = void 0;
Object.defineProperty(exports, "isAudience", { enumerable: true, get: function () { return isAudience; } });
Object.defineProperty(exports, "audienceOf", { enumerable: true, get: function () { return audienceOf; } });
Object.defineProperty(exports, "signPlanButtons", { enumerable: true, get: function () { return signPlanButtons; } });
const mac_js_1 = require("./mac.js");
const webhook_js_1 = require("./webhook.js");
/** The longest payload `encode` writes (asserted by the tests): Telegram allows 64 bytes. */
exports.MAX_BUTTON_PAYLOAD_BYTES = 45;
exports.MAX_BUTTON_INDEX = 36 ** 2 - 1;
const MAX_EXPIRY_SECONDS = 36 ** 7 - 1;
const HANDLE_CHARS = 12;
const MAC_CHARS = 16;
const PAYLOAD = /^x1:([0-9a-z]):([A-Za-z0-9_-]{12}):([0-9a-z]{1,2}):([0-9a-z]{1,7}):([A-Za-z0-9_-]{16})$/;
const AUDIENCE = /^[A-Za-z0-9_.:-]{1,128}$/;
/** True for an audience `encode` / `decode` accept (`channel:instance`: `[A-Za-z0-9_.:-]`, 128 characters at most). */
function isAudience(audience) {
    return AUDIENCE.test(audience);
}
/** The expiry as the payload carries it (whole seconds), or null when it cannot be (NaN, past the epoch, beyond 7 base-36 digits). */
function expirySeconds(expiresAtMs) {
    const seconds = Math.ceil(expiresAtMs / 1000);
    return Number.isFinite(seconds) && seconds >= 1 && seconds <= MAX_EXPIRY_SECONDS ? seconds : null;
}
/** The audience of a connector instance's buttons: a payload signed for one bot never verifies for another. */
function audienceOf(connector) {
    return `${connector.channel}:${connector.instance}`;
}
/** Length-prefixed fields: no two field lists spell the same input. */
function framed(label, fields) {
    return [label, ...fields.map((field) => `${field.length}:${field}`)].join('|');
}
function signedPart(audience, handle, index, expiry) {
    return framed('vcc.btn.v1', [audience, handle, index, expiry]);
}
/** Encodes, verifies and binds button payloads. Keys: the `Mac` port (rotation) and a separate handle key. */
class ButtonCodec {
    #mac;
    #handleKey;
    constructor(mac, handleKey) {
        if (handleKey.length < 32)
            throw new Error('ButtonCodec: the handle key is 32 bytes or more');
        this.#mac = mac;
        this.#handleKey = handleKey;
    }
    /** The 12-character handle of a card: stable (an edited card keeps its buttons), unguessable without the key. */
    handleOf(card) {
        const part = card.kind === 'part' ? String(card.partIndex) : '';
        return (0, mac_js_1.hmacBase64url)(this.#handleKey, framed('vcc.card.v1', [card.conversationId, card.kind, card.cardRef, part])).slice(0, HANDLE_CHARS);
    }
    /** True when `handle` is this card's (constant time): the check after the host has read the card behind a handle. */
    matches(card, handle) {
        return (0, webhook_js_1.constantTimeEqual)(this.handleOf(card), handle);
    }
    /** The payload of button `index` of `card`, valid until `expiresAtMs`, for the connector instance `audience`. */
    encode(audience, card, index, expiresAtMs) {
        if (!AUDIENCE.test(audience))
            throw new Error('ButtonCodec: invalid audience');
        if (!Number.isInteger(index) || index < 0 || index > exports.MAX_BUTTON_INDEX)
            throw new Error('ButtonCodec: invalid index');
        const seconds = expirySeconds(expiresAtMs);
        if (seconds === null)
            throw new Error('ButtonCodec: invalid expiry');
        const handle = this.handleOf(card);
        const idx = index.toString(36);
        const exp = seconds.toString(36);
        const { keyId, mac } = this.#mac.sign(signedPart(audience, handle, idx, exp));
        return `x1:${keyId}:${handle}:${idx}:${exp}:${mac.slice(0, MAC_CHARS)}`;
    }
    /** Checks a payload WITHOUT reading anything: shape, MAC (constant time), then expiry against `nowMs`. */
    decode(audience, data, nowMs) {
        if (data.length > 64 || !AUDIENCE.test(audience))
            return { ok: false, code: 'MALFORMED' };
        const match = PAYLOAD.exec(data);
        if (match === null)
            return { ok: false, code: 'MALFORMED' };
        const [, keyId = '', handle = '', idx = '', exp = '', mac = ''] = match;
        if (!this.#mac.verify(signedPart(audience, handle, idx, exp), { keyId, mac }))
            return { ok: false, code: 'BAD_MAC' };
        if (nowMs >= parseInt(exp, 36) * 1000)
            return { ok: false, code: 'EXPIRED' };
        return { ok: true, handle, index: parseInt(idx, 36) };
    }
}
Object.defineProperty(exports, "ButtonCodec", { enumerable: true, get: function () { return ButtonCodec; } });
function cardOf(button, cards) {
    const { conversationId, ticketId, messageId } = cards;
    if (button.source?.type === 'question')
        return ticketId === undefined ? null : { conversationId, kind: 'question', cardRef: ticketId };
    if (button.source?.type === 'part')
        return messageId === undefined ? null : { conversationId, kind: 'part', cardRef: messageId, partIndex: button.source.index };
    return null;
}
/**
 * One signed payload per button of the plan, in order (docs/inbound.md §3: `source` and `index` say what a press
 * answers). A button without `source` / `index` (a plan of a core older than contract 1.3.0) or whose card the host
 * did not name cannot be signed: the delivery is refused rather than sent with a button nobody can resolve. An index out of
 * range or an expiry that cannot be written is refused by a code too (never a throw: the host supplies the expiry).
 */
function signPlanButtons(codec, audience, plan, cards, expiresAtMs) {
    const buttons = [];
    const handles = new Map();
    if (plan.buttons.length > 0 && expirySeconds(expiresAtMs) === null)
        return { ok: false, code: 'BUTTON_EXPIRY_INVALID' };
    for (const button of plan.buttons) {
        if (button.source === undefined || button.index === undefined)
            return { ok: false, code: 'BUTTON_UNSOURCED' };
        if (!Number.isInteger(button.index) || button.index < 0 || button.index > exports.MAX_BUTTON_INDEX)
            return { ok: false, code: 'BUTTON_INDEX_INVALID' };
        const card = cardOf(button, cards);
        if (card === null)
            return { ok: false, code: 'BUTTON_NO_CARD' };
        buttons.push({ button, data: codec.encode(audience, card, button.index, expiresAtMs) });
        const handle = codec.handleOf(card);
        handles.set(handle, { handle, card });
    }
    return { ok: true, buttons, handles: [...handles.values()] };
}

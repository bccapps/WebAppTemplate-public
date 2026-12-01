import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useKit } from '../context.js';
import { cardRefFor } from '../render/env.js';
import { AnswerOnView, ButtonRows, ErrorLine, FieldsView, LinkLine } from '../render/parts.js';
/**
 * A `card` part: title, state (named, never a colour alone), fields, link and the plan's buttons. A rich rendering by
 * `cardType` is an app slot (contract §2.4) that gets the same inputs and emits the same `press`. A card this surface
 * cannot answer shows its buttons disabled and the channels that can (R3).
 */
export function ActionCard({ block, env, buttons }) {
    const { slots, t } = useKit();
    const { plan, press, answerable } = env;
    const Slot = slots.cards?.[block.cardType];
    const busy = env.press.busyKey !== null;
    if (Slot) {
        return (_jsx(Slot, { ...(env.message === undefined ? {} : { messageId: env.message.id }), cardType: block.cardType, part: env.message?.parts[block.part], plan: plan, buttons: buttons, answerable: answerable, busy: busy, press: (button) => press.press(button, plan.buttons.indexOf(button)) }));
    }
    const stateId = `conv.card.state.${block.state}`;
    return (_jsxs("article", { className: "vcc-card", "data-vcc-block": "card", "data-vcc-state": block.state, "data-vcc-card-type": block.cardType, children: [_jsxs("header", { className: "vcc-card__head", children: [_jsx("strong", { className: "vcc-title", children: block.title }), _jsx("span", { className: "vcc-state", children: t(stateId) })] }), _jsx(FieldsView, { fields: block.fields }), block.url === undefined ? null : _jsx(LinkLine, { url: block.url }), _jsx(ButtonRows, { all: plan.buttons, buttons: buttons, disabled: env.disabled || !answerable.here || busy, busyKey: press.busyKey, cardRef: cardRefFor(env), onPress: press.press }), answerable.here || answerable.on.length === 0 ? null : _jsx(AnswerOnView, { channels: answerable.on }), press.error === null ? null : _jsx(ErrorLine, { code: press.error })] }));
}

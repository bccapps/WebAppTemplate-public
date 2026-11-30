import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { participantName, useKit, useThread } from '../context.js';
import { useEmit } from '../hooks.js';
/**
 * Who is typing, which agent is replying (waiting dots of the skin), and an interruption that was resolved. The status region
 * is always present so a change is announced politely; `invoke { command }` is emitted only when the host gave a stop command.
 */
export function ActivityIndicator({ typing = [], replying = [], interrupted, stopCommand, participants }) {
    const { t, skin } = useKit();
    const thread = useThread();
    const emit = useEmit();
    const { Button, Dots } = skin.primitives;
    const names = participants ?? thread.participants;
    const nameOf = (id) => participantName(names, id);
    const replier = replying[0];
    const state = replier !== undefined ? 'replying' : typing.length > 0 ? 'typing' : interrupted ? 'interrupted' : 'idle';
    return (_jsxs("div", { className: "vcc-activity", role: "status", "data-vcc-state": state, children: [typing.length === 1 && typing[0] !== undefined ? _jsx("span", { children: t('conv.activity.typing.one', { name: nameOf(typing[0]) }) }) : null, typing.length > 1 ? _jsx("span", { children: t('conv.activity.typing.many', { count: typing.length }) }) : null, replier === undefined ? null : _jsx(Dots, { label: t('conv.activity.replying', { name: nameOf(replier) }) }), replier !== undefined && stopCommand !== undefined ? (_jsx(Button, { kind: "plain", onClick: () => void emit({ type: 'invoke', command: stopCommand }), children: t('conv.activity.stop', { name: nameOf(replier) }) })) : null, interrupted ? _jsx("span", { children: t('conv.activity.interrupted', { name: nameOf(interrupted.by) }) }) : null] }));
}

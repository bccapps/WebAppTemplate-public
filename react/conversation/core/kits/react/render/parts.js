import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useKit } from '../context.js';
import { useOpenLink } from '../hooks.js';
import { channelList, formatSize } from './format.js';
const LINKABLE = /^(?:https?:\/\/|mailto:|\/)\S*$/i;
function kindOf(style) {
    return style === 'primary' || style === 'danger' ? style : 'neutral';
}
/** The buttons of a plan, grouped by `row` in the plan's order; labels are the plan's (already cut and masked). */
export function ButtonRows({ all, buttons, disabled, busyKey, cardRef, onPress }) {
    const { Button } = useKit().skin.primitives;
    if (buttons.length === 0)
        return null;
    const rows = new Map();
    buttons.forEach((button) => {
        const row = rows.get(button.row) ?? [];
        row.push([button, all.indexOf(button)]);
        rows.set(button.row, row);
    });
    return (_jsx("div", { className: "vcc-actions", children: [...rows.entries()].map(([row, items]) => (_jsx("div", { className: "vcc-row", role: "group", "data-vcc-row": row, children: items.map(([button, position]) => {
                const ref = cardRef(button);
                const key = `${ref ?? ''}:${button.index ?? position}`;
                return (_jsx(Button, { kind: kindOf(button.style), disabled: disabled || ref === null, busy: busyKey === key, "data-vcc-button": button.id, "data-vcc-index": button.index ?? position, onClick: () => onPress(button, position), children: button.label }, `${button.id}:${position}`));
            }) }, row))) }));
}
/** `label: value` pairs of a card, a summary or a notice: host data drawn as text. */
export function FieldsView({ fields }) {
    if (fields.length === 0)
        return null;
    return (_jsx("dl", { className: "vcc-fields", children: fields.map((field, index) => (_jsxs("div", { className: "vcc-field", children: [_jsx("dt", { children: field.label }), _jsx("dd", { children: field.value })] }, index))) }));
}
/** The address a plan wrote for a card, a notice or a question; opened by the app's `openLink` on a gesture, else shown as text. */
export function LinkLine({ url }) {
    const open = useOpenLink();
    if (!open || !LINKABLE.test(url))
        return _jsx("p", { className: "vcc-link", children: url });
    return (_jsx("p", { className: "vcc-link", children: _jsx("a", { href: url, rel: "noopener noreferrer nofollow", onClick: (event) => {
                event.preventDefault();
                open(url);
            }, children: url }) }));
}
/** The title, body, fields and link of a notice or of a question. */
export function SummaryView(props) {
    return (_jsxs("div", { className: "vcc-summary", "data-vcc-block": "summary", children: [_jsx("p", { className: "vcc-title", children: _jsx("strong", { children: props.title }) }), props.body === undefined ? null : _jsx("p", { className: "vcc-body", children: props.body }), _jsx(FieldsView, { fields: props.fields }), props.url === undefined ? null : _jsx(LinkLine, { url: props.url })] }));
}
/** A file tile (name, type, size); opening goes through the `attachments` port, with the opaque `ref` only. */
export function AttachmentTile({ file }) {
    const { ports, t } = useKit();
    const body = (_jsxs(_Fragment, { children: [_jsx("span", { className: "vcc-file__name", children: file.name }), _jsxs("span", { className: "vcc-file__meta", children: [file.mime, " ", formatSize(file.size, ports.i18n.lang)] })] }));
    const open = ports.attachments;
    if (!file.carried || !open) {
        return (_jsx("div", { className: "vcc-file", "data-vcc-block": "attachment", "data-vcc-attachment": file.ref, children: body }));
    }
    return (_jsx("button", { type: "button", className: "vcc-file vcc-file--open", "data-vcc-block": "attachment", "data-vcc-attachment": file.ref, "aria-label": t('conv.attachment.open', { name: file.name }), onClick: () => open.open(file.ref), children: body }));
}
/** The text of a progress part (`label (45%)`); the bar is only a decoration read from `permille`. */
export function ProgressLine({ label, permille }) {
    const percent = permille === undefined ? undefined : Math.min(100, Math.max(0, Math.round(permille / 10)));
    return (_jsxs("p", { className: "vcc-progress", "data-vcc-block": "progress", children: [_jsx("span", { children: percent === undefined ? label : `${label} (${percent}%)` }), percent === undefined ? null : (_jsx("span", { className: "vcc-bar", "aria-hidden": "true", children: _jsx("span", { className: "vcc-bar__fill", style: { width: `${percent}%` } }) }))] }));
}
/** R3: the channels that can answer, as text (not only a tooltip), from the catalogue's channel names. */
export function AnswerOnView({ channels }) {
    const { t } = useKit();
    return (_jsx("p", { className: "vcc-answer-on", role: "note", "data-vcc-block": "answerOn", children: t('conv.action.answerOn', { channels: channelList(t, channels) }) }));
}
/** The failure of a press or of a send, with the host's code (kept to the contract's shape). */
export function ErrorLine({ code }) {
    const { t } = useKit();
    return (_jsx("p", { className: "vcc-error", role: "alert", children: t('conv.question.error', { code }) }));
}
/** The `notice` part of a message, in the line of the thread: the plan's text, nothing to press. */
export function NoticeLine({ text }) {
    return (_jsx("p", { className: "vcc-notice-line", role: "note", "data-vcc-block": "notice", children: text }));
}

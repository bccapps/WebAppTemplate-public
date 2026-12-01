import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useKit } from '../context.js';
/** The open list of `@` suggestions: a listbox whose active option the field announces (`aria-activedescendant`), and a polite count. */
export function MentionList({ mentions }) {
    const { t } = useKit();
    const { open, items, active, listId, optionId, choose } = mentions;
    return (_jsxs(_Fragment, { children: [_jsx("p", { className: "vcc-sr", role: "status", children: open ? t('conv.composer.mentionsCount', { count: items.length }) : '' }), open ? (_jsx("ul", { id: listId, className: "vcc-mentions", role: "listbox", "aria-label": t('conv.composer.mentions'), children: items.map((item, index) => (_jsxs("li", { id: optionId(index), className: "vcc-mention", role: "option", "aria-selected": index === active, "data-vcc-mention": item.id, "data-vcc-active": index === active ? 'true' : undefined, onMouseDown: (event) => event.preventDefault(), onClick: () => choose(index), children: [_jsx("span", { className: "vcc-mention__label", children: item.label }), item.detail === undefined ? null : _jsx("span", { className: "vcc-mention__detail", children: item.detail })] }, item.id))) })) : null] }));
}

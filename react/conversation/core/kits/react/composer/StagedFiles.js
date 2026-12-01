import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useKit } from '../context.js';
import { formatSize } from '../render/format.js';
/** The files staged for the next send: name, type, size, and a button that removes each (named with the file). */
export function StagedFiles({ files, disabled, onRemove }) {
    const { skin, t, ports } = useKit();
    const { Button } = skin.primitives;
    if (files.length === 0)
        return null;
    return (_jsx("ul", { className: "vcc-staged", "aria-label": t('conv.composer.files'), children: files.map((file) => (_jsxs("li", { className: "vcc-staged__file", "data-vcc-staged": file.ref, children: [_jsx("span", { className: "vcc-file__name", children: file.name }), _jsxs("span", { className: "vcc-file__meta", children: [file.mime, " ", formatSize(file.size, ports.i18n.lang)] }), _jsx(Button, { kind: "plain", disabled: disabled, "aria-label": t('conv.composer.removeFile', { name: file.name }), onClick: () => onRemove(file), children: _jsx("span", { "aria-hidden": "true", children: "\u00D7" }) })] }, file.ref))) }));
}

import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useKit } from '../context.js';
import { formatSize } from '../render/format.js';
const READY = { state: 'ready' };
function StagedFile({ file, status, disabled, onRemove }) {
    const { skin, t, ports } = useKit();
    const { Button } = skin.primitives;
    return (_jsxs("li", { className: "vcc-staged__file", "data-vcc-staged": file.ref, "data-vcc-file-state": status.state, "aria-busy": status.state === 'uploading' ? true : undefined, children: [_jsx("span", { className: "vcc-file__name", children: file.name }), _jsxs("span", { className: "vcc-file__meta", children: [file.mime, " ", formatSize(file.size, ports.i18n.lang)] }), status.state === 'uploading' ? _jsx("span", { className: "vcc-file__state", role: "status", children: t('conv.composer.fileUploading') }) : null, status.state === 'refused' ? _jsx("span", { className: "vcc-file__state vcc-file__state--refused", role: "alert", children: t('conv.composer.fileRefused', { reason: status.reason }) }) : null, _jsx(Button, { kind: "plain", disabled: disabled, "aria-label": t('conv.composer.removeFile', { name: file.name }), onClick: () => onRemove(file), children: _jsx("span", { "aria-hidden": "true", children: "\u00D7" }) })] }));
}
/**
 * The files staged for the next send: name, type, size, the state the app reports (uploading, refused with its reason) and a button
 * that removes each (named with the file).
 */
export function StagedFiles({ files, disabled, onRemove, statusOf }) {
    const { t } = useKit();
    if (files.length === 0)
        return null;
    return (_jsx("ul", { className: "vcc-staged", "aria-label": t('conv.composer.files'), children: files.map((file) => (_jsx(StagedFile, { file: file, status: statusOf?.(file) ?? READY, disabled: disabled, onRemove: onRemove }, file.ref))) }));
}

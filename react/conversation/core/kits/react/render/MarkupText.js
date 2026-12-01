import { jsx as _jsx } from "react/jsx-runtime";
import { useKit } from '../context.js';
import { useDecorate } from '../decorate.js';
import { MarkdownText } from '../md/MarkdownText.js';
/**
 * A text the plan wrote, read by `plan.markup` (contract §2.3): `md` through the allow-listed renderer, everything else as it
 * is (spaces and line breaks kept). A markup this kit does not know is plain text, so a tag is never interpreted (R1, R7).
 */
export function MarkupText({ markup, text, typed }) {
    const { Line } = useKit().skin.primitives;
    const decorate = useDecorate();
    if (markup === 'md')
        return _jsx(MarkdownText, { source: text });
    return (_jsx("div", { className: "vcc-plain", "data-vcc-markup": "plain", children: _jsx(Line, { text: text, typed: typed, ...(decorate ? { decorate } : {}) }) }));
}

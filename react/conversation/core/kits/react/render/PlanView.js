import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { ActionCard } from '../components/ActionCard.js';
import { ChoiceChips } from '../components/ChoiceChips.js';
import { useKit, useThread } from '../context.js';
import { cardRefFor, claimedBy, readableBlocks, unclaimed } from './env.js';
import { MarkupText } from './MarkupText.js';
import { outcomeText } from './outcome.js';
import { AnswerOnView, AttachmentTile, ButtonRows, ErrorLine, NoticeLine, ProgressLine, SummaryView } from './parts.js';
function BlockItem({ block, env, buttons }) {
    const { t } = useKit();
    const { participants } = useThread();
    const claimed = claimedBy(env.plan, block);
    switch (block.type) {
        case 'text':
            return (_jsx("div", { className: "vcc-text", "data-vcc-block": "text", children: _jsx(MarkupText, { markup: block.markup, text: block.text, typed: env.typed }) }));
        case 'card':
            return _jsx(ActionCard, { block: block, env: env, buttons: claimed });
        case 'choices':
            return _jsx(ChoiceChips, { prompt: block.prompt, buttons: claimed, env: env });
        case 'notice':
            return _jsx(NoticeLine, { text: block.text });
        case 'attachment':
            return _jsx(AttachmentTile, { file: block });
        case 'progress':
            return _jsx(ProgressLine, { label: block.label, permille: block.permille });
        case 'summary':
            return (_jsxs(_Fragment, { children: [_jsx(SummaryView, { title: block.title, body: block.body, fields: block.fields, url: block.url }), buttons ? _jsx(PlanButtons, { env: env, list: claimed }) : null] }));
        case 'outcome':
            return (_jsx("p", { className: "vcc-outcome", role: "status", "data-vcc-block": "outcome", "data-vcc-closure": block.closure, children: outcomeText({ ...block }, participants, t) }));
        case 'answerOn':
            return _jsx(AnswerOnView, { channels: block.channels });
    }
}
/** The plan's buttons for a list, routed by the single `cardRef` rule; disabled while an answer is in flight (R4) or not answerable here (R3). */
export function PlanButtons({ env, list }) {
    const { press, plan, answerable } = env;
    if (list.length === 0)
        return null;
    return (_jsxs(_Fragment, { children: [_jsx(ButtonRows, { all: plan.buttons, buttons: list, disabled: env.disabled || !answerable.here || press.busyKey !== null, busyKey: press.busyKey, cardRef: cardRefFor(env), onPress: press.press }), press.error === null ? null : _jsx(ErrorLine, { code: press.error })] }));
}
/**
 * A plan drawn for the person (contract §2.3): its `blocks` when the kit reads them all, its `chunks` otherwise (an unknown
 * block kind, a core older than 1.3, a surface without rich cards): the text of the plan is never lost (R7).
 */
export function PlanView({ env, skip = [], withButtons = true }) {
    const { t } = useKit();
    const { plan } = env;
    if (!Array.isArray(plan.chunks))
        return _jsx("p", { className: "vcc-unknown", children: t('conv.view.unknown') });
    const blocks = readableBlocks(plan);
    if (blocks === null) {
        return (_jsxs(_Fragment, { children: [plan.chunks.map((chunk, index) => (_jsx("div", { className: "vcc-text", "data-vcc-block": "text", children: _jsx(MarkupText, { markup: plan.markup, text: chunk, typed: env.typed }) }, index))), plan.attachments.map((file) => (_jsx(AttachmentTile, { file: { ...file, carried: true } }, file.ref))), withButtons ? _jsx(PlanButtons, { env: env, list: plan.buttons }) : null] }));
    }
    return (_jsxs(_Fragment, { children: [blocks
                .filter((block) => !skip.includes(block.type))
                .map((block, index) => (_jsx(BlockItem, { block: block, env: env, buttons: withButtons }, index))), withButtons ? _jsx(PlanButtons, { env: env, list: unclaimed(plan, blocks) }) : null] }));
}

import { cardRefOf } from '../press.js';
export const KNOWN_BLOCKS = new Set([
    'text',
    'card',
    'choices',
    'notice',
    'attachment',
    'progress',
    'summary',
    'outcome',
    'answerOn',
]);
/** The blocks of a plan when the kit can read all of them; `null` sends the plan to its chunks (R7: the text is never lost). */
export function readableBlocks(plan) {
    const { blocks } = plan;
    if (!Array.isArray(blocks))
        return null;
    return blocks.every((block) => KNOWN_BLOCKS.has(block.type)) ? blocks : null;
}
/** The buttons the plan attaches to one block, by `source` (contract 1.3.0): a part block takes its part's, a summary the question's. */
export function claimedBy(plan, block) {
    const part = block.type === 'card' || block.type === 'choices' ? block.part : undefined;
    const wanted = (button) => {
        if (block.type === 'summary')
            return button.source?.type === 'question';
        return part !== undefined && button.source?.type === 'part' && button.source.index === part;
    };
    return plan.buttons.filter(wanted);
}
/** Buttons no block claimed (a plan of a core older than 1.3, or a source this kit does not place): still shown, never lost. */
export function unclaimed(plan, blocks) {
    const taken = new Set();
    for (const block of blocks)
        claimedBy(plan, block).forEach((button) => taken.add(button));
    return plan.buttons.filter((button) => !taken.has(button));
}
export function cardRefFor(env) {
    const ids = { messageId: env.message?.id, ticketId: env.ticketId };
    return (button) => cardRefOf(button, ids);
}

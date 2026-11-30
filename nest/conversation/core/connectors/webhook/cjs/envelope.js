"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ENVELOPE_SCHEMA = void 0;
Object.defineProperty(exports, "buildEnvelope", { enumerable: true, get: function () { return buildEnvelope; } });
exports.ENVELOPE_SCHEMA = 'vcc.webhook.delivery/1';
function outcomeOf(blocks) {
    for (const block of blocks) {
        if (block.type !== 'outcome')
            continue;
        return { closure: block.closure, ...(block.actionId === undefined ? {} : { actionId: block.actionId }), ...(block.via === undefined ? {} : { via: block.via }) };
    }
    return undefined;
}
function answerOnOf(blocks) {
    for (const block of blocks)
        if (block.type === 'answerOn')
            return [...block.channels];
    return undefined;
}
/** The envelope of one delivery. Buttons, fallback replies and attachment refs are not part of it. */
function buildEnvelope(request, sentAtMs) {
    const { plan, key, conversationId } = request;
    const blocks = plan.blocks ?? [];
    const outcome = outcomeOf(blocks);
    const answerOn = answerOnOf(blocks);
    return {
        schema: exports.ENVELOPE_SCHEMA,
        deliveryKey: key,
        ...(conversationId === undefined ? {} : { conversation: conversationId }),
        sentAt: new Date(sentAtMs).toISOString(),
        markup: plan.markup,
        chunks: [...plan.chunks],
        attachments: plan.attachments.map(({ name, mime, size }) => ({ name, mime, size })),
        ...(answerOn === undefined ? {} : { answerOn }),
        ...(outcome === undefined ? {} : { outcome }),
    };
}

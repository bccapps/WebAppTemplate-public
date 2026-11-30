"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.gateRunner = gateRunner;
/** Runs a handler call; whatever it throws (even synchronously) becomes the safe `fallback`, traced by id. */
async function safely(call, fallback, onFailure) {
    try {
        return await call();
    }
    catch {
        onFailure();
        return fallback;
    }
}
/**
 * Wraps the optional gate handlers: the answer the core waits for is built here, from the handler's result or, when it
 * throws, from the safe reading of the failure. Without a handler: no response and a `conv.kit.unhandled` trace.
 */
function gateRunner(handlers, context, now, tracer) {
    const failure = (action, ticketId) => () => tracer.error('conv.kit.handler_failed', context.conversationId, { action, ticketId });
    const unhandled = (action) => {
        tracer.warn('conv.kit.unhandled', context.conversationId, { action });
        return [];
    };
    return {
        async checkAnswer(action) {
            const { ticketId, updateRef, answer } = action;
            if (handlers.checkAnswer === undefined)
                return unhandled(action.type);
            const refuse = { type: 'refuse', code: 'handler_failed' };
            const verdict = await safely(async () => handlers.checkAnswer(ticketId, updateRef, answer, context), refuse, failure(action.type, ticketId));
            return [{ type: 'answerChecked', t: now(), ticketId, updateRef, verdict }];
        },
        async consumeProof(action) {
            const { ticketId, updateRef, participantId, until } = action;
            if (handlers.consumeProof === undefined)
                return unhandled(action.type);
            const valid = await safely(async () => handlers.consumeProof({ ticketId, updateRef, participantId, until }, context), false, failure(action.type, ticketId));
            return [{ type: 'proofConsumed', t: now(), ticketId, until, valid }];
        },
        async applyAnswer(action) {
            const { ticketId, answer, until } = action;
            if (handlers.applyAnswer === undefined)
                return unhandled(action.type);
            const uncertain = { type: 'uncertain' };
            const result = await safely(async () => handlers.applyAnswer(ticketId, answer, until, context), uncertain, failure(action.type, ticketId));
            return [{ type: 'answerApplied', t: now(), ticketId, until, result }];
        },
        async dispatchOutcome(action) {
            const { outcome, attempt } = action;
            if (handlers.dispatchOutcome === undefined)
                return unhandled(action.type);
            const ok = await safely(async () => handlers.dispatchOutcome(outcome, attempt, context), false, failure(action.type, outcome.ticketId));
            return [{ type: 'outcomeDispatched', t: now(), ticketId: outcome.ticketId, attempt, ok }];
        },
    };
}

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ActionExecutor = void 0;
const gateResponses_1 = require("./gateResponses");
const portResponses_1 = require("./portResponses");
/** The compiler refuses a new `EngineAction` variant no `case` handles. */
function assertNever(action) {
    throw new Error(`unhandled engine action ${JSON.stringify(action)}`);
}
/**
 * Executes the actions of a `StepResult` in the order the core rendered them, one at a time (S5), and returns the events
 * to give the core back, in the order of the actions that produced them. It never throws: a port that fails answers
 * `portFailed`; a ticket write that throws is traced and left without a `ticketSync` (the core drops it after its timeout).
 */
class ActionExecutor {
    ports;
    tracer;
    constructor(ports, tracer) {
        this.ports = ports;
        this.tracer = tracer;
    }
    async run(actions, context) {
        const responses = [];
        for (const action of actions) {
            try {
                responses.push(...(await this.#one(action, context)));
            }
            catch {
                this.tracer.error('conv.kit.action_failed', context.conversationId, { action: action.type });
            }
        }
        return responses;
    }
    #one(action, context) {
        const handlers = this.ports.handlers ?? {};
        const handlerContext = { conversationId: context.conversationId };
        const gate = (0, gateResponses_1.gateRunner)(handlers, handlerContext, context.now, this.tracer);
        switch (action.type) {
            case 'persistTicket':
                return this.#persist(action, context);
            case 'deliver':
                return (0, portResponses_1.runDeliver)(action, this.ports, context.now);
            case 'render':
                return (0, portResponses_1.runRender)(action, this.ports, context.now);
            case 'embed':
                return (0, portResponses_1.runEmbed)(action, this.ports, context.now);
            case 'storeSave':
            case 'storeLoad':
                return (0, portResponses_1.runStore)(action, this.ports, context.now);
            case 'checkAnswer':
                return gate.checkAnswer(action);
            case 'consumeProof':
                return gate.consumeProof(action);
            case 'applyAnswer':
                return gate.applyAnswer(action);
            case 'dispatchOutcome':
                return gate.dispatchOutcome(action);
            case 'log':
                return this.#log(action, context);
            case 'resolved':
            case 'notifyTicket':
            case 'reopened':
            case 'confirmRemind':
            case 'confirmExpired':
                return this.#notify(action, handlers, handlerContext);
            default:
                return assertNever(action);
        }
    }
    async #persist(action, context) {
        const { ticket, expected, writeId } = action;
        try {
            const result = await this.ports.tickets.write({ conversationId: context.conversationId, ticket, ...(expected === undefined ? {} : { expected }) });
            return [{ type: 'ticketSync', t: context.now(), ticket: result.stored ?? ticket, writeId, applied: result.applied }];
        }
        catch {
            this.tracer.error('conv.kit.ticket_write_failed', context.conversationId, { ticketId: ticket.id, writeId });
            return [];
        }
    }
    #log(action, context) {
        try {
            this.ports.log?.write(action.record, context.conversationId);
        }
        catch {
            // A broken sink never breaks the cycle.
        }
        return [];
    }
    /** The actions that expect no answer: handed to their handler (if any), failures traced. */
    async #notify(action, handlers, context) {
        try {
            await this.#deliverNotice(action, handlers, context);
        }
        catch {
            this.tracer.error('conv.kit.handler_failed', context.conversationId, { action: action.type });
        }
        return [];
    }
    async #deliverNotice(action, handlers, context) {
        switch (action.type) {
            case 'resolved':
                return handlers.resolved?.(action.resolution, context);
            case 'notifyTicket':
                return handlers.notifyTicket?.(action.ticketId, action.recipients, action.reason, context);
            case 'reopened':
                return handlers.reopened?.(action.ticketId, action.outcome, context);
            case 'confirmRemind':
                return handlers.confirmRemind?.(action.confirmId, action.participantId, context);
            case 'confirmExpired':
                return handlers.confirmExpired?.(action.confirmId, context);
        }
    }
}
exports.ActionExecutor = ActionExecutor;

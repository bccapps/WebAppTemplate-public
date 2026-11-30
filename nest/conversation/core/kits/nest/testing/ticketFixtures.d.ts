import type { CoreConfig, EngineEvent, Ticket, TicketExpectation } from '../core/types';
export declare const EXPIRES_AT = 600000;
/** A fresh conversation id (the suites share one database, never a conversation). */
export declare function freshId(prefix: string): string;
/** An open ticket (question of two actions, two recipients, no claim, dispatch `none`). */
export declare function openTicket(id: string, overrides?: Partial<Ticket>): Ticket;
/** The ticket after an answer: `answered`, the outcome's hand-over pending (what the core writes on a direct answer). */
export declare function answeredTicket(ticket: Ticket, by: string, actionId: string, at: number): Ticket;
export declare const openExpectation: (at: number) => TicketExpectation;
/** A valid conversation for the engine race: two humans and an agent. */
export declare function raceConfig(conversationId: string): CoreConfig;
export declare function askEvent(ticket: Ticket, t: number): EngineEvent;
/** A button press on the ticket's card by `participantId`, as a webhook would deliver it (hashed `ref`, linked assurance). */
export declare function pressEvent(ticketId: string, participantId: string, actionIndex: number, t: number, updateRef: string): EngineEvent;

import { URGENT_SECONDS } from './contractMeta.js';
/** Whole seconds until the expiry on the host's clock (never below zero). */
export function secondsLeft(expiresAt, now) {
    return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}
/**
 * The phase on the host's clock: a ticket still `open` past its `expiresAt` is `expired` here, without waiting for the host's
 * next ticket; under `URGENT_SECONDS` it is `urgent`. A status the kit does not know is `closed`: no action, no outcome (R7).
 */
export function phaseOf(ticket, now) {
    const status = ticket.status;
    if (status === 'answered' || status === 'cancelled' || status === 'expired')
        return status;
    if (status !== 'open')
        return 'closed';
    if (now >= ticket.expiresAt)
        return 'expired';
    return secondsLeft(ticket.expiresAt, now) < URGENT_SECONDS ? 'urgent' : 'open';
}
export const isActionable = (phase) => phase === 'open' || phase === 'urgent';
/**
 * R5: a closed ticket never becomes actionable again here. After a closure was seen, an `open` ticket of the same id reopens
 * the card only if its `expiresAt` is later than the closed one's (the host reopened it with a new deadline); an older `open`
 * ticket that arrives late is ignored, with its plan. Anything else is accepted.
 */
export function acceptTicket(kept, incoming) {
    if (kept.ticket.id !== incoming.ticket.id)
        return incoming;
    const keptClosed = kept.ticket.status !== 'open';
    const staleOpen = incoming.ticket.status === 'open' && incoming.ticket.expiresAt <= kept.ticket.expiresAt;
    return keptClosed && staleOpen ? kept : incoming;
}

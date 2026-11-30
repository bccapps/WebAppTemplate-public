"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.eventTime = eventTime;
exports.stampEvents = stampEvents;
/** The `t` of an event (`inbound` carries it inside the inbound event). */
function eventTime(event) {
    return event.type === 'inbound' ? event.inbound.t : event.t;
}
function withTime(event, t) {
    return event.type === 'inbound' ? { ...event, inbound: { ...event.inbound, t } } : { ...event, t };
}
/**
 * S3: the clock of a conversation never goes backwards. Every event's `t` is raised to the greatest `t` already sent (`floor`,
 * the kit's `last_t` column) and to the one of the event before it in the batch; it is never lowered. The core can then never
 * answer `CLOCK_REGRESSION` for an event the kit sent.
 */
function stampEvents(events, floor) {
    let lastT = floor;
    let clamped = 0;
    const stamped = events.map((event) => {
        const t = eventTime(event);
        if (t >= lastT) {
            lastT = t;
            return event;
        }
        clamped += 1;
        return withTime(event, lastT);
    });
    return { events: stamped, lastT, clamped };
}

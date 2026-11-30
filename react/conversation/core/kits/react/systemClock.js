/**
 * The `clock` port on the system clock, for an app whose core events are stamped with epoch milliseconds. This file is the
 * only place of the kit that reads the system time; a component only ever reads the port (a fake one in the tests).
 */
export const systemClock = {
    now: () => Date.now(),
    subscribe: (listener, intervalMs) => {
        const timer = setInterval(listener, intervalMs);
        return () => clearInterval(timer);
    },
};

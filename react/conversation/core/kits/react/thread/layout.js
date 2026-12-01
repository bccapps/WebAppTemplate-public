export const isMessage = (item) => item.kind === undefined || item.kind === 'message';
/** The stable key of an item of the thread. */
export function itemKey(item) {
    if (item.kind === 'host')
        return `host:${item.id}`;
    if (item.kind === 'notice')
        return `notice:${item.id}`;
    if (item.kind === 'ticket')
        return `ticket:${item.ticket.id}`;
    return `message:${item.message.id}`;
}
const formatters = new Map();
/** `YYYY-MM-DD` of an instant in a time zone (the reader's when none); `null` for a value that is not a date or a zone Intl does not know. */
export function dayKey(at, timeZone) {
    const id = timeZone ?? '';
    try {
        let format = formatters.get(id);
        if (format === undefined) {
            format = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...(timeZone === undefined ? {} : { timeZone }) });
            formatters.set(id, format);
        }
        return format.format(at);
    }
    catch {
        return null;
    }
}
/** Whole days from `from` to `to` (two `YYYY-MM-DD` keys); `null` when either is unreadable. */
export function dayDistance(from, to) {
    const utc = (key) => {
        const [y, m, d] = key.split('-').map(Number);
        return Date.UTC(y ?? Number.NaN, (m ?? Number.NaN) - 1, d ?? Number.NaN);
    };
    const diff = (utc(to) - utc(from)) / 86_400_000;
    return Number.isFinite(diff) ? Math.round(diff) : null;
}
/** Every item the kit draws itself, in order, the rows of the app (`HostItem`) opened up: what scrolling, reading and counting look at. */
export function flattenItems(items) {
    return items.flatMap((item) => (item.kind === 'host' ? flattenItems(item.items ?? []) : [item]));
}
function breaksGroup(group, previous, next) {
    if (!group.groupBreak)
        return false;
    try {
        return group.groupBreak(previous, next) === true;
    }
    catch {
        return false;
    }
}
function layMessage(item, key, options, sweep) {
    const today = options.days === false ? null : dayKey(item.message.at, options.days.timeZone);
    const day = today !== null && today !== sweep.lastDay ? today : null;
    if (today !== null)
        sweep.lastDay = today;
    const { previous } = sweep;
    const grouped = options.group !== false &&
        day === null &&
        item.message.id !== options.unreadFromMessageId &&
        previous !== undefined &&
        isMessage(previous) &&
        previous.message.author === item.message.author &&
        (options.group.windowMs === undefined || item.message.at - previous.message.at <= options.group.windowMs) &&
        !breaksGroup(options.group, previous, item);
    sweep.previous = item;
    return { key, item, day, grouped };
}
function sweepRows(items, options, sweep) {
    return items.map((item) => {
        const key = itemKey(item);
        if (item.kind === 'host') {
            // A row of the app breaks a run of one author, before and after what it holds.
            sweep.previous = undefined;
            const rows = sweepRows(item.items ?? [], options, sweep);
            sweep.previous = undefined;
            return { key, item, day: null, grouped: false, rows };
        }
        if (!isMessage(item)) {
            sweep.previous = item;
            return { key, item, day: null, grouped: false };
        }
        return layMessage(item, key, options, sweep);
    });
}
/** Where the separators and the collapsed headers go: a pure function of the items and the options. */
export function layoutRows(items, options) {
    return sweepRows(items, options, { lastDay: null, previous: undefined });
}
/** Whether a message is folded: the app's decision first, then the length of its plan's text. */
export function isFolded(item, options) {
    if (options === false || item.message.deletedAt !== undefined)
        return false;
    const decided = options.collapsed?.(item);
    if (decided !== undefined)
        return decided;
    if (options.maxChars === undefined || item.plan.edits !== undefined || item.plan.buttons.length > 0)
        return false;
    const chunks = item.plan.chunks;
    const length = Array.isArray(chunks) ? chunks.reduce((sum, chunk) => sum + (typeof chunk === 'string' ? chunk.length : 0), 0) : 0;
    return length > options.maxChars;
}

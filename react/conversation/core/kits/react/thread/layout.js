export const isMessage = (item) => item.kind === undefined || item.kind === 'message';
/** The stable key of an item of the thread. */
export function itemKey(item) {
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
/** Where the separators and the collapsed headers go: a pure function of the items and the options. */
export function layoutRows(items, options) {
    let lastDay = null;
    return items.map((item, index) => {
        const key = itemKey(item);
        if (!isMessage(item))
            return { key, item, day: null, grouped: false };
        const today = options.days === false ? null : dayKey(item.message.at, options.days.timeZone);
        const day = today !== null && today !== lastDay ? today : null;
        if (today !== null)
            lastDay = today;
        const previous = items[index - 1];
        const grouped = options.group !== false &&
            day === null &&
            item.message.id !== options.unreadFromMessageId &&
            previous !== undefined &&
            isMessage(previous) &&
            previous.message.author === item.message.author &&
            (options.group.windowMs === undefined || item.message.at - previous.message.at <= options.group.windowMs);
        return { key, item, day, grouped };
    });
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

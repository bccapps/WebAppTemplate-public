const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'];
/** `m:ss` (or `h:mm:ss`): a number, not a sentence. */
export function formatDuration(totalSeconds) {
    const seconds = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = String(seconds % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
/** A file size in the person's locale (`2 MB`, `1,5 Mo`); a bad language tag falls back to English. */
export function formatSize(bytes, lang) {
    let unit = 0;
    let value = Math.max(0, bytes);
    while (value >= 1024 && unit < UNITS.length - 1) {
        value /= 1024;
        unit += 1;
    }
    const options = { style: 'unit', unit: UNITS[unit], unitDisplay: 'narrow', maximumFractionDigits: 1 };
    try {
        return new Intl.NumberFormat(lang, options).format(value);
    }
    catch {
        return new Intl.NumberFormat('en', options).format(value);
    }
}
/** The catalogue name of a channel kind; an unknown kind is shown by its identifier (contract §5). */
export function channelName(t, kind) {
    const id = `conv.channel.${kind}`;
    const name = t(id);
    return name === id ? kind : name;
}
export function channelList(t, kinds) {
    return kinds.map((kind) => channelName(t, kind)).join(', ');
}
/** An ISO instant for `<time dateTime>`; `undefined` for a value the host gave that is not a date (never throws). */
export function isoTime(at) {
    const date = new Date(at);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

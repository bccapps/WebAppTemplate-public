import { jsx as _jsx } from "react/jsx-runtime";
import { useKit } from '../context.js';
import { dayDistance, dayKey } from './layout.js';
/** « Today », « Yesterday », else the full date in the person's language and time zone. */
export function dayLabel(day, at, now, lang, timeZone, t) {
    const today = dayKey(now, timeZone);
    const gap = today === null ? null : dayDistance(day, today);
    if (gap === 0)
        return t('conv.thread.today');
    if (gap === 1)
        return t('conv.thread.yesterday');
    try {
        return new Intl.DateTimeFormat(lang, { dateStyle: 'full', ...(timeZone === undefined ? {} : { timeZone }) }).format(at);
    }
    catch {
        return day;
    }
}
/** The line that opens a day of the thread. */
export function DaySeparator({ day, at, now, timeZone }) {
    const { ports, t } = useKit();
    const label = dayLabel(day, at, now, ports.i18n.lang, timeZone, t);
    return (_jsx("div", { className: "vcc-day", role: "separator", "aria-label": label, "data-vcc-day": day, children: _jsx("time", { dateTime: day, children: label }) }));
}

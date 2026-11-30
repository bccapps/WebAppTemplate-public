"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "splitByCap", { enumerable: true, get: function () { return splitByCap; } });
Object.defineProperty(exports, "noticeLines", { enumerable: true, get: function () { return noticeLines; } });
/** The words of the core's table (`core/src/util/project/words.rs`: `attachment`, `colon`, `units`), per language. */
const WORDS = {
    fr: { label: 'Pièce jointe', colon: ' : ', units: ['o', 'Ko', 'Mo'] },
    en: { label: 'Attachment', colon: ': ', units: ['B', 'KB', 'MB'] },
};
const total = (files) => files.reduce((sum, file) => sum + file.size, 0);
/**
 * The files within `maxBytes` in total, and the rest. The LARGEST file is degraded first (the later one on a tie) until
 * the total fits, which keeps the most files attached.
 */
function splitByCap(files, maxBytes) {
    const dropped = new Set();
    let remaining = total(files);
    const bySize = files.map((file, index) => ({ index, size: file.size })).sort((a, b) => b.size - a.size || b.index - a.index);
    for (const { index, size } of bySize) {
        if (remaining <= maxBytes)
            break;
        dropped.add(index);
        remaining -= size;
    }
    return { kept: files.filter((_, index) => !dropped.has(index)), degraded: files.filter((_, index) => dropped.has(index)) };
}
/** A size in whole units, rounded down (`76 Mo`), as the core writes it. */
function humanSize(size, units) {
    if (size < 1024)
        return `${size} ${units[0]}`;
    return size < 1_048_576 ? `${Math.floor(size / 1024)} ${units[1]}` : `${Math.floor(size / 1_048_576)} ${units[2]}`;
}
/** One plain line per file left out of the mail (`Pièce jointe : clip.mp4 (76 Mo)`), for the caller to escape. */
function noticeLines(files, lang, redact) {
    const { label, colon, units } = WORDS[lang];
    return files.map((file) => `${label}${colon}${redact(file.filename)} (${humanSize(file.size, units)})`);
}

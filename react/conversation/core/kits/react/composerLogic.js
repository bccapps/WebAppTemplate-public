/**
 * A line that starts with `/` is a command (`command { name, args }`): split on spaces, the name taken as typed (the core
 * compares it exactly, docs/commands.md §5). A lone `/` or `/ x` is not a command: it goes out as text.
 */
export function parseSlash(line) {
    const trimmed = line.trimStart();
    if (!trimmed.startsWith('/'))
        return null;
    const [name, ...args] = trimmed.slice(1).trim().split(/\s+/);
    if (name === undefined || name === '' || trimmed.slice(1, 2).trim() === '')
        return null;
    return { name, args: args.filter((arg) => arg !== '') };
}
/** The input a line becomes: a command, or a text with the recognised intent and the reply context (never more than the gesture gave). */
export function inputOfLine(line, context) {
    const command = context.slash === false ? null : parseSlash(line);
    if (command !== null)
        return { type: 'command', name: command.name, args: command.args };
    const { intent, replyTo, replyToCard, threadId } = context;
    return {
        type: 'text',
        text: line,
        ...(intent === undefined ? {} : { intent }),
        ...(replyTo === undefined ? {} : { replyTo }),
        ...(replyToCard === undefined ? {} : { replyToCard }),
        ...(threadId === undefined ? {} : { threadId }),
    };
}
/** `parseSlash` unless the composer reads no commands (`commands: false`): then no line is one. */
export function commandOfLine(line, slash) {
    return slash ? parseSlash(line) : null;
}
/**
 * How many staged files will count toward `maxFiles`: the ones that will be sent (or are still going up). A file the app refused stays
 * listed but never leaves, so it does not take a place.
 */
export function countedFiles(files, refused) {
    return files.filter((file) => !refused(file)).length;
}
/** The `lang` key of a core request: BCP 47 with a dash (`en_US` becomes `en-US`). */
export function coreLang(lang) {
    return lang.replace('_', '-');
}
/** Lines past this length are not offered to the recognisers (the core bounds what it reads). */
export const RECOGNISE_MAX = 2000;
const MENTION_QUERY_MAX = 40;
/**
 * The mention being typed at `caret`: an `@` at the start of the text or after a space, followed by up to 40 characters that hold no
 * space and no other `@`. `null` when the caret is not in one (an address such as `ana@host` is not a mention).
 */
export function mentionAt(text, caret) {
    const before = text.slice(0, Math.max(0, caret));
    const found = new RegExp(`(?:^|\\s)@([^\\s@]{0,${MENTION_QUERY_MAX}})$`, 'u').exec(before);
    if (found === null)
        return null;
    const query = found[1] ?? '';
    return { start: before.length - query.length - 1, query };
}
/** The text and the caret after a mention is chosen: `@query` becomes `insert` and a space. */
export function insertMention(text, caret, token, insert) {
    const next = `${text.slice(0, token.start)}${insert} ${text.slice(caret)}`;
    return { text: next, caret: token.start + insert.length + 1 };
}

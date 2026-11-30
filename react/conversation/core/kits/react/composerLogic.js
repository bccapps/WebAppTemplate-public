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
    const command = parseSlash(line);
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
/** The `lang` key of a core request: BCP 47 with a dash (`en_US` becomes `en-US`). */
export function coreLang(lang) {
    return lang.replace('_', '-');
}
/** Lines past this length are not offered to the recognisers (the core bounds what it reads). */
export const RECOGNISE_MAX = 2000;

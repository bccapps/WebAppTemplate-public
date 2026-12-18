/** One core suggestion as an option of the composer's `@` list: its label is what it inserts. */
export function suggestionOf(suggestion, describe) {
    const detail = describe?.(suggestion);
    return {
        id: `${suggestion.participantId}:${suggestion.insert}`,
        label: suggestion.insert,
        insert: suggestion.insert,
        ...(detail === undefined || detail === '' ? {} : { detail }),
    };
}
/**
 * The composer's `mentions` port from the core's `util suggestMentions` (contract 1.13.0): the core decides which names are
 * offered and in what order (the same names a mention and a vocative read), the kit only draws them. The kit never calls the
 * facade itself: the host passes the call.
 */
export function mentionsPortOf(suggest, options = {}) {
    const toList = (list) => list.map((s) => suggestionOf(s, options.describe));
    return {
        suggest(query, context) {
            const answer = suggest(query, context);
            return answer instanceof Promise ? answer.then(toList) : toList(answer);
        },
        ...(options.inEdit === undefined ? {} : { inEdit: options.inEdit }),
    };
}
function classesOf(span, context, options) {
    const classes = [options.className, context.mine ? options.mineClassName : undefined, span.ambiguous === true ? options.ambiguousClassName : undefined];
    const kept = classes.filter((name) => name !== undefined && name !== '');
    return kept.length === 0 ? undefined : kept.join(' ');
}
function decorationOf(text, span, context, options) {
    const className = classesOf(span, context, options);
    const title = options.title?.(span, context);
    const [only] = span.participantIds;
    const single = span.ambiguous !== true && span.participantIds.length === 1 && only !== undefined;
    return {
        type: 'mark',
        text,
        tone: 'mention',
        ...(className === undefined ? {} : { className }),
        ...(title === undefined ? {} : { title }),
        ...(single ? { ref: only } : {}),
    };
}
/** The run cut at the spans, or `undefined` when a span is out of the run, empty or overlaps another (the run is then drawn plain). */
function cut(run, spans, context, options) {
    const pieces = [];
    let at = 0;
    for (const span of [...spans].sort((a, b) => a.start - b.start)) {
        if (span.start < at || span.end <= span.start || span.end > run.length)
            return undefined;
        if (span.start > at)
            pieces.push(run.slice(at, span.start));
        pieces.push(decorationOf(run.slice(span.start, span.end), span, context, options));
        at = span.end;
    }
    if (at < run.length)
        pieces.push(run.slice(at));
    return pieces;
}
/**
 * The text decorator (`slots.textDecorator`) that marks exactly what the core's `util mentionSpans` says is addressed
 * (contract 1.13.0): `@William Riker` whole, never an `@foo` nobody answers to; tone `mention`, the participant id as `ref` when
 * the mention designates one participant. The spans are UTF-16 offsets, the indexes of the run. Pass `context.author` as the
 * `sender` of the call: a name of the author designates nobody.
 */
export function mentionDecoratorOf(spans, options = {}) {
    return (run, context) => {
        const found = spans(run, context);
        if (found === undefined || found.length === 0)
            return undefined;
        return cut(run, found, context, options);
    };
}

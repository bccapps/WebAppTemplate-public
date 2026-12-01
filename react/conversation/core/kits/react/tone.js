/** The tone of a message from its author, the participants of the conversation and the participant who looks (`selfId`). */
export function toneOf(author, participants, selfId) {
    if (author === selfId)
        return 'mine';
    const kind = participants.find((p) => p.id === author)?.kind;
    if (kind === 'agent' || kind === 'character')
        return 'agent';
    return kind === 'system' ? 'system' : 'theirs';
}

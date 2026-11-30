import { findName } from '../context.js';
import { channelName } from './format.js';
/**
 * The outcome that replaces the actions of a closed ticket (contract §2): « Answered: Approve, by Ana, on Telegram ». The who
 * comes from the host's participants and the channel from the catalogue; the action text is the core's (masked) one.
 */
export function outcomeText(data, participants, t) {
    if (data.closure === 'expired')
        return t('conv.question.expired');
    if (data.closure === 'cancelled')
        return t('conv.question.cancelled');
    const action = data.label ?? data.text ?? data.actionLabel ?? t('conv.question.answeredFree');
    const who = (data.answeredBy === undefined ? undefined : findName(participants, data.answeredBy)) ?? t('conv.question.someone');
    if (data.via === undefined)
        return t('conv.question.answeredNoChannel', { action, who });
    return t('conv.question.answered', { action, who, channel: channelName(t, data.via) });
}

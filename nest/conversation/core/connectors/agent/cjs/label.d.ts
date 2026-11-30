/** The agent's own name made inert: no invisible character, no syntax character, blanks folded, trimmed. */
export declare function cleanAgentName(raw: string): string;
/**
 * `<peer label> / <agent>` within `SENDER_LABEL_MAX` code points, the peer part intact. The agent part is its cleaned label,
 * else its cleaned id, cut to what is left; when nothing is left (or the agent has no readable name) the label is the peer's alone.
 */
export declare function senderLabelOf(peerLabel: string, agentLabel: string | undefined, agentId: string): string;

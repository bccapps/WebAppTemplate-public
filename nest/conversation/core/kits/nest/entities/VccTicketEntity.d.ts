/**
 * The reference ticket line (`TypeOrmTicketStore`). The columns the conditional write reads (`status`, `expires_at`,
 * `claim_*`, `dispatch_*`) are copies of the core's `Ticket`, which `body` holds entire (JSON text); every write sets all of
 * them in ONE `UPDATE … WHERE`. A ticket is scoped by its conversation (one core instance per conversation): the key is
 * `(conversation_id, id)` and `(conversation_id, source, correlation_id)` is unique: the same question asked twice in a
 * conversation is one line.
 *
 * An app with its own ticket tables (vx-public `interaction`) does not use this entity: it implements `TicketStore`.
 */
export declare class VccTicketEntity {
    conversationId: string;
    id: string;
    source: string;
    correlationId: string;
    status: string;
    expiresAt: number;
    claimKind: string | null;
    claimUntil: number | null;
    dispatchState: string;
    dispatchAttempts: number;
    dispatchNextAt: number | null;
    body: string;
}

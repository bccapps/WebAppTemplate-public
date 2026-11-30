"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TypeOrmTicketStore = void 0;
const VccTicketEntity_1 = require("../entities/VccTicketEntity");
const dbErrors_1 = require("../store/dbErrors");
/** The columns an update rewrites (never the identity columns: conversation, id, source, correlation). */
function mutableColumns(ticket) {
    return {
        status: ticket.status,
        expiresAt: ticket.expiresAt,
        claimKind: ticket.claim?.kind ?? null,
        claimUntil: ticket.claim?.until ?? null,
        dispatchState: ticket.dispatch.state,
        dispatchAttempts: ticket.dispatch.attempts,
        dispatchNextAt: ticket.dispatch.nextAt ?? null,
        body: JSON.stringify(ticket),
    };
}
function rowOf(conversationId, ticket) {
    return { conversationId, id: ticket.id, source: ticket.question.source, correlationId: ticket.question.correlationId, ...mutableColumns(ticket) };
}
/** An open line: the claim is the stored one exactly, or there is none (or it lapsed at `at`). */
function openClaimCondition(query, expected) {
    if (expected.claim === undefined) {
        query.andWhere('(claim_kind IS NULL OR claim_until <= :at)', { at: expected.at });
        return;
    }
    query.andWhere('claim_kind = :claimKind AND claim_until = :claimUntil', { claimKind: expected.claim.kind, claimUntil: expected.claim.until });
}
/**
 * The expiry is judged against `expected.at`, never the host clock: `answered` needs `expires_at > at`, `expired` needs
 * `expires_at <= at`, taking a claim on an open line needs `expires_at > at`; a cancel, a revoke, a claim release and every
 * write on a closed line are not judged against it (docs/contract.md §4).
 */
function expiryCondition(query, ticket, expected) {
    const takesClaim = ticket.status === 'open' && ticket.claim !== undefined && expected.claim === undefined;
    if (ticket.status === 'answered' || takesClaim)
        query.andWhere('expires_at > :at', { at: expected.at });
    else if (ticket.status === 'expired')
        query.andWhere('expires_at <= :at', { at: expected.at });
}
/** A closed line (and the closed line a reopening opens): the exact dispatch state the core saw. */
function dispatchCondition(query, expected) {
    const dispatch = expected.dispatch;
    if (dispatch === undefined)
        return;
    query.andWhere('dispatch_state = :dispatchState AND dispatch_attempts = :dispatchAttempts', { dispatchState: dispatch.state, dispatchAttempts: dispatch.attempts });
    if (dispatch.nextAt === undefined)
        query.andWhere('dispatch_next_at IS NULL');
    else
        query.andWhere('dispatch_next_at = :dispatchNextAt', { dispatchNextAt: dispatch.nextAt });
}
/**
 * The reference `TicketStore` (docs/contract.md §4): every write is ONE statement, `UPDATE … WHERE id AND status AND <claim or
 * dispatch condition> AND <expiry condition>`, and `applied` is `affected > 0`. Portable: QueryBuilder only, no Postgres-only
 * SQL, so the statement is the same on SQLite.
 */
class TypeOrmTicketStore {
    #repo;
    constructor(dataSource) {
        this.#repo = dataSource.getRepository(VccTicketEntity_1.VccTicketEntity);
    }
    write(write) {
        return write.expected === undefined ? this.#insert(write) : this.#update(write.conversationId, write.ticket, write.expected);
    }
    async #insert({ conversationId, ticket }) {
        try {
            await this.#repo.insert(rowOf(conversationId, ticket));
            return { stored: ticket, applied: true };
        }
        catch (error) {
            if (!(0, dbErrors_1.isUniqueViolation)(error))
                throw error;
            return { stored: await this.#existing(conversationId, ticket), applied: false };
        }
    }
    async #update(conversationId, ticket, expected) {
        const query = this.#repo
            .createQueryBuilder()
            .update(VccTicketEntity_1.VccTicketEntity)
            .set(mutableColumns(ticket))
            .where('conversation_id = :conversationId AND id = :id', { conversationId, id: ticket.id })
            .andWhere('status = :status', { status: expected.status });
        if (expected.status === 'open')
            openClaimCondition(query, expected);
        else
            dispatchCondition(query, expected);
        expiryCondition(query, ticket, expected);
        const result = await query.execute();
        if ((result.affected ?? 0) > 0)
            return { stored: ticket, applied: true };
        return { stored: await this.#read(conversationId, ticket.id), applied: false };
    }
    read(conversationId, ticketId) {
        return this.#read(conversationId, ticketId);
    }
    async #read(conversationId, id) {
        const row = await this.#repo.findOne({ where: { conversationId, id } });
        return row === null ? null : JSON.parse(row.body);
    }
    /** The line an insertion lost to: the same id, else the same question (`source` + `correlationId`). */
    async #existing(conversationId, ticket) {
        const byId = await this.#read(conversationId, ticket.id);
        if (byId !== null)
            return byId;
        const { source, correlationId } = ticket.question;
        const row = await this.#repo.findOne({ where: { conversationId, source, correlationId } });
        return row === null ? null : JSON.parse(row.body);
    }
}
exports.TypeOrmTicketStore = TypeOrmTicketStore;

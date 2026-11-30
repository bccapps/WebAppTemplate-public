/**
 * One row per conversation (kits/CONTRACT.md §10.4): the core's snapshot and what the kit needs to host it. Portable types
 * only (`varchar`, `text`, `integer`, `bigint`), so the same entity runs on Postgres and SQLite with no adaptation.
 *
 * - `snapshot`: the opaque JSON text of `ConversationCore.snapshot()`;
 * - `last_t`: the greatest `t` the kit ever sent the core (S3: the core's own state is opaque);
 * - `wake_at`: the core's next wake (`StepResult.wakeAt`), null when there is none (S4);
 * - `lease_owner` / `lease_until`: the writer lease (S1) and the scheduler's reservation (S4), one pair of columns;
 * - `revision`: bumped by every save; a save is `UPDATE … WHERE lease_owner = :me AND revision = :rev`.
 *
 * Nothing secret and no raw channel reference is stored besides what the core itself keeps in its snapshot (S8).
 */
export declare class VccConversationSnapshotEntity {
    conversationId: string;
    coreApi: number;
    coreVersion: string;
    snapshot: string;
    lastT: number;
    wakeAt: number | null;
    leaseOwner: string | null;
    leaseUntil: number | null;
    revision: number;
    updatedAt: number;
}

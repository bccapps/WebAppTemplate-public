/** A unique or primary key violation, on Postgres (`23505`) and on SQLite (`SQLITE_CONSTRAINT_PRIMARYKEY` / `_UNIQUE`). */
export declare function isUniqueViolation(error: unknown): boolean;

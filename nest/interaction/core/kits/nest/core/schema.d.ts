/** The `SCHEMA_VERSION` range this kit accepts (kits/CONTRACT.md §1: `>= coreSchemaMin` and the same major). */
export declare const CORE_SCHEMA_RANGE = ">=1.3.0 <2.0.0";
/** Whether `version` is inside `CORE_SCHEMA_RANGE` (a version that does not parse is outside). */
export declare function isSchemaAccepted(version: string): boolean;
/** Throws `SchemaRefusedError` (`conv.kit.schemaRefused`) outside the range; called before any port is used. */
export declare function assertSchemaAccepted(found: string): void;

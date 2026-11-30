/* tslint:disable */
/* eslint-disable */
export function apiVersion(): number;
export function coreVersion(): string;
export function schemaVersion(): string;
/**
 * `UtilRequest` JSON → `UtilResponse` JSON.
 */
export function util(request_json: string): string;
/**
 * One conversation. Constructors throw an `Error` whose `message` is the `CoreError` JSON.
 */
export class ConversationCore {
  free(): void;
  /**
   * Throws (`INVALID_JSON`, `INVALID_REQUEST`) when the configuration is refused.
   */
  constructor(config_json: string);
  /**
   * `StepResult` JSON; never throws for a bad event.
   */
  step(events_json: string): string;
  /**
   * Throws an `Error` whose `message` is the `CoreError` JSON when the state cannot be captured.
   */
  snapshot(): string;
  static restore(snapshot_json: string): ConversationCore;
}

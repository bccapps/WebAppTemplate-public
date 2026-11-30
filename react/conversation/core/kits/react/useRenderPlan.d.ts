import type { ProjectInput, RenderPlan } from '../../facade/esm/index.js';
export type RenderPlanState = {
    status: 'loading';
} | {
    status: 'ready';
    plan: RenderPlan;
}
/** The plan comes from a core outside the accepted schema range (a remote server's version, contract §1). */
 | {
    status: 'refused';
    found: string;
} | {
    status: 'error';
};
/**
 * The plan of a message, a notice, a question or a ticket for this skin's surface: the `project` port is called with the
 * skin's profile (`web` or `quest`), the schema version it returns is checked against the accepted range, and the plan is
 * handed back unchanged (the kit never edits a plan: R2). The `project` port is synchronous or remote, the app's choice.
 */
export declare function useRenderPlan(input: ProjectInput | null): RenderPlanState;

import type { LogSink } from './ports';
export type TraceFields = Record<string, string | number | boolean>;
/** The kit's own traces (`conv.kit.*`), sent to the same sink as the core's relayed records. */
export declare class KitTracer {
    #private;
    private readonly sink;
    constructor(sink: LogSink);
    info(tag: string, conversationId: string, fields?: TraceFields): void;
    warn(tag: string, conversationId: string, fields?: TraceFields): void;
    error(tag: string, conversationId: string, fields?: TraceFields): void;
}

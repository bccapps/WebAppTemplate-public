import type { LogRecord } from '../core/types';
import type { LogSink } from './ports';
/** The default sink: one Nest logger line per record, `tag` then the fields as JSON (ids and numbers only). */
export declare class NestLogSink implements LogSink {
    #private;
    write(record: LogRecord, conversationId: string): void;
}

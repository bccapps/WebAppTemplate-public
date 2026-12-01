import type { ComposerSuggestion } from '../types.js';
import type { ComposerField } from './useComposerField.js';
import type { FileStatusView } from './useFileStatus.js';
import type { ComposerProps } from '../components/Composer.js';
export interface Sender {
    /** The per-file state of the staged files (`files.status`). */
    files: FileStatusView;
    /** Send would go out now: not locked, not past `maxLength`, nothing still uploading, and a text or a ready file to send (an edit needs its text). */
    canSend: boolean;
    pending: number;
    error: string | null;
    setError: (code: string | null) => void;
    /**
     * Sends the field (its ready files with it): a command, a text with its recognised intent, the files with the text as caption, or, in
     * an edit (`props.edit`), `edit { target, text }`.
     */
    submit: () => Promise<void>;
    /** Sends what a suggestion chip says (a line or a command); the field is left alone. */
    offer: (suggestion: ComposerSuggestion) => Promise<void>;
}
/**
 * What sending does. The burst is the core's, so nothing blocks the field between two lines; after a failure the line (and the
 * files not yet sent) come back to the field with the host's code.
 */
export declare function useSend(props: ComposerProps, field: ComposerField, stopTyping: () => void): Sender;

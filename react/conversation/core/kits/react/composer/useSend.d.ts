import type { ComposerSuggestion } from '../types.js';
import type { ComposerField } from './useComposerField.js';
import type { ComposerProps } from '../components/Composer.js';
export interface Sender {
    pending: number;
    error: string | null;
    setError: (code: string | null) => void;
    /** Sends the field (its staged files with it): a command, a text with its recognised intent, or the files with the text as caption. */
    submit: () => Promise<void>;
    /** Sends what a suggestion chip says (a line or a command); the field is left alone. */
    offer: (suggestion: ComposerSuggestion) => Promise<void>;
}
/**
 * What sending does. The burst is the core's, so nothing blocks the field between two lines; after a failure the line (and the
 * files not yet sent) come back to the field with the host's code.
 */
export declare function useSend(props: ComposerProps, field: ComposerField, stopTyping: () => void): Sender;

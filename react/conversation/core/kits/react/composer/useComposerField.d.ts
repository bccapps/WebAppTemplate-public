import type { Dispatch, SetStateAction } from 'react';
import type { PickedAttachment } from '../types.js';
export interface ComposerField {
    text: string;
    files: PickedAttachment[];
    edits: number;
    setText: Dispatch<SetStateAction<string>>;
    setFiles: Dispatch<SetStateAction<PickedAttachment[]>>;
}
/**
 * The text and the staged files of the composer. A `draft` the host gives back (after a failure) replaces the text when it
 * changes. With a `draftKey` (the conversation id by default) the field is saved through the `drafts` port at every change and
 * restored when that key comes back; a person's edit made before the stored draft arrives wins over it.
 */
export declare function useComposerField(host: string | undefined, draftKey: string | undefined): ComposerField;

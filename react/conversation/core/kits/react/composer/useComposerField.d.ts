import type { Dispatch, SetStateAction } from 'react';
import type { PickedAttachment } from '../types.js';
/** The edit the composer shows in its field: the id of the message and its text. The draft is paused meanwhile. */
export interface FieldEdit {
    key: string;
    text: string;
}
export interface ComposerField {
    text: string;
    files: PickedAttachment[];
    edits: number;
    setText: Dispatch<SetStateAction<string>>;
    /** Replaces the text as the app does (a suggestion's action, a handle): not a keystroke, so no `typing` follows. */
    replaceText: (text: string) => void;
    setFiles: Dispatch<SetStateAction<PickedAttachment[]>>;
}
/**
 * The text and the staged files of the composer. A `draft` the host gives back (after a failure) replaces the text when it
 * changes. With a `draftKey` (the conversation id by default) the field is saved through the `drafts` port at every change and
 * restored when that key comes back; a person's edit made before the stored draft arrives wins over it.
 */
export declare function useComposerField(host: string | undefined, draftKey: string | undefined, edit?: FieldEdit): ComposerField;

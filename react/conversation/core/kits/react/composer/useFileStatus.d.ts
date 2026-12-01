import type { FileStatus, PickedAttachment } from '../types.js';
export interface FileStatusView {
    /** What the app says about a staged file (`ready` when it says nothing, or when its port fails). */
    statusOf(file: PickedAttachment): FileStatus;
    /** The staged files that can leave now, in order. */
    ready: PickedAttachment[];
    /** At least one staged file is still being uploaded: Send waits. */
    uploading: boolean;
}
/**
 * The per-file state the app reports through `files.status` / `files.subscribe` for the staged files. Without them every file is
 * ready, which is the behaviour of an app that uploads before `pick` returns.
 */
export declare function useFileStatus(files: PickedAttachment[]): FileStatusView;

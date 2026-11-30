import type { Redactor } from '../../core/cjs/index.js';
import type { MultipartBody } from './botApi.js';
/** Bot API: `sendDocument`, `sendVoice` and `sendAudio` take a file of 50 MB at most (checked 2026-11-30, core.telegram.org/bots/api#sending-files). */
export declare const MAX_UPLOAD_BYTES = 50000000;
/** Bot API: a photo upload is 10 MB at most (and width + height <= 10000, ratio <= 20: Telegram answers `BAD_FILE`, sent as a document instead). */
export declare const MAX_PHOTO_BYTES = 10000000;
/** Bot API: a caption is 0-1024 characters. */
export declare const MAX_CAPTION_CHARS = 1024;
/** Files one plan may carry out through the port (the plan's own limits are the core's; this is a belt). */
export declare const MAX_ATTACHMENTS = 10;
export type FileKind = 'photo' | 'document' | 'voice';
export type UploadMethod = 'sendPhoto' | 'sendDocument' | 'sendVoice';
/** A file to send: its bytes (held by the host, handed over for the call), a name and a media type. */
export interface UploadFile {
    readonly bytes: Uint8Array;
    readonly name: string;
    readonly mime: string;
}
export interface UploadOptions {
    /** How it goes: `auto` (default) = a photo when it is a PNG / JPEG of 10 MB at most, else a document; `voice` only for OGG / MP3 / M4A. */
    readonly as?: 'auto' | FileKind;
    /** A plain-text caption (no `parse_mode`), masked, cut to 1024 characters. */
    readonly caption?: string;
    /** The `message_id` (as `sent` returned it) the file answers. */
    readonly replyTo?: string;
    /** Length of a voice note, seconds. */
    readonly durationSec?: number;
}
export interface UploadLimits {
    /** Largest file accepted, bytes (default and ceiling `MAX_UPLOAD_BYTES`). */
    readonly maxBytes: number;
    readonly redact: Redactor;
}
export interface PreparedUpload {
    readonly method: UploadMethod;
    readonly body: MultipartBody;
}
/** A media type of the right shape (lower case), else `application/octet-stream`. */
export declare function mimeOf(raw: unknown): string;
/**
 * A file name that cannot break a header or a path: masked of secrets, reduced to its last path segment, anything but
 * `[A-Za-z0-9._ -]` replaced by `_`, no leading dot, 100 characters at most; `file` when nothing is left.
 */
export declare function fileNameOf(raw: unknown, redact: Redactor): string;
/**
 * One upload ready to send, or the code of the first thing wrong with it: no bytes (`BAD_FILE`), empty (`FILE_EMPTY`), larger than
 * `limits.maxBytes` (`FILE_TOO_LARGE`, judged BEFORE anything is built), a photo or voice note of the wrong type or size.
 */
export declare function prepareUpload(chatId: number, file: UploadFile, options: UploadOptions, limits: UploadLimits): PreparedUpload | string;

/** The Telegram-supported subset of `html`, tags balanced. Text nodes pass as they are (the core escaped them); the core's own html passes UNCHANGED. */
export declare function sanitizeTelegramHtml(html: string): string;

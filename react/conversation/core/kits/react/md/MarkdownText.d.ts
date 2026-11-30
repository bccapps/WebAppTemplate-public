import type { ReactElement } from 'react';
/**
 * The core's `md` markup drawn as React elements from an allow-list (paragraph, strong, emphasis, strikethrough, code, code
 * block, http / https / mailto link, list, quote, table, heading, separator): there is no HTML parser and no
 * `dangerouslySetInnerHTML`, so external text can never become an element (R1).
 */
export declare function MarkdownText({ source }: {
    source: string;
}): ReactElement;

import type { Inline } from './inline.js';
/** The block nodes the kit draws (contract §8 allow-list, plus the separator rule the core's `md` markup keeps as `---`). */
export type Block = {
    t: 'p';
    c: Inline[];
} | {
    t: 'h';
    level: number;
    c: Inline[];
} | {
    t: 'code';
    v: string;
} | {
    t: 'quote';
    c: Block[];
} | {
    t: 'list';
    ordered: boolean;
    start: number;
    items: Inline[][];
} | {
    t: 'table';
    head: Inline[][];
    rows: Inline[][][];
} | {
    t: 'hr';
};
/** Parses the block markdown of the core's `md` markup into the allow-listed nodes (no HTML, no setext, no nesting of lists). */
export declare function parseBlocks(source: string): Block[];

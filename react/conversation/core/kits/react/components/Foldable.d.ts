import type { ReactElement, ReactNode } from 'react';
export interface FoldableProps {
    /** Start folded (default true). */
    folded?: boolean;
    children: ReactNode;
}
/**
 * A block of content that can be folded to a bounded height (`--vcc-fold-max-height`) with a « Show more » / « Show less »
 * button that carries `aria-expanded`. Folded content stays in the page (a screen reader still reads it; nothing is cut
 * from the text): only its height is bounded. The bubble uses it for a long message; an app may fold its own card bodies with it.
 */
export declare function Foldable({ folded: initial, children }: FoldableProps): ReactElement;

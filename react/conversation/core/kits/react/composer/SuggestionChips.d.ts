import type { ReactElement } from 'react';
import type { ComposerSuggestion, SuggestionsContext } from '../types.js';
/**
 * The app's current offers: asked at mount and whenever the port says they changed; a failing port shows none. A port with `byText`
 * is also asked as the person types, with the text of the field in `context.text`, once typing paused (host clock).
 */
export declare function useSuggestions(base: SuggestionsContext, text?: string): ComposerSuggestion[];
export interface SuggestionChipsProps {
    suggestions: ComposerSuggestion[];
    disabled: boolean;
    onPick: (suggestion: ComposerSuggestion) => void;
}
/** Chips above the field (the app's offers): a press sends the chip's line, fills the field, or invokes its command. */
export declare function SuggestionChips({ suggestions, disabled, onPick }: SuggestionChipsProps): ReactElement | null;

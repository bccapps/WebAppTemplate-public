import type { ReactElement } from 'react';
import type { FrameProps } from '../types.js';
/**
 * The kit's own modal frame, used when the app gives no `frame` port (MUI `Dialog`, `PixelDialog`…): a labelled
 * `aria-modal` dialog, focus on the dialog itself (never on an action: R5), Tab trapped, focus returned to the trigger,
 * and while `busy` the cross, Escape and the backdrop do nothing (R4).
 */
export declare function DefaultFrame({ title, busy, onClose, children }: FrameProps): ReactElement;

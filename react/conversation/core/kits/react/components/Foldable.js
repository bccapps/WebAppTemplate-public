import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useId, useState } from 'react';
import { useKit } from '../context.js';
/**
 * A block of content that can be folded to a bounded height (`--vcc-fold-max-height`) with a « Show more » / « Show less »
 * button that carries `aria-expanded`. Folded content stays in the page (a screen reader still reads it; nothing is cut
 * from the text): only its height is bounded. The bubble uses it for a long message; an app may fold its own card bodies with it.
 */
export function Foldable({ folded: initial = true, children }) {
    const { skin, t } = useKit();
    const { Button } = skin.primitives;
    const [folded, setFolded] = useState(initial);
    const id = useId();
    return (_jsxs(_Fragment, { children: [_jsx("div", { id: id, className: "vcc-fold", "data-vcc-folded": folded ? 'true' : 'false', children: children }), _jsx(Button, { kind: "plain", "aria-expanded": !folded, "aria-controls": id, onClick: () => setFolded(!folded), children: t(folded ? 'conv.fold.more' : 'conv.fold.less') })] }));
}

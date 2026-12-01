import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { Fragment, useMemo } from 'react';
import { useDecorate } from '../decorate.js';
import { useOpenLink } from '../hooks.js';
import { parseBlocks } from './blocks.js';
function InlineView({ node, open }) {
    const decorate = useDecorate();
    switch (node.t) {
        case 'text':
            return _jsx(_Fragment, { children: decorate ? decorate(node.v) : node.v });
        case 'code':
            return _jsx("code", { children: node.v });
        case 'strong':
            return _jsx("strong", { children: _jsx(Inlines, { nodes: node.c, open: open }) });
        case 'em':
            return _jsx("em", { children: _jsx(Inlines, { nodes: node.c, open: open }) });
        case 'del':
            return _jsx("del", { children: _jsx(Inlines, { nodes: node.c, open: open }) });
        case 'link':
            return _jsx(LinkView, { href: node.href, open: open, nodes: node.c });
    }
}
function Inlines({ nodes, open }) {
    return (_jsx(_Fragment, { children: nodes.map((node, index) => (_jsx(InlineView, { node: node, open: open }, index))) }));
}
/** A link the plan wrote (http, https, mailto): opened by the app's `openLink` on a gesture; without that port, the address is shown as text. */
function LinkView({ href, open, nodes }) {
    if (!open) {
        return (_jsxs(_Fragment, { children: [_jsx(Inlines, { nodes: nodes, open: open }), " (", href, ")"] }));
    }
    return (_jsx("a", { href: href, rel: "noopener noreferrer nofollow", onClick: (event) => {
            event.preventDefault();
            open(href);
        }, children: _jsx(Inlines, { nodes: nodes, open: open }) }));
}
function Cells({ cells, open, cell }) {
    const Tag = cell;
    return (_jsx("tr", { children: cells.map((nodes, index) => (_jsx(Tag, { children: _jsx(Inlines, { nodes: nodes, open: open }) }, index))) }));
}
function BlockView({ block, open }) {
    switch (block.t) {
        case 'p':
            return (_jsx("p", { children: _jsx(Inlines, { nodes: block.c, open: open }) }));
        case 'h': {
            const Tag = `h${Math.min(block.level + 2, 6)}`;
            return (_jsx(Tag, { children: _jsx(Inlines, { nodes: block.c, open: open }) }));
        }
        case 'code':
            return (_jsx("pre", { children: _jsx("code", { children: block.v }) }));
        case 'quote':
            return _jsx("blockquote", { children: _jsx(Blocks, { blocks: block.c, open: open }) });
        case 'hr':
            return _jsx("hr", {});
        case 'list':
            return _jsx(ListView, { block: block, open: open });
        case 'table':
            return _jsx(TableView, { block: block, open: open });
    }
}
function TableView({ block, open }) {
    return (_jsxs("table", { children: [_jsx("thead", { children: _jsx(Cells, { cells: block.head, open: open, cell: "th" }) }), _jsx("tbody", { children: block.rows.map((row, index) => (_jsx(Cells, { cells: row, open: open, cell: "td" }, index))) })] }));
}
function ListView({ block, open }) {
    const Tag = block.ordered ? 'ol' : 'ul';
    return (_jsx(Tag, { ...(block.ordered && block.start !== 1 ? { start: block.start } : {}), children: block.items.map((nodes, index) => (_jsx("li", { children: _jsx(Inlines, { nodes: nodes, open: open }) }, index))) }));
}
function Blocks({ blocks, open }) {
    return (_jsx(_Fragment, { children: blocks.map((block, index) => (_jsx(Fragment, { children: _jsx(BlockView, { block: block, open: open }) }, index))) }));
}
/**
 * The core's `md` markup drawn as React elements from an allow-list (paragraph, strong, emphasis, strikethrough, code, code
 * block, http / https / mailto link, list, quote, table, heading, separator): there is no HTML parser and no
 * `dangerouslySetInnerHTML`, so external text can never become an element (R1).
 */
export function MarkdownText({ source }) {
    const open = useOpenLink();
    const blocks = useMemo(() => parseBlocks(source), [source]);
    return (_jsx("div", { className: "vcc-md", "data-vcc-markup": "md", children: _jsx(Blocks, { blocks: blocks, open: open }) }));
}

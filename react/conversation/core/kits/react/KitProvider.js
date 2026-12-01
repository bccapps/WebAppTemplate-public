import { jsx as _jsx } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useEffect, useMemo } from 'react';
import { CORE_SCHEMA_RANGE, KitSchemaRefused, schemaAccepted } from './contractMeta.js';
import { KitContext } from './context.js';
import { createMemoryDrafts } from './drafts.js';
import { createTranslate } from './i18n.js';
import { resolveSkin } from './skins.js';
import { themeStyle } from './theme.js';
/**
 * Starts the kit (contract §1): reads the schema version before anything else and, outside the accepted range, renders
 * nothing but the refusal: no child, no port call. Inside it, provides the ports, the skin and the catalogue.
 */
export function KitProvider({ ports, skin, schemaVersion, slots, onRefused, children }) {
    const t = useMemo(() => createTranslate(ports.i18n), [ports.i18n]);
    const accepted = schemaAccepted(schemaVersion);
    useEffect(() => {
        if (!accepted)
            onRefused?.(new KitSchemaRefused(schemaVersion));
    }, [accepted, schemaVersion, onRefused]);
    const resolved = useMemo(() => resolveSkin(skin), [skin]);
    const memoryDrafts = useMemo(createMemoryDrafts, []);
    const drafts = ports.drafts ?? memoryDrafts;
    const value = useMemo(() => ({ ports, skin: resolved, t, slots: slots ?? {}, drafts }), [ports, resolved, t, slots, drafts]);
    if (!accepted) {
        return (_jsx("div", { role: "alert", className: "vcc vcc-refused", children: t('conv.kit.schemaRefused', { range: CORE_SCHEMA_RANGE, found: schemaVersion }) }));
    }
    return (_jsx(KitContext.Provider, { value: value, children: _jsx("div", { className: "vcc", "data-skin": resolved.id, style: themeStyle(ports), children: children }) }));
}

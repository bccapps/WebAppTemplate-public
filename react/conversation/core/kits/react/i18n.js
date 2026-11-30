/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import en from '../messages/conversation.en.json' with { type: 'json' };
import fr from '../messages/conversation.fr.json' with { type: 'json' };
const CATALOGUES = { en, fr };
/** Fills `{name}` markers; a marker without a value stays as written (contract §5). */
export function fill(template, params) {
    if (!params)
        return template;
    return template.replace(/\{(\w+)\}/g, (marker, name) => {
        const value = params[name];
        return value === undefined ? marker : String(value);
    });
}
function baseLang(lang) {
    return lang.toLowerCase().split(/[-_]/)[0] ?? 'en';
}
function appText(i18n, id, params) {
    try {
        const value = i18n.t?.(id, params);
        return value === undefined || value === '' || value === id ? undefined : value;
    }
    catch {
        return undefined;
    }
}
/**
 * Resolution of contract §5: (1) the app's `i18n.t`, (2) the kit catalogue in `lang`, (3) the `en` catalogue, (4) the id
 * itself. Never empty, never throws.
 */
export function createTranslate(i18n) {
    const lang = baseLang(i18n.lang);
    return (id, params) => {
        const app = appText(i18n, id, params);
        if (app !== undefined)
            return app;
        const template = CATALOGUES[lang]?.[id] ?? CATALOGUES.en?.[id];
        return template === undefined ? id : fill(template, params);
    };
}
/** The ids of the kit catalogue in a language (for the tests of contract §5). */
export function catalogueIds(lang) {
    return Object.keys(CATALOGUES[lang] ?? {});
}

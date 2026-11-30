/** Only `--vcc-*` custom properties from the app's `theme` port reach a kit root (a theme never sets anything else). */
export function themeStyle(ports) {
    const tokens = ports.theme?.tokens;
    if (!tokens)
        return undefined;
    const entries = Object.entries(tokens).filter(([name]) => name.startsWith('--vcc-'));
    return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

/** An in-memory `DraftsPort`: what the provider uses when the app gives none, and a model for an app's own storage. */
export function createMemoryDrafts() {
    const store = new Map();
    return {
        load: (key) => store.get(key),
        save: (key, draft) => {
            if (draft === null)
                store.delete(key);
            else
                store.set(key, draft);
        },
    };
}

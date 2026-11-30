"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.portFailed = portFailed;
exports.runDeliver = runDeliver;
exports.runRender = runRender;
exports.runEmbed = runEmbed;
exports.runStore = runStore;
/** A port that fails answers `portFailed` (kits/CONTRACT.md S5), never an exception. */
function portFailed(t, requestId, port, code) {
    return { type: 'portFailed', t, failure: { requestId, port, code } };
}
/** `deliver`: the connector of the request's channel; unknown channel = `unavailable`; a throwing connector = `failed`. */
async function runDeliver(action, ports, t) {
    const { request } = action;
    const connector = ports.connectors?.connectorFor(request.channel);
    if (connector === undefined)
        return [portFailed(t(), request.requestId, 'deliver', 'unavailable')];
    try {
        const result = await connector.deliver(request);
        return [{ type: 'delivered', t: t(), response: { requestId: request.requestId, result } }];
    }
    catch {
        return [portFailed(t(), request.requestId, 'deliver', 'failed')];
    }
}
async function runRender(action, ports, t) {
    const { request } = action;
    if (ports.render === undefined)
        return [portFailed(t(), request.requestId, 'render', 'unavailable')];
    try {
        const text = await ports.render.render(request);
        return [{ type: 'rendered', t: t(), response: { requestId: request.requestId, text } }];
    }
    catch {
        return [portFailed(t(), request.requestId, 'render', 'failed')];
    }
}
async function runEmbed(action, ports, t) {
    const { request } = action;
    if (ports.embed === undefined)
        return [portFailed(t(), request.requestId, 'embed', 'unavailable')];
    try {
        const { model, vector } = await ports.embed.embed(request);
        return [{ type: 'embedded', t: t(), response: { requestId: request.requestId, model, vector } }];
    }
    catch {
        return [portFailed(t(), request.requestId, 'embed', 'failed')];
    }
}
/** `storeSave` / `storeLoad`: only with an app `StorePort`; the kit saves its own snapshots after every cycle. */
async function runStore(action, ports, t) {
    const { request } = action;
    if (ports.store === undefined)
        return [portFailed(t(), request.requestId, 'store', 'unavailable')];
    try {
        if (action.type === 'storeSave') {
            await ports.store.save(action.request);
            return [{ type: 'stored', t: t(), response: { requestId: request.requestId, conversationId: request.conversationId } }];
        }
        const snapshot = await ports.store.load(action.request);
        const response = { requestId: request.requestId, conversationId: request.conversationId, ...(snapshot === undefined ? {} : { snapshot }) };
        return [{ type: 'loaded', t: t(), response }];
    }
    catch {
        return [portFailed(t(), request.requestId, 'store', 'failed')];
    }
}

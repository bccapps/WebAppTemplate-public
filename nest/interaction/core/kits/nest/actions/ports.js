"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InMemoryConnectorRegistry = void 0;
/** A plain registry (a `Map` of kind to connector). */
class InMemoryConnectorRegistry {
    #connectors = new Map();
    register(channel, connector) {
        this.#connectors.set(channel, connector);
        return this;
    }
    connectorFor(channel) {
        return this.#connectors.get(channel);
    }
}
exports.InMemoryConnectorRegistry = InMemoryConnectorRegistry;

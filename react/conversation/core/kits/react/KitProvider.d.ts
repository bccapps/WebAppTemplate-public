import type { ReactElement, ReactNode } from 'react';
import { KitSchemaRefused } from './contractMeta.js';
import type { KitSlots } from './context.js';
import type { SkinSpec } from './skinTypes.js';
import type { KitPorts, SkinId } from './types.js';
export interface KitProviderProps {
    ports: KitPorts;
    skin: SkinId | SkinSpec;
    /** The core schema version the plans come from (`coreVersions().schema`, or the one a remote server returns). */
    schemaVersion: string;
    slots?: KitSlots;
    /** Called once when the kit refuses to start (version outside the accepted range). */
    onRefused?: (error: KitSchemaRefused) => void;
    children: ReactNode;
}
/**
 * Starts the kit (contract §1): reads the schema version before anything else and, outside the accepted range, renders
 * nothing but the refusal: no child, no port call. Inside it, provides the ports, the skin and the catalogue.
 */
export declare function KitProvider({ ports, skin, schemaVersion, slots, onRefused, children }: KitProviderProps): ReactElement;

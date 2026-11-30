/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { IntentScope } from "./IntentScope";
/**
 * A centroid of the host: the normalised mean of an intent's exemplar vectors, made by ITS model.
 */
export type IntentCentroid = {
    id: string;
    /**
     * The embedding model that made `vector` (a code of the host, at most 128 bytes): `classifyIntent` refuses a
     * centroid whose model is not the request's `model` (the thresholds in use are that model's), A3.
     */
    model: string;
    scope: IntentScope;
    /**
     * Finite floats, the dimension of the line's vector.
     */
    vector: Array<number>;
    /**
     * How many exemplars it was made from.
     */
    exemplars: number;
};

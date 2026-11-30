"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationKitLifecycle = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const ConversationHost_1 = require("../host/ConversationHost");
const TickScheduler_1 = require("../scheduler/TickScheduler");
const tokens_1 = require("./tokens");
const INTERVAL_NAME = 'vcc-tick-poller';
/**
 * Starts the tick poller once the app is up and frees the instances at shutdown. The poller is an interval registered in the
 * app's `@nestjs/schedule` `SchedulerRegistry` (the app imports `ScheduleModule.forRoot()`, as AgentHub does); without it the
 * kit runs its own timer. Polls never overlap.
 */
let ConversationKitLifecycle = class ConversationKitLifecycle {
    host;
    scheduler;
    options;
    registry;
    #timer;
    #polling = false;
    constructor(host, scheduler, options, registry) {
        this.host = host;
        this.scheduler = scheduler;
        this.options = options;
        this.registry = registry;
    }
    onApplicationBootstrap() {
        const poller = this.options.poller ?? {};
        if (poller.enabled === false)
            return;
        this.#timer = setInterval(() => void this.#poll(), poller.intervalMs ?? 1_000);
        this.#timer.unref();
        this.registry?.addInterval(INTERVAL_NAME, this.#timer);
    }
    onApplicationShutdown() {
        if (this.#timer !== undefined) {
            clearInterval(this.#timer);
            if (this.registry?.doesExist('interval', INTERVAL_NAME))
                this.registry.deleteInterval(INTERVAL_NAME);
        }
        this.host.close();
    }
    async #poll() {
        if (this.#polling)
            return;
        this.#polling = true;
        try {
            await this.scheduler.pollOnce();
        }
        catch {
            // A failed poll (database down) is retried at the next interval.
        }
        finally {
            this.#polling = false;
        }
    }
};
exports.ConversationKitLifecycle = ConversationKitLifecycle;
exports.ConversationKitLifecycle = ConversationKitLifecycle = __decorate([
    (0, common_1.Injectable)(),
    __param(2, (0, common_1.Inject)(tokens_1.CONVERSATION_KIT_OPTIONS)),
    __param(3, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [ConversationHost_1.ConversationHost,
        TickScheduler_1.TickScheduler, Object, schedule_1.SchedulerRegistry])
], ConversationKitLifecycle);

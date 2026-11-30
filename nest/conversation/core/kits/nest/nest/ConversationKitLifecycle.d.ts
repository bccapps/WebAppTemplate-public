import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { ConversationHost } from '../host/ConversationHost';
import { TickScheduler } from '../scheduler/TickScheduler';
import type { ConversationKitOptions } from './options';
/**
 * Starts the tick poller once the app is up and frees the instances at shutdown. The poller is an interval registered in the
 * app's `@nestjs/schedule` `SchedulerRegistry` (the app imports `ScheduleModule.forRoot()`, as AgentHub does); without it the
 * kit runs its own timer. Polls never overlap.
 */
export declare class ConversationKitLifecycle implements OnApplicationBootstrap, OnApplicationShutdown {
    #private;
    private readonly host;
    private readonly scheduler;
    private readonly options;
    private readonly registry?;
    constructor(host: ConversationHost, scheduler: TickScheduler, options: ConversationKitOptions, registry?: SchedulerRegistry | undefined);
    onApplicationBootstrap(): void;
    onApplicationShutdown(): void;
}

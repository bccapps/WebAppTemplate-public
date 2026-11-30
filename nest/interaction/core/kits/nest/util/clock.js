"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.realSleep = exports.systemClock = void 0;
exports.systemClock = { now: () => Date.now() };
const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
exports.realSleep = realSleep;

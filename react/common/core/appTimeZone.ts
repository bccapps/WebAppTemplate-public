/**
 * VX Framework — Proprietary Software
 *
 * Copyright © 2025–2026 Stéphane VAXELAIRE.
 * All rights reserved.
 *
 * This source file is part of VX Framework and is protected by
 * French Intellectual Property Law (Code de la propriété intellectuelle,
 * Articles L.111-1 et seq.) and applicable international treaties.
 *
 * Use, reproduction, modification, distribution, sublicensing or disclosure
 * of this file is permitted only under the terms of a valid VX Framework
 * License Agreement executed with the copyright holder.
 *
 * Unauthorized use or distribution is prohibited.
 *
 * @author     Stéphane VAXELAIRE
 * @license    Proprietary — See LICENSE.md
 * @version    1.0.0
 */

// The time zone an app shows and reads its hours in, when the person chose another one than their device's. `installAppTimeZone()` (once, before the
// first render) makes it the default zone of the platform's own formatters (`toLocaleString` and its two sisters, `Intl.DateTimeFormat`): every date
// shown by the app and by the shared modules follows, a zone given by the caller still wins. What is NOT covered is the device's local fields
// (`getHours`, `new Date(y, m, d)`): use `zonedParts` / `zonedDate` for a day, an hour of the day or a typed date. Without a chosen zone, or without
// the install, everything is the device's, as before.

const NativeFormat = Intl.DateTimeFormat;
const native = { toLocaleString: Date.prototype.toLocaleString, toLocaleDateString: Date.prototype.toLocaleDateString, toLocaleTimeString: Date.prototype.toLocaleTimeString };

let zone: string | null = null;
let installed = false;
let partsFormat: Intl.DateTimeFormat | null = null;
const listeners = new Set<() => void>();

export interface ZonedParts {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** 0 = Sunday. */
  weekday: number;
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false;
  try {
    return Boolean(new NativeFormat('en-US', { timeZone: value }));
  } catch {
    return false;
  }
}

/** The zone of the device, whatever the person chose. */
export function deviceTimeZone(): string {
  return new NativeFormat().resolvedOptions().timeZone || 'UTC';
}

/** The zone in force: the chosen one, else the device's. */
export const appTimeZone = (): string => zone ?? deviceTimeZone();

/** `null` (or a zone this browser does not know) = the device's. */
export function setAppTimeZone(value: string | null): void {
  const next = isTimeZone(value) ? value : null;
  if (next === zone) return;
  zone = next;
  partsFormat = null;
  for (const listener of listeners) listener();
}

export function onAppTimeZone(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const withZone = (options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions | undefined => (zone && !options?.timeZone ? { ...options, timeZone: zone } : options);

export function installAppTimeZone(): void {
  if (installed) return;
  installed = true;
  for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const) {
    Object.defineProperty(Date.prototype, name, {
      configurable: true,
      writable: true,
      value(this: Date, locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions): string {
        return native[name].call(this, locales as string, withZone(options));
      },
    });
  }
  Intl.DateTimeFormat = new Proxy(NativeFormat, {
    apply: (target, _self, [locales, options]) => target(locales, withZone(options)),
    construct: (target, [locales, options], newTarget) => Reflect.construct(target, [locales, withZone(options)], newTarget) as Intl.DateTimeFormat,
  });
}

export function zonedParts(date: Date): ZonedParts {
  if (!zone || Number.isNaN(date.getTime())) {
    return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hours: date.getHours(), minutes: date.getMinutes(), seconds: date.getSeconds(), weekday: date.getDay() };
  }
  partsFormat ??= new NativeFormat('en-US', { timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const values = Object.fromEntries(partsFormat.formatToParts(date).map(({ type, value }) => [type, Number(value)]));
  const { year, month, day, hour: hours, minute: minutes, second: seconds } = values;
  return { year, month, day, hours, minutes, seconds, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}

/** Minutes east of UTC at `date`. */
export function zoneOffsetMinutes(date: Date): number {
  if (!zone) return -date.getTimezoneOffset();
  const { year, month, day, hours, minutes, seconds } = zonedParts(date);
  return Math.round((Date.UTC(year, month - 1, day, hours, minutes, seconds) - date.getTime()) / 60_000);
}

/** The instant it is that date and hour in the zone in force; a day or a month out of range rolls over, like `new Date(y, m, d)`. `month` is 1 to 12. */
export function zonedDate(year: number, month: number, day: number, hours = 0, minutes = 0): Date {
  if (!zone) return new Date(year, month - 1, day, hours, minutes);
  const wall = Date.UTC(year, month - 1, day, hours, minutes);
  if (Number.isNaN(wall)) return new Date(NaN);
  // The offsets of the day before and of the day after differ around a clock change only. An hour that exists twice is the first one; an hour that does
  // not exist moves forward, as the platform does (a day whose midnight is skipped must not become the day before).
  const [before, after] = [-1, 1].map((side) => new Date(wall - zoneOffsetMinutes(new Date(wall + side * 86_400_000)) * 60_000));
  const isTyped = (date: Date): boolean => date.getTime() + zoneOffsetMinutes(date) * 60_000 === wall;
  return !isTyped(before) && isTyped(after) ? after : before;
}

const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

/** `YYYY-MM-DD`, the day it is at `date` in the zone in force. */
export function dayKeyOf(date: Date): string {
  const { year, month, day } = zonedParts(date);
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export const sameZonedDay = (a: Date, b: Date): boolean => dayKeyOf(a) === dayKeyOf(b);

/** The value of an `<input type="datetime-local">` for an instant; `''` when it is not one. */
export function toDateTimeInput(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  const { hours, minutes } = zonedParts(date);
  return `${dayKeyOf(date)}T${pad(hours)}:${pad(minutes)}`;
}

/** The instant typed in an `<input type="datetime-local">` (or `date`: midnight); an invalid date when it cannot be read. */
export function fromDateTimeInput(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?$/.exec(value.trim());
  if (!match) return new Date(NaN);
  const [year, month, day, hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
  return new Date(zonedDate(year, month, day, hours, minutes).getTime() + seconds * 1000);
}

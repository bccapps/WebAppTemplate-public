/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The three notification panels as static markup: preferences (loading, error, fields, required mark, channel rows, administrator's switch-off, blocked while saving, Quest), Web Push
// (every state), the in-app box (empty, kinds, unread, links only for paths of the app, escaping).
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ConversationNoticeDto, ConversationNotifyPrefsDto } from '../types/notifyTypes';
import type { ConversationNoticesViewProps } from './ConversationNoticesView';
import type { ConversationNotifyPrefsViewProps } from './ConversationNotifyPrefsView';
import type { ConversationWebPushViewProps } from './ConversationWebPushView';

vi.mock('../../../common/core/i18n/I18n', () => ({ i18n: { getLang: () => 'en', get: (key: string) => `[${key}]` } }));
vi.mock('../../../common/hooks/useI18nVersion', () => ({ useI18nVersion: () => 0 }));
const { ConversationNotifyPrefsView } = await import('./ConversationNotifyPrefsView');
const { ConversationWebPushView } = await import('./ConversationWebPushView');
const { ConversationNoticesView } = await import('./ConversationNoticesView');

const prefs = (extra: Partial<ConversationNotifyPrefsDto> = {}): ConversationNotifyPrefsDto => ({
  quietHours: { start: '22:00', end: '07:00' },
  timezone: 'Europe/Paris',
  criticalBypass: true,
  routing: null,
  inappDisplay: 'browser',
  channels: [
    { channel: 'webpush', enabled: true, adminDisabled: false, ready: true, notReadyCode: null },
    { channel: 'email', enabled: false, adminDisabled: false, ready: false, notReadyCode: 'NOT_LINKED' },
    { channel: 'webhook', enabled: true, adminDisabled: true, ready: true, notReadyCode: null },
  ],
  ...extra,
});
const renderPrefs = (props: Partial<ConversationNotifyPrefsViewProps> = {}) =>
  renderToStaticMarkup(<ConversationNotifyPrefsView prefs={prefs()} loading={false} busy={false} error={null} onSave={() => undefined} onToggleChannel={() => undefined} {...props} />);

describe('ConversationNotifyPrefsView', () => {
  it('loading, then the error when the preferences could not be read', () => {
    expect(renderPrefs({ prefs: null, loading: true })).toContain('[conversation.notify.prefs.loading]');
    const failed = renderPrefs({ prefs: null, error: 'INTERNAL' });
    expect(failed).toContain('[conversation.notify.error.INTERNAL]');
    expect(failed).toContain('role="alert"');
  });

  it('shows the saved values, the never-muted promise, the required zone, the channels with their state', () => {
    const html = renderPrefs();
    expect(html).toContain('value="22:00"');
    expect(html).toContain('value="07:00"');
    expect(html).toContain('value="Europe/Paris"');
    expect(html).toContain('[conversation.notify.prefs.neverMuted]');
    const tag = (name: string) => html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))?.[0] ?? '';
    expect(tag('timezone')).toContain('required');
    expect(html).toContain('cq-notify-required');
    expect(tag('criticalBypass')).toContain('checked');
    // CX0: the in-app display only when the app offers it (it mounts the host), with the person's choice selected
    expect(html).not.toContain('name="inappDisplay"');
    const withChoice = renderPrefs({ displayChoice: true });
    expect(withChoice).toMatch(/<select[^>]*name="inappDisplay"/);
    expect(withChoice).toMatch(/<option value="browser" selected="">/);
    expect(html).toContain('[conversation.notify.channel.email]');
    expect(html).toContain('[conversation.notify.channel.notReady.NOT_LINKED]');
    expect(html).toContain('[conversation.notify.channel.adminDisabled]');
    expect(html).toContain('cq-notify--web');
  });

  it('an unready or administrator-disabled channel cannot be switched on; a ready one can; while saving everything is blocked and busy', () => {
    const rows = renderPrefs().split('<li');
    const email = rows.find((row) => row.includes('channel.email]')) as string;
    const webpush = rows.find((row) => row.includes('channel.webpush]')) as string;
    const webhook = rows.find((row) => row.includes('channel.webhook]')) as string;
    expect(email).toMatch(/role="switch"[^>]*disabled/);
    expect(webhook).toMatch(/role="switch"[^>]*disabled/);
    expect(webpush).not.toMatch(/role="switch"[^>]*disabled/);
    const busy = renderPrefs({ busy: true });
    expect(busy).toContain('aria-busy="true"');
    expect(busy).toContain('<fieldset class="cq-notify-fields" disabled=""');
    expect(busy).toContain('[conversation.notify.prefs.saving]');
    expect(busy.split('role="switch"').slice(1).every((part) => /^[^>]*disabled/.test(part))).toBe(true);
  });

  it('a save error is shown with its label; Quest only changes the frame; a time zone list is offered when given', () => {
    expect(renderPrefs({ error: 'ADMIN_DISABLED' })).toContain('[conversation.notify.error.ADMIN_DISABLED]');
    expect(renderPrefs({ surface: 'quest' })).toContain('cq-notify--quest');
    expect(renderPrefs()).not.toContain('<select class="cq-notify-input" name="timezone"');
    expect(renderPrefs()).not.toContain('<datalist');
  });

  it('the time zone is a full list (a select, not a filtered hint) with the person\'s zone selected and added when the browser\'s list lacks it, next to the quiet hours', () => {
    const html = renderPrefs({ timeZones: ['Europe/Paris', 'Asia/Tokyo'], prefs: prefs({ timezone: 'Mars/Olympus' }) });
    const select = html.match(/<select[^>]*name="timezone"[\s\S]*?<\/select>/)?.[0] ?? '';
    expect(select).toContain('required');
    expect(select).toContain('<option value="Europe/Paris">');
    expect(select).toContain('<option value="Asia/Tokyo">');
    expect(select).toContain('<option value="UTC">');
    expect(select).toContain('<option value="Mars/Olympus" selected="">');
    expect(html).not.toContain('<datalist');
    // The same row as the quiet hours: start, end, zone, before the help text.
    const row = html.slice(html.indexOf('name="start"'), html.indexOf('[conversation.notify.prefs.quiet.help]'));
    expect(row).toContain('name="end"');
    expect(row).toContain('name="timezone"');
  });

  it('an app that shows its own channels leaves out the list of switches', () => {
    expect(renderPrefs({ hideChannels: true })).not.toContain('[conversation.notify.prefs.channels]');
    expect(renderPrefs({ hideChannels: true })).not.toContain('role="switch"');
    expect(renderPrefs()).toContain('[conversation.notify.prefs.channels]');
  });

  it('an app that has its own time zone setting leaves the zone out, nothing else', () => {
    const html = renderPrefs({ hideTimeZone: true });
    expect(html).not.toContain('name="timezone"');
    expect(html).not.toContain('[conversation.notify.prefs.timezone]');
    expect(html).toContain('[conversation.notify.prefs.channels]');
    expect(renderPrefs()).toContain('name="timezone"');
  });
});

const renderPush = (props: Partial<ConversationWebPushViewProps> = {}) =>
  renderToStaticMarkup(<ConversationWebPushView state={{ kind: 'off' }} busy={false} error={null} onEnable={() => undefined} onDisable={() => undefined} {...props} />);

describe('ConversationWebPushView', () => {
  it('says why push cannot be used (loading, not available, unsupported, blocked) and offers no button then', () => {
    for (const kind of ['loading', 'unavailable', 'unsupported', 'denied'] as const) {
      const html = renderPush({ state: { kind } });
      expect(html).toContain(`[conversation.notify.webpush.${kind}]`);
      expect(html).not.toContain('<button');
    }
    expect(renderPush({ state: { kind: 'loading' } })).toContain('aria-busy="true"');
  });

  it('offers to turn it on, or off when this browser is subscribed; the button is disabled while a call is in flight', () => {
    expect(renderPush()).toContain('[conversation.notify.webpush.enable]');
    expect(renderPush({ state: { kind: 'on' } })).toContain('[conversation.notify.webpush.disable]');
    expect(renderPush({ state: { kind: 'on' } })).toContain('[conversation.notify.webpush.enabled]');
    expect(renderPush({ busy: true })).toMatch(/<button[^>]*disabled/);
    expect(renderPush({ error: 'PERMISSION_DENIED' })).toContain('[conversation.notify.error.PERMISSION_DENIED]');
    expect(renderPush({ surface: 'quest' })).toContain('cq-notify--quest');
  });
});

const notice = (extra: Partial<ConversationNoticeDto> = {}): ConversationNoticeDto => ({ id: 'n1', noticeType: 'a.b', source: 'test', category: 'info', priority: 'normal', title: { raw: 'Deployed' }, body: null, url: null, data: null, createdAt: Date.UTC(2026, 10, 30, 12, 0), read: false, ...extra });
const renderNotices = (props: Partial<ConversationNoticesViewProps> = {}) =>
  renderToStaticMarkup(<ConversationNoticesView notices={[notice()]} unread={1} loading={false} error={null} lang="en" onRead={() => undefined} {...props} />);

describe('ConversationNoticesView', () => {
  it('empty box, and loading without the empty message', () => {
    expect(renderNotices({ notices: [], unread: 0 })).toContain('[conversation.notify.notices.empty]');
    expect(renderNotices({ notices: [], unread: 0, loading: true })).not.toContain('[conversation.notify.notices.empty]');
  });

  it('each notice: its words (a key, or the raw text), its kind, an unread mark and the button to read it; a read one has neither mark nor button', () => {
    const html = renderNotices({ notices: [notice({ title: { key: 'a.b', params: { n: 1 } }, body: { raw: 'The body' }, category: 'security' }), notice({ id: 'n2', read: true, category: 'approval', priority: 'critical' })], unread: 1 });
    expect(html).toContain('[a.b]');
    expect(html).toContain('The body');
    expect(html).toContain('cq-notice--security');
    expect(html).toContain('cq-notice--critical');
    expect(html).toContain('[conversation.notify.notices.category.security]');
    expect((html.match(/cq-notice--unread/g) ?? []).length).toBe(1);
    expect((html.match(/conversation\.notify\.notices\.markRead/g) ?? []).length).toBe(1);
    expect(html).toContain('[conversation.notify.notices.unread]');
  });

  it('a link is an anchor only for a path of the app; the words are escaped (never HTML)', () => {
    const html = renderNotices({ notices: [notice({ url: '/p/1', title: { raw: '<img src=x onerror=alert(1)>' } }), notice({ id: 'n2', url: 'https://evil.example.org/x' }), notice({ id: 'n3', url: 'javascript:alert(1)' })] });
    expect(html).toContain('href="/p/1"');
    expect(html).not.toContain('evil.example.org');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('shows the error with its label and Quest\'s frame', () => {
    expect(renderNotices({ error: 'NOT_FOUND' })).toContain('[conversation.notify.error.NOT_FOUND]');
    expect(renderNotices({ surface: 'quest' })).toContain('cq-notify--quest');
  });
});

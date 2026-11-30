/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The question view (what the modal renders), as static markup: the same states as `InteractionQuestionModal`, with no DOM.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ConversationTicketDto } from '../types/conversationTypes';

vi.mock('../../common/core/i18n/I18n', () => ({ i18n: { getLang: () => 'en', get: (key: string) => `[${key}]` } }));
vi.mock('../../common/hooks/useI18nVersion', () => ({ useI18nVersion: () => 0 }));
const { ConversationQuestionView } = await import('./ConversationQuestionView');
const { ConversationQuestionListView } = await import('./ConversationQuestionList');

const EXPIRES = 10_000_000;
/** The handles of two questions (`q:1`/`t1`, `q:2`/`t1`: the same ticket id in two conversations). */
const HANDLE_ONE = 'cTox.dDE';
const HANDLE_TWO = 'cToy.dDE';
const ticket = (extra: Partial<ConversationTicketDto> = {}): ConversationTicketDto => ({
  id: HANDLE_ONE,
  kind: 'k',
  source: 's',
  category: 'approval',
  summary: { title: { key: 'deploy.title', params: { n: 1 } }, body: { raw: 'Deploy build 42?' }, fields: [{ label: { raw: 'Target' }, value: 'production' }], url: null },
  actions: [
    { id: 'approve', label: { raw: 'Approve' }, style: 'primary', allowedHere: true },
    { id: 'deny', label: { raw: 'Deny' }, style: 'danger', allowedHere: true },
  ],
  answerableFrom: ['inapp'],
  freshProofRequired: false,
  stepUpPurpose: null,
  status: 'open',
  expiresAt: new Date(EXPIRES).toISOString(),
  answeredVia: null,
  answeredAt: null,
  answeredByMe: false,
  ...extra,
});
const render = (t: ConversationTicketDto, props: { now?: number; hasStepUp?: boolean; answering?: boolean; error?: string | null } = {}) =>
  renderToStaticMarkup(<ConversationQuestionView ticket={t} now={props.now ?? EXPIRES - 125_000} hasStepUp={props.hasStepUp ?? true} answering={props.answering ?? false} error={props.error ?? null} onAnswer={() => undefined} onClose={() => undefined} />);

describe('ConversationQuestionView', () => {
  it('shows the title, the body, the fields, every action enabled and the countdown of an open question', () => {
    const html = render(ticket());
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain('[deploy.title]');
    expect(html).toContain('Deploy build 42?');
    expect(html).toContain('Target');
    expect(html).toContain('production');
    expect(html).toContain('cq-action--primary');
    expect(html).toContain('cq-action--danger');
    expect(html.match(/<button[^>]*cq-action[^>]*disabled/g)).toBeNull();
    expect(html).toContain('[conversation.ticket.modal.expiresIn]');
    expect(html).toContain('cq-countdown"');
    expect(html).not.toContain('cq-countdown--urgent');
  });

  it('turns the countdown urgent under a minute', () => {
    expect(render(ticket(), { now: EXPIRES - 30_000 })).toContain('cq-countdown cq-countdown--urgent');
  });

  it('while an answer is sent: busy, every action and the close button disabled, a status shown', () => {
    const html = render(ticket(), { answering: true });
    expect(html).toContain('aria-busy="true"');
    expect(html.match(/<button[^>]*cq-action[^>]*disabled=""/g)).toHaveLength(2);
    expect(html).toMatch(/<button[^>]*cq-modal-close[^>]*disabled=""/);
    expect(html).toContain('role="status"');
    expect(html).toContain('[conversation.ticket.modal.sending]');
  });

  it('explains a question that needs a proof, and disables every action when the app registered no step-up UI', () => {
    const fresh = ticket({ freshProofRequired: true, stepUpPurpose: 'conversation.ticket:t1' });
    expect(render(fresh)).toContain('[conversation.ticket.modal.freshProof]');
    expect(render(fresh)).not.toContain('stepUpUnavailable');
    const missing = render(fresh, { hasStepUp: false });
    expect(missing).toContain('[conversation.ticket.modal.stepUpUnavailable]');
    expect(missing.match(/<button[^>]*cq-action[^>]*disabled=""/g)).toHaveLength(2);
  });

  it('shows an action the in-app channel may not answer disabled, with the channels that can', () => {
    const html = render(ticket({ answerableFrom: ['telegram'], actions: [{ id: 'approve', label: { raw: 'Approve' }, style: 'primary', allowedHere: false }, { id: 'deny', label: { raw: 'Deny' }, style: 'danger', allowedHere: true }] }));
    expect(html.match(/<button[^>]*cq-action[^>]*disabled=""/g)).toHaveLength(1);
    expect(html).toContain('[conversation.ticket.modal.answerElsewhere]');
  });

  it('once closed (answered elsewhere, cancelled, expired) shows the outcome and no action', () => {
    for (const [status, key] of [['answered', 'answered'], ['cancelled', 'cancelled'], ['expired', 'expired']] as const) {
      const html = render(ticket({ status, answeredVia: 'telegram' }));
      expect(html).toContain(`[conversation.ticket.outcome.${key}]`);
      expect(html).not.toContain('cq-action');
    }
    expect(render(ticket(), { now: EXPIRES + 1000 })).toContain('[conversation.ticket.outcome.expired]');
  });

  it('shows the label of the last failure, nothing without one', () => {
    expect(render(ticket(), { error: 'ALREADY_ANSWERED' })).toContain('[conversation.ticket.error.ALREADY_ANSWERED]');
    expect(render(ticket(), { error: 'SURPRISE' })).toContain('[conversation.ticket.error.UNKNOWN]');
    expect(render(ticket())).not.toContain('conversation.ticket.error');
  });

  it('renders text as text: a title with markup is escaped, never HTML', () => {
    const html = render(ticket({ summary: { title: { raw: '<img src=x onerror=alert(1)>' }, body: null, fields: [], url: null } }));
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('ConversationQuestionListView', () => {
  it('says there is nothing when nothing is open, else one line per question with its countdown and an open button', () => {
    expect(renderToStaticMarkup(<ConversationQuestionListView tickets={[]} now={0} onOpen={() => undefined} />)).toContain('[conversation.ticket.list.empty]');
    const html = renderToStaticMarkup(<ConversationQuestionListView tickets={[ticket(), ticket({ id: HANDLE_TWO, category: 'security' })]} now={EXPIRES - 61_000} onOpen={() => undefined} />);
    expect(html.match(/cq-list-item/g)).toHaveLength(2);
    expect(html).toContain('data-category="security"');
    expect(html).toContain('01:01');
    expect(html.match(/\[conversation\.ticket\.list\.open\]/g)).toHaveLength(2);
  });

  it('opens a question by its HANDLE (the DTO id), so two questions that share a ticket id open their own modal', () => {
    const onOpen = vi.fn();
    const buttons: Array<{ onClick: () => void }> = [];
    const collect = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(collect);
      if (typeof node !== 'object' || node === null) return;
      const element = node as { type?: unknown; props?: { onClick?: () => void; children?: unknown } };
      if (element.type === 'button' && element.props?.onClick) buttons.push({ onClick: element.props.onClick });
      collect(element.props?.children);
    };
    collect(ConversationQuestionListView({ tickets: [ticket(), ticket({ id: HANDLE_TWO })], now: 0, onOpen }));
    buttons.forEach((button) => button.onClick());
    expect(onOpen.mock.calls).toEqual([[HANDLE_ONE], [HANDLE_TWO]]);
  });
});

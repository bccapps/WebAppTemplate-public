/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The channel routes over a real HTTP socket (private socket, no port) on a real SQLite database: who may call them, what each answers, and that no
// user reaches another's link. The principal is injected by a test middleware as `req.user` (the global auth interceptor of an app does that for real).
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppException } from '../../common/exceptions/AppException';
import { loopbackRequest as request } from '../../common/testing/privateSocketRequest';
import { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConvLinkCodeEntity } from '../entities/ConvLinkCodeEntity';
import { ConversationLinkService } from '../links/ConversationLinkService';
import { buildTelegramRig, openTelegramDatabase, seedBot, type TelegramRig } from '../testing/telegramRig.testkit';
import type { OpenDatabase } from '../testing/conversationHarness';
import { hasSqliteDriver } from '../testing/sqliteDriver';
import { ChannelProviders } from './ChannelProviders';
import { ConversationChannelErrorInterceptor } from './channelErrors';
import { ConversationChannelsController } from './ConversationChannelsController';
import { TelegramChannelProvider } from './TelegramChannelProvider';
import { SlackChannelProvider } from '../inbound/InboundChannelProviders';
import type { InboundInstances } from '../inbound/InboundInstances';
import { ConversationHumanSessionInterceptor } from '../tickets/humanSession';
import { CONVERSATION_HUMAN_SESSION, StandardHumanSession } from '../tickets/ticketPorts';

const OP = '424242';
const P7 = '515151';
const P8 = '616161';
const ME = { user: { id: 7, admin: false, kind: 'user', isHumanSession: true } };
const OTHER = { user: { id: 8, admin: false, kind: 'user', isHumanSession: true } };

/** The common filter's contract (`{ code, message, statusCode, details? }`), without its dependencies. */
@Catch()
class TestFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{ status(code: number): { json(body: unknown): void } }>();
    if (exception instanceof AppException) {
      const body = exception.getResponse();
      const { message: _message, ...details } = typeof body === 'object' ? (body as Record<string, unknown>) : {};
      response.status(exception.getStatus()).json({ code: exception.code, message: exception.message, statusCode: exception.getStatus(), ...(Object.keys(details).length > 0 ? { details } : {}) });
      return;
    }
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    response.status(status).json({ statusCode: status });
  }
}

(hasSqliteDriver ? describe : describe.skip)('channel routes over HTTP', () => {
  let db: OpenDatabase;
  let rig: TelegramRig;
  let app: INestApplication;
  let channels: ChannelProviders;
  let links: ConversationLinkService;

  async function boot(overrides: Partial<{ links: ConversationLinkService }> = {}): Promise<void> {
    channels = new ChannelProviders();
    const telegram = new TelegramChannelProvider(rig.fleet, rig.links);
    channels.register(telegram);
    // Lot C9.2: a webhook channel linked by code (one running workspace of the operator's).
    const workspaces = { list: (channel: string) => (channel === 'slack' ? [{ channel: 'slack', instance: 'T0WORK', connector: {}, label: 'Work', address: null }] : []) } as unknown as InboundInstances;
    channels.register(new SlackChannelProvider(workspaces, overrides.links ?? rig.links));
    links = overrides.links ?? rig.links;
    const module = await Test.createTestingModule({
      controllers: [ConversationChannelsController],
      providers: [{ provide: ChannelProviders, useValue: channels }, { provide: TelegramChannelProvider, useValue: telegram }, { provide: ConversationLinkService, useValue: links }, { provide: CONVERSATION_HUMAN_SESSION, useClass: StandardHumanSession }, ConversationHumanSessionInterceptor, ConversationChannelErrorInterceptor],
    }).compile();
    app = module.createNestApplication();
    app.use((req: { headers: Record<string, string | undefined> }, _res: unknown, next: () => void) => {
      const raw = req.headers['x-test-principal'];
      if (typeof raw === 'string') Object.assign(req, JSON.parse(raw));
      next();
    });
    app.useGlobalFilters(new TestFilter());
    await app.init();
  }

  beforeEach(async () => {
    db = await openTelegramDatabase({ type: 'sqlite' });
    rig = await buildTelegramRig(db);
    await rig.fleet.add({ ...seedBot(rig, OP, null), username: 'operator_bot' });
    await rig.fleet.add(seedBot(rig, P7, 7));
    await rig.fleet.add(seedBot(rig, P8, 8));
  });
  afterEach(async () => {
    await app?.close();
    await rig.fleet.stop();
    await db.close();
  });

  const as = (principal: object | undefined, method: 'get' | 'post' | 'delete', path: string) => {
    const call = request(app.getHttpServer())[method](path);
    return principal === undefined ? call : call.set('x-test-principal', JSON.stringify(principal));
  };
  const link = async (userId: number, instance: string, person: number) => {
    const { code } = await rig.links.issueCode(userId, 'telegram', instance, rig.clock.now);
    await rig.links.redeem({ channel: 'telegram', instance, code, senderRef: rig.keys.refHasher().ref('telegram', String(person)), address: String(person), label: '@alice' }, rig.clock.now);
    return (await db.dataSource.getRepository(ConvChannelLinkEntity).findOneOrFail({ where: { userId, instance } })).id;
  };
  const BASE = '/api/v1/conversation/me/channels';

  it.each([
    ['no session', undefined],
    ['the admin key', { user: { id: 0, admin: true, kind: 'admin-token' } }],
    ['local trust alone', { user: { id: 1, admin: true, kind: 'local-trust' } }],
    ['a user that is not a human session', { user: { id: 7, admin: false, kind: 'user' } }],
    ['an API token', { user: { id: 7, admin: false, kind: 'user', isHumanSession: true, isApiToken: true } }],
    ['a user session that also carries a service key', { ...ME, servicePrincipal: { name: 'svc' } }],
    ['a user session that also carries an MCP credential', { ...ME, mcpCredential: { id: 'c' } }],
    ['a session of user 0', { user: { id: 0, admin: false, kind: 'user', isHumanSession: true } }],
  ])('refuses %s on every route with the same 401', async (_name, principal) => {
    await boot();
    const id = await link(7, OP, 1001);
    const answers = await Promise.all([as(principal, 'get', BASE), as(principal, 'post', `${BASE}/telegram/link-code`), as(principal, 'delete', `${BASE}/telegram/links/${id}`)]);
    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401]);
    expect((await rig.links.linksOf(7, 'telegram')).map((row) => row.id)).toEqual([id]);
    expect(await db.dataSource.getRepository(ConvLinkCodeEntity).count()).toBe(1);
  });

  it('lists MY channels: the bots I may use (never another user\'s), my links only, no reference and no chat id', async () => {
    await boot();
    await link(7, OP, 1001);
    await link(8, P8, 2002);
    const mine = await as(ME, 'get', BASE);
    expect(mine.status).toBe(200);
    expect(mine.body).toEqual([
      { channel: 'telegram', available: true, bots: [{ instance: OP, scope: 'operator', username: 'operator_bot' }, { instance: P7, scope: 'personal', username: `bot_${P7}` }], links: [expect.objectContaining({ instance: OP, label: '@alice' })] },
      { channel: 'slack', available: true, bots: [{ instance: 'T0WORK', scope: 'operator', username: 'Work' }], links: [] },
    ]);
    const text = JSON.stringify(mine.body);
    for (const leak of ['1001', '2002', 'r1:', P8, 'userId', 'address', 'senderRef']) expect(text).not.toContain(leak);
    expect(((await as(OTHER, 'get', BASE)).body as Array<{ bots: Array<{ instance: string }> }>)[0].bots.map((bot) => bot.instance)).toEqual([OP, P8]);
  });

  it('issues a link code for the operator bot by default, shown once, redeemable on that bot only', async () => {
    await boot();
    const answer = await as(ME, 'post', `${BASE}/telegram/link-code`);
    expect(answer.status).toBe(201);
    expect(answer.body).toMatchObject({ instance: OP, username: 'operator_bot' });
    const { code, expiresAt } = answer.body as { code: string; expiresAt: number };
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresAt).toBeGreaterThan(Date.now());
    const sender = rig.keys.refHasher().ref('telegram', '1001');
    expect(await rig.links.redeem({ channel: 'telegram', instance: P7, code, senderRef: sender, address: '1001' })).toBe('unknown');
    expect(await rig.links.redeem({ channel: 'telegram', instance: OP, code, senderRef: sender, address: '1001' })).toBe('linked');
  });

  it('a link code for MY bot, never for another user\'s or an unknown one (the same 404), and a malformed instance is a 400', async () => {
    await boot();
    expect(((await as(ME, 'post', `${BASE}/telegram/link-code`).send({ instance: P7 })).body as { instance: string }).instance).toBe(P7);
    const foreign = await as(ME, 'post', `${BASE}/telegram/link-code`).send({ instance: P8 });
    const unknown = await as(ME, 'post', `${BASE}/telegram/link-code`).send({ instance: '99999' });
    expect([foreign.status, unknown.status]).toEqual([404, 404]);
    expect(foreign.body).toEqual(unknown.body);
    expect(foreign.body).toMatchObject({ code: 'NOT_FOUND' });
    const bad = await as(ME, 'post', `${BASE}/telegram/link-code`).send({ instance: 'x; DROP TABLE' });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ code: 'INVALID_INPUT', details: { field: 'instance' } });
    expect(JSON.stringify(bad.body)).not.toContain('DROP');
  });

  it('says the channel is unavailable (409) when no bot runs for the user', async () => {
    await rig.fleet.remove(OP);
    await rig.fleet.remove(P7);
    await boot();
    const answer = await as(ME, 'post', `${BASE}/telegram/link-code`);
    expect(answer.status).toBe(409);
    expect(answer.body).toMatchObject({ code: 'CHANNEL_UNAVAILABLE' });
    expect(((await as(ME, 'get', BASE)).body as Array<{ available: boolean }>)[0].available).toBe(false);
  });

  it('unlinks MY link and answers the channel; another user\'s link, an unknown id and a malformed one are the same 404 and nothing is removed', async () => {
    await boot();
    const mine = await link(7, OP, 1001);
    const theirs = await link(8, P8, 2002);
    const refused = await as(ME, 'delete', `${BASE}/telegram/links/${theirs}`);
    const unknown = await as(ME, 'delete', `${BASE}/telegram/links/00000000-0000-4000-8000-000000000000`);
    const malformed = await as(ME, 'delete', `${BASE}/telegram/links/not-a-uuid`);
    expect([refused.status, unknown.status, malformed.status]).toEqual([404, 404, 404]);
    expect(refused.body).toEqual(unknown.body);
    expect(unknown.body).toEqual(malformed.body);
    expect((await rig.links.linksOf(8, 'telegram')).map((row) => row.id)).toEqual([theirs]);
    const done = await as(ME, 'delete', `${BASE}/telegram/links/${mine}`);
    expect(done.status).toBe(200);
    expect((done.body as { links: unknown[] }).links).toEqual([]);
    expect(await rig.links.linksOf(7, 'telegram')).toHaveLength(0);
  });

  it('lots C9.1, C9.2: a code for a channel linked by code, by name; an unknown channel, a channel without codes, another workspace are the same 404', async () => {
    await boot();
    const listed = (await as(ME, 'get', BASE)).body as Array<{ channel: string; bots: unknown[] }>;
    expect(listed.map((entry) => entry.channel)).toEqual(['telegram', 'slack']);
    expect(listed[1].bots).toEqual([{ instance: 'T0WORK', scope: 'operator', username: 'Work' }]);
    const issued = await as(ME, 'post', `${BASE}/slack/link-code`).send({});
    expect(issued.status).toBe(201);
    expect(issued.body).toMatchObject({ instance: 'T0WORK', username: 'Work' });
    const unknownChannel = await as(ME, 'post', `${BASE}/discord/link-code`).send({});
    const otherWorkspace = await as(ME, 'post', `${BASE}/slack/link-code`).send({ instance: 'T0OTHER' });
    const malformedChannel = await as(ME, 'post', `${BASE}/SLACK!/link-code`).send({});
    expect([unknownChannel.status, otherWorkspace.status, malformedChannel.status]).toEqual([404, 404, 404]);
    expect(unknownChannel.body).toEqual(otherWorkspace.body);
    const bad = await as(ME, 'post', `${BASE}/slack/link-code`).send({ instance: 'x; DROP' });
    expect(bad.status).toBe(400);
  });

  it('lots C9.1, C9.2: unlinks MY link of that channel only; a link of another channel named under this one is the same 404', async () => {
    await boot();
    const telegramLink = await link(7, OP, 1001);
    const { code } = await rig.links.issueCode(7, 'slack', 'T0WORK', rig.clock.now);
    await rig.links.redeem({ channel: 'slack', instance: 'T0WORK', code, senderRef: rig.keys.refHasher().ref('slack', 'usr:T0WORK:U1'), address: 'D1' }, rig.clock.now);
    const [slackLink] = await rig.links.linksOf(7, 'slack');
    const crossed = await as(ME, 'delete', `${BASE}/slack/links/${telegramLink}`);
    const theirs = await as(OTHER, 'delete', `${BASE}/slack/links/${slackLink.id}`);
    expect([crossed.status, theirs.status]).toEqual([404, 404]);
    expect(await rig.links.linksOf(7)).toHaveLength(2);
    const done = await as(ME, 'delete', `${BASE}/slack/links/${slackLink.id}`);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ channel: 'slack', links: [] });
    expect((await rig.links.linksOf(7)).map((row) => row.channel)).toEqual(['telegram']);
  });

  it('turns an unexpected failure into a bare 500 INTERNAL: no SQL, no parameter, no chat id reaches the client', async () => {
    const broken = Object.create(rig.links) as ConversationLinkService;
    broken.unlink = async () => {
      throw Object.assign(new Error('insert into conv_channel_link values (1001, "r1:secret")'), { name: 'QueryFailedError' });
    };
    await boot({ links: broken });
    const answer = await as(ME, 'delete', `${BASE}/telegram/links/00000000-0000-4000-8000-000000000000`);
    expect(answer.status).toBe(500);
    expect(answer.body).toMatchObject({ code: 'INTERNAL', message: 'Internal error' });
    expect(JSON.stringify(answer.body)).not.toMatch(/conv_channel_link|1001|r1:/);
  });
});

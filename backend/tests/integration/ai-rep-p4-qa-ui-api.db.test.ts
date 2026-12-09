/* eslint-disable no-control-regex */
/**
 * QA Phase 4 Part A5: the signed-in booking routes (/ai-rep/booking/*) and the public booking routes the screens call,
 * over real HTTP with a real database. Roles are played through a mocked employee loader; Twilio, Meta and the AI calling
 * platform are never contacted (the confirmation hooks are replaced with spies).
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database, all migrations applied).
 */
import express from 'express';
import type { AddressInfo } from 'net';
import { randomBytes, randomUUID } from 'crypto';

const actors = new Map<string, { employee: any; permissions: string[] }>();

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn() }));
jest.mock('../../src/common/middleware/auth.middleware', () => {
  const actual = jest.requireActual('../../src/common/middleware/auth.middleware');
  return {
    ...actual,
    loadEmployee: (req: any, _res: any, next: any) => {
      const a = actors.get(req.user?.employeeId);
      if (!a) return next(Object.assign(new Error('Employee not found'), { statusCode: 401 }));
      req.employee = a.employee;
      req.permissions = a.permissions;
      next();
    },
  };
});

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url && process.env.DATABASE_URL === url ? describe : describe.skip;
const DAY = 86_400_000;

describeDb('Meeting booking: signed-in routes and public page over HTTP (P4 A5 QA)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  let prisma: any;
  let server: any;
  let base = '';
  const run = randomUUID().slice(0, 6);
  const tenants: string[] = [];
  const userIds: string[] = [];
  const emp: Record<string, { id: string; userId: string; tenantId: string }> = {};
  const T: Record<string, string> = {};
  const cancelled = jest.fn();
  const moved = jest.fn();
  const booked = jest.fn();
  const token = () => randomBytes(24).toString('base64url');

  async function api(actor: string | null, method: string, path: string, body?: unknown, prefix = '/api/v1/ai-rep/booking') {
    const res = await fetch(`${base}${prefix}${path}`, { method, headers: { 'content-type': 'application/json', ...(actor ? { 'x-qa-actor': actor } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* text */ }
    return { status: res.status, body: json, text, headers: res.headers };
  }
  const pub = (method: string, path: string, body?: unknown) => api(null, method, path, body, '/api/v1/public/booking');
  const data = (r: { body: any }) => r.body?.data ?? r.body;

  async function makeEmployee(key: string, tenantId: string, roleName: string, isSystemRole: boolean) {
    let role = await prisma.role.findFirst({ where: { tenantId, name: roleName } });
    if (!role) role = await prisma.role.create({ data: { tenantId, name: roleName, isSystemRole } });
    const user = await prisma.user.create({ data: { email: `${key}-${run}@p4ui-qa.invalid`, passwordHash: 'x', firstName: key, lastName: 'QA' } as any });
    userIds.push(user.id);
    const e = await prisma.employee.create({ data: { tenantId, userId: user.id, roleId: role.id } });
    emp[key] = { id: e.id, userId: user.id, tenantId };
    actors.set(e.id, { employee: { id: e.id, tenantId, userId: user.id, isActive: true, role: { id: role.id, name: roleName, isSystemRole } }, permissions: ['sales_assistant.view', 'leads.view'] });
  }
  async function makeTenant(key: string) {
    const id = `qa-p4ui-${key}-${run}`;
    tenants.push(id);
    await prisma.tenant.create({ data: { id, name: `Acme ${key} Ltd`, slug: id } as any });
    await prisma.aiRepSettings.create({ data: { tenantId: id, enabled: true } as any });
    return id;
  }
  const mk = (tenantId: string, ownerUserId: string, startsAt: Date, over: Record<string, unknown> = {}) =>
    prisma.aiRepMeeting.create({ data: { tenantId, ownerUserId, startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60_000), status: 'BOOKED', source: 'LINK', guestName: 'Guest', guestEmail: 'g@x-qa.invalid', manageToken: token(), ...over } });
  const lead = (tenantId: string, first: string, assignedToId?: string) => prisma.lead.create({ data: { tenantId, firstName: first, lastName: 'Lead', ...(assignedToId ? { assignedToId } : {}) } });

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    const A = await makeTenant('a');
    const B = await makeTenant('b');
    T.A = A;
    T.B = B;
    await makeEmployee('ownerA', A, 'Owner', true);
    await makeEmployee('adminA', A, 'Admin', true);
    await makeEmployee('repA1', A, 'Sales', false);
    await makeEmployee('repA2', A, 'Sales', false);
    await makeEmployee('ownerB', B, 'Owner', true);
    const { moduleGuard } = require('../../src/common/middleware/module.middleware');
    const router = require('../../src/modules/ai-rep/ai-rep.routes').default;
    const { createBookingPublicRouter } = require('../../src/modules/ai-rep/booking/booking.public');
    const { setMeetingHooks } = require('../../src/modules/ai-rep/booking/booking.hooks');
    setMeetingHooks({ booked, moved, cancelled });
    const app = express();
    app.use(express.json());
    app.use('/api/v1/public/booking', createBookingPublicRouter({ read: 100_000, write: 100_000, miss: 100_000 }));
    app.use((req: any, _res, next) => {
      const e = emp[String(req.headers['x-qa-actor'] || '')];
      if (e) {
        req.user = { userId: e.userId, employeeId: e.id, tenantId: e.tenantId };
        req.context = { tenantId: e.tenantId };
        req.tenant = { id: e.tenantId, settings: { enabledModules: ['ai-assistant', 'leads'] } };
      }
      next();
    });
    app.use('/api/v1', (req: any, res: any, next: any) => moduleGuard(req, res, next));
    app.use('/api/v1/ai-rep', router);
    app.use((err: any, _req: any, res: any, _n: any) => res.status(err.statusCode || 500).json({ success: false, message: err.message, code: err.code }));
    await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (!prisma) return;
    for (const t of tenants) {
      await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepMessage.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.aiRepMeeting.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepAvailability.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEvent.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.calendarEvent.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.leadActivity.deleteMany({ where: { lead: { tenantId: t } } }).catch(() => undefined);
      await prisma.lead.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepSettings.deleteMany({ where: { tenantId: t } });
      await prisma.auditLog.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.employee.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.role.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.tenant.deleteMany({ where: { id: t } }).catch(() => undefined);
    }
    await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined);
    await prisma.$disconnect();
  }, 60_000);

  const ON = { enabled: true, timezone: 'America/Toronto', workingDays: [0, 1, 2, 3, 4, 5, 6], startTime: '08:00', endTime: '20:00', meetingMinutes: 30, bufferMinutes: 0, minNoticeHours: 0, maxDaysAhead: 30 };
  const slotsFor = async (actor: string, meetingId: string) => data(await api(actor, 'GET', `/meetings/${meetingId}/slots`)).slots as Array<{ startsAt: string }>;

  // ───────────────────────────────────────────────────────── availability
  describe('availability', () => {
    it('is created off with a private link, for each person separately', async () => {
      const r = await api('ownerA', 'GET', '/availability');
      expect(r.status).toBe(200);
      expect(data(r)).toMatchObject({ own: true, canManageTeam: true, bookingEnabled: false, availability: { enabled: false } });
      expect(data(r).availability.link).toMatch(/\/book\/[A-Za-z0-9_-]{32}$/);
      const rep = data(await api('repA1', 'GET', '/availability'));
      expect(rep.canManageTeam).toBe(false);
      expect(rep.availability.link).not.toBe(data(r).availability.link);
      expect(Object.keys(data(r).availability).sort()).toEqual(['bufferMinutes', 'enabled', 'endTime', 'link', 'maxDaysAhead', 'meetingMinutes', 'meetingTitle', 'minNoticeHours', 'startTime', 'timezone', 'workingDays']);
    });

    it('needs a signed-in person with the AI Sales Rep permission', async () => {
      for (const [m, p] of [['GET', '/availability'], ['PUT', '/availability'], ['POST', '/availability/regenerate-link'], ['GET', '/meetings']] as const) {
        expect([401, 403]).toContain((await api(null, m, p, m === 'PUT' ? {} : undefined)).status);
      }
      const nobody = 'nopermission';
      emp[nobody] = { ...emp.repA1, id: 'no-perm-emp' };
      actors.set('no-perm-emp', { employee: actors.get(emp.repA1.id)!.employee, permissions: [] });
      emp[nobody].id = 'no-perm-emp';
      const r = await api(nobody, 'GET', '/availability');
      expect([401, 403]).toContain(r.status);
      delete emp[nobody];
    });

    it('saves the given fields only and returns the stored values (partial update)', async () => {
      const r = await api('repA2', 'PUT', '/availability', { meetingMinutes: 45, meetingTitle: '  Intro   call ' });
      expect(r.status).toBe(200);
      expect(data(r).availability).toMatchObject({ meetingMinutes: 45, meetingTitle: 'Intro call', enabled: false, startTime: '09:00' });
      expect(data(await api('repA2', 'GET', '/availability')).availability.meetingMinutes).toBe(45);
    });

    const bad: Array<[string, Record<string, unknown>]> = [
      ['start 9:00 (not HH:MM)', { startTime: '9:00' }],
      ['start 24:00', { startTime: '24:00' }],
      ['end 12:60', { endTime: '12:60' }],
      ['start not before end', { startTime: '17:00', endTime: '09:00' }],
      ['start equal end', { startTime: '10:00', endTime: '10:00' }],
      ['end earlier than the stored start (09:00)', { endTime: '08:30' }],
      ['length 9', { meetingMinutes: 9 }],
      ['length 181', { meetingMinutes: 181 }],
      ['length 30.5', { meetingMinutes: 30.5 }],
      ['length as text', { meetingMinutes: '30' }],
      ['buffer -1', { bufferMinutes: -1 }],
      ['buffer 121', { bufferMinutes: 121 }],
      ['notice -1', { minNoticeHours: -1 }],
      ['notice 337', { minNoticeHours: 337 }],
      ['horizon 0', { maxDaysAhead: 0 }],
      ['horizon 61', { maxDaysAhead: 61 }],
      ['unknown time zone', { timezone: 'Mars/Olympus_Mons' }],
      ['empty time zone', { timezone: '' }],
      ['numeric time zone', { timezone: '5' }],
      ['no working days', { workingDays: [] }],
      ['day 7', { workingDays: [7] }],
      ['day -1', { workingDays: [-1] }],
      ['repeated day', { workingDays: [1, 1] }],
      ['empty title', { meetingTitle: '' }],
      ['blank title', { meetingTitle: '    ' }],
      ['81 character title', { meetingTitle: 'x'.repeat(81) }],
      ['enabled as text', { enabled: 'yes' }],
      ['the link cannot be set', { link: 'https://evil.example/book/x' }],
      ['the token cannot be set', { bookingToken: 'a'.repeat(32) }],
      ['a tenant cannot be set', { tenantId: 'someone-else' }],
    ];
    it.each(bad)('refuses %s with a 400 and saves nothing', async (_label, body) => {
      const before = data(await api('repA1', 'GET', '/availability')).availability;
      const r = await api('repA1', 'PUT', '/availability', body);
      expect(r.status).toBe(400);
      expect(r.body.success).toBe(false);
      expect(typeof r.body.message).toBe('string');
      expect(data(await api('repA1', 'GET', '/availability')).availability).toEqual(before);
    });

    it('accepts the exact limits', async () => {
      for (const body of [{ meetingMinutes: 10 }, { meetingMinutes: 180 }, { bufferMinutes: 0 }, { bufferMinutes: 120 }, { minNoticeHours: 0 }, { minNoticeHours: 336 }, { maxDaysAhead: 1 }, { maxDaysAhead: 60 }, { timezone: 'UTC' }, { timezone: 'Asia/Kolkata' }, { startTime: '00:00', endTime: '23:59' }, { workingDays: [0, 1, 2, 3, 4, 5, 6] }, { meetingTitle: 'x'.repeat(80) }]) {
        const r = await api('repA1', 'PUT', '/availability', body);
        expect([body, r.status]).toEqual([body, 200]);
      }
    });

    it('sorts working days and strips control characters from the title', async () => {
      const r = await api('repA1', 'PUT', '/availability', { workingDays: [5, 1, 3], meetingTitle: 'Hi\u0007\u0000 there' });
      expect(data(r).availability.workingDays).toEqual([1, 3, 5]);
      expect(data(r).availability.meetingTitle).not.toMatch(/[\u0000-\u001f]/);
    });

    it('switches on and off, keeping the same link', async () => {
      const link = data(await api('repA1', 'GET', '/availability')).availability.link;
      expect(data(await api('repA1', 'PUT', '/availability', { enabled: true })).availability.enabled).toBe(true);
      expect(data(await api('repA1', 'PUT', '/availability', { enabled: false })).availability.link).toBe(link);
    });
  });

  describe('?userId= (owner or admin only)', () => {
    it('a rep may name themself but nobody else; a bad id is a 400', async () => {
      expect((await api('repA1', 'GET', `/availability?userId=${emp.repA1.userId}`)).status).toBe(200);
      for (const m of [['GET', '/availability'], ['PUT', '/availability'], ['POST', '/availability/regenerate-link']] as const) {
        const r = await api('repA1', m[0], `${m[1]}?userId=${emp.repA2.userId}`, m[0] === 'PUT' ? { enabled: true } : undefined);
        expect([m, r.status]).toEqual([m, 403]);
      }
      expect((await api('repA1', 'GET', '/availability?userId=nope')).status).toBe(400);
      expect(data(await api('repA2', 'GET', '/availability')).availability.enabled).toBe(false);
    });

    it('an owner or admin manages a colleague, without touching their own row', async () => {
      const own = data(await api('adminA', 'GET', '/availability')).availability;
      const r = await api('adminA', 'PUT', `/availability?userId=${emp.repA2.userId}`, { meetingMinutes: 60, enabled: true });
      expect(r.status).toBe(200);
      expect(data(r).availability).toMatchObject({ meetingMinutes: 60, enabled: true });
      const view = data(await api('ownerA', 'GET', `/availability?userId=${emp.repA2.userId}`));
      expect(view).toMatchObject({ own: false, availability: { meetingMinutes: 60 } });
      expect(data(await api('adminA', 'GET', '/availability')).availability).toEqual(own);
      await api('adminA', 'PUT', `/availability?userId=${emp.repA2.userId}`, { enabled: false });
    });

    it('cannot reach a user of another workspace, or one that does not exist', async () => {
      for (const id of [emp.ownerB.userId, randomUUID()]) {
        const r = await api('ownerA', 'GET', `/availability?userId=${id}`);
        expect([id, r.status]).toEqual([id, 404]);
        expect((await api('ownerA', 'PUT', `/availability?userId=${id}`, { enabled: true })).status).toBe(404);
        expect((await api('ownerA', 'POST', `/availability/regenerate-link?userId=${id}`)).status).toBe(404);
      }
      expect(data(await api('ownerB', 'GET', '/availability')).availability.enabled).toBe(false);
    });

    it('refuses unknown query keys', async () => {
      expect((await api('ownerA', 'GET', '/availability?tenantId=x')).status).toBe(400);
    });
  });

  describe('regenerate-link', () => {
    it('makes a new link at once; the old one gives the same neutral answer as a wrong one', async () => {
      await api('ownerB', 'PUT', '/availability', { ...ON });
      const old = data(await api('ownerB', 'GET', '/availability')).availability.link.split('/book/')[1];
      expect((await pub('GET', `/${old}`)).status).toBe(200);
      const r = await api('ownerB', 'POST', '/availability/regenerate-link');
      expect(r.status).toBe(200);
      const fresh = data(r).availability.link.split('/book/')[1];
      expect(fresh).not.toBe(old);
      expect(data(r).availability.enabled).toBe(true); // hours and switch kept
      const gone = await pub('GET', `/${old}`);
      const wrong = await pub('GET', `/${token()}`);
      expect([gone.status, wrong.status]).toEqual([404, 404]);
      expect(gone.body).toEqual(wrong.body);
      expect((await pub('GET', `/${old}/slots`)).status).toBe(404);
      expect((await pub('POST', `/${old}/book`, { startsAt: new Date().toISOString(), name: 'A', email: 'a@x-qa.invalid' })).status).toBe(404);
      expect((await pub('GET', `/${fresh}`)).status).toBe(200);
    });

    it('does not break meetings already booked: their manage link keeps working', async () => {
      const m = await mk(T.B, emp.ownerB.userId, new Date(Date.now() + 3 * DAY));
      await api('ownerB', 'POST', '/availability/regenerate-link');
      expect((await pub('GET', `/manage/${m.manageToken}`)).status).toBe(200);
    });
  });

  describe('bookingEnabled (the AI switch) only follows an availability that is on', () => {
    it('is refused until someone in the workspace has saved an availability that is on', async () => {
      const r = await api('ownerA', 'PUT', '/settings', { bookingEnabled: true }, '/api/v1/ai-rep');
      expect(r.status).toBe(400);
      expect(String(r.body.message)).toMatch(/availability/i);
      expect(data(await api('ownerA', 'GET', '/availability')).bookingEnabled).toBe(false);
      await api('ownerA', 'PUT', '/availability', { ...ON });
      expect((await api('ownerA', 'PUT', '/settings', { bookingEnabled: true }, '/api/v1/ai-rep')).status).toBe(200);
      expect(data(await api('ownerA', 'GET', '/availability')).bookingEnabled).toBe(true);
      expect(data(await api('ownerB', 'GET', '/availability')).bookingEnabled).toBe(false); // another workspace is unaffected
      await api('ownerA', 'PUT', '/settings', { bookingEnabled: false }, '/api/v1/ai-rep');
    });
  });

  // ───────────────────────────────────────────────────────── meetings
  describe('meetings list, slots, move and cancel', () => {
    let leadRep1: any; let leadRep2: any; let leadNone: any; let foreignLead: any;
    const M: Record<string, any> = {};
    beforeAll(async () => {
      await api('ownerA', 'PUT', '/availability', { ...ON });
      await api('repA1', 'PUT', '/availability', { ...ON });
      leadRep1 = await lead(T.A, 'Rita', emp.repA1.id);
      leadRep2 = await lead(T.A, 'Rob', emp.repA2.id);
      leadNone = await lead(T.A, 'Una');
      foreignLead = await lead(T.B, 'Fay');
      const t = (days: number, hour = 14) => { const d = new Date(Date.now() + days * DAY); d.setUTCHours(hour, 0, 0, 0); return d; };
      M.ownerPlain = await mk(T.A, emp.ownerA.userId, t(2, 14), { guestName: 'Plain Owner Guest' });
      M.ownerRep1 = await mk(T.A, emp.ownerA.userId, t(3, 15), { guestName: 'Rita Guest', leadId: leadRep1.id, source: 'EMAIL', channel: 'EMAIL' });
      M.ownerRep2 = await mk(T.A, emp.ownerA.userId, t(4, 16), { guestName: 'Rob Guest', leadId: leadRep2.id });
      M.ownerNone = await mk(T.A, emp.ownerA.userId, t(5, 17), { guestName: 'Una Guest', leadId: leadNone.id });
      M.repOwn = await mk(T.A, emp.repA1.userId, t(6, 18), { guestName: 'Rep Own Guest' });
      M.past = await mk(T.A, emp.ownerA.userId, new Date(Date.now() - 3 * DAY), { guestName: 'Past Guest', leadId: leadRep1.id });
      M.past2 = await mk(T.A, emp.ownerA.userId, new Date(Date.now() - 6 * DAY), { guestName: 'Older Guest' });
      M.cancelledFuture = await mk(T.A, emp.ownerA.userId, t(7, 14), { guestName: 'Cancelled Guest', status: 'CANCELLED', cancelledBy: 'GUEST', cancelledAt: new Date() });
      M.foreign = await mk(T.B, emp.ownerB.userId, t(2, 14), { guestName: 'Foreign Guest', leadId: foreignLead.id });
    });
    const names = (r: any) => data(r).meetings.map((m: any) => m.guestName);

    it('an owner or admin sees every meeting of the workspace and none of another; rows have the fields the screens use', async () => {
      const r = await api('ownerA', 'GET', '/meetings?scope=all&limit=100');
      expect(r.status).toBe(200);
      const list = names(r);
      expect(list).toEqual(expect.arrayContaining(['Plain Owner Guest', 'Rita Guest', 'Rob Guest', 'Una Guest', 'Rep Own Guest', 'Past Guest']));
      expect(list).not.toContain('Foreign Guest');
      expect(names(await api('adminA', 'GET', '/meetings?scope=all&limit=100')).sort()).toEqual([...list].sort());
      const row = data(r).meetings.find((m: any) => m.guestName === 'Rita Guest');
      expect(row).toMatchObject({ leadId: leadRep1.id, leadName: 'Rita Lead', source: 'EMAIL', channel: 'EMAIL', status: 'BOOKED', ownerUserId: emp.ownerA.userId, rescheduledCount: 0 });
      expect(row.ownerName).toContain('ownerA');
      expect(row).not.toHaveProperty('manageToken');
      expect(r.text).not.toContain(M.ownerRep1.manageToken);
    });

    it('a rep sees their own meetings and those of leads they may access, nothing else', async () => {
      const list = names(await api('repA1', 'GET', '/meetings?scope=all&limit=100'));
      expect(list).toEqual(expect.arrayContaining(['Rep Own Guest', 'Rita Guest', 'Past Guest']));
      for (const hidden of ['Plain Owner Guest', 'Rob Guest', 'Una Guest', 'Foreign Guest']) expect(list).not.toContain(hidden);
      const other = names(await api('repA2', 'GET', '/meetings?scope=all&limit=100'));
      expect(other).toContain('Rob Guest');
      expect(other).not.toContain('Rita Guest');
    });

    it('scopes: upcoming is soonest first, past is newest first, all has both', async () => {
      const up = data(await api('ownerA', 'GET', '/meetings?scope=upcoming&limit=100')).meetings;
      for (const m of up) expect(new Date(m.startsAt).getTime()).toBeGreaterThan(Date.now());
      expect(up.map((m: any) => m.startsAt)).toEqual([...up.map((m: any) => m.startsAt)].sort());
      const past = data(await api('ownerA', 'GET', '/meetings?scope=past&limit=100')).meetings;
      expect(past.map((m: any) => m.guestName)).toEqual(['Past Guest', 'Older Guest']);
      expect(names(await api('ownerA', 'GET', '/meetings'))).not.toContain('Past Guest'); // the default is upcoming
    });

    it('a cancelled meeting does not appear as an upcoming meeting', async () => {
      // P4A-UI-BUG-1: the screens count "Upcoming meetings" and the dashboard lists "coming up" from this answer.
      const up = names(await api('ownerA', 'GET', '/meetings?scope=upcoming&limit=100'));
      expect(up).not.toContain('Cancelled Guest');
    });

    it('limit: 1 to 100, anything else is a 400', async () => {
      expect(data(await api('ownerA', 'GET', '/meetings?scope=all&limit=2')).meetings).toHaveLength(2);
      for (const bad of ['0', '101', '-1', 'abc', '1.5']) expect([bad, (await api('ownerA', 'GET', `/meetings?limit=${bad}`)).status]).toEqual([bad, 400]);
      expect((await api('ownerA', 'GET', '/meetings?scope=later')).status).toBe(400);
      expect((await api('ownerA', 'GET', '/meetings?foo=1')).status).toBe(400);
      expect((await api('ownerA', 'GET', '/meetings?leadId=nope')).status).toBe(400);
    });

    it('leadId: only for a lead the caller may see; others get 404 and nothing leaks', async () => {
      expect(names(await api('repA1', 'GET', `/meetings?scope=all&leadId=${leadRep1.id}`)).sort()).toEqual(['Past Guest', 'Rita Guest']);
      expect(names(await api('ownerA', 'GET', `/meetings?scope=all&leadId=${leadNone.id}`))).toEqual(['Una Guest']);
      for (const [who, id] of [['repA1', leadRep2.id], ['repA1', leadNone.id], ['ownerA', foreignLead.id], ['repA1', randomUUID()]] as const) {
        const r = await api(who, 'GET', `/meetings?scope=all&leadId=${id}`);
        expect([who, id, r.status]).toEqual([who, id, 404]);
        expect(r.text).not.toMatch(/Rob Guest|Foreign Guest|Una Guest/);
      }
    });

    it('slots for a meeting: its own time is free again, other meetings are not; no access means 404', async () => {
      const own = await slotsFor('ownerA', M.ownerPlain.id);
      expect(own.length).toBeGreaterThan(5);
      const iso = (d: Date) => new Date(d).toISOString();
      expect(own.map((s) => s.startsAt)).toContain(iso(M.ownerPlain.startsAt));
      expect(own.map((s) => s.startsAt)).not.toContain(iso(M.ownerRep1.startsAt));
      const r = await api('ownerA', 'GET', `/meetings/${M.ownerPlain.id}/slots`);
      expect(data(r).timezone).toBe('America/Toronto');
      expect(data(r).slots.length).toBeLessThanOrEqual(300);
      expect((await api('repA1', 'GET', `/meetings/${M.ownerRep1.id}/slots`)).status).toBe(200); // via the lead
      for (const [who, id] of [['repA1', M.ownerPlain.id], ['repA1', M.ownerRep2.id], ['ownerA', M.foreign.id], ['ownerB', M.ownerPlain.id]] as const) {
        expect([who, (await api(who, 'GET', `/meetings/${id}/slots`)).status]).toEqual([who, 404]);
      }
      expect((await api('ownerA', 'GET', '/meetings/not-an-id/slots')).status).toBe(400);
    });

    it('reschedule: moves to a free time, counts the move, and tells the guest (hook once)', async () => {
      const m = await mk(T.A, emp.ownerA.userId, new Date(Date.now() + 9 * DAY));
      const target = (await slotsFor('ownerA', m.id)).find((s) => new Date(s.startsAt).getTime() > Date.now() + 10 * DAY)!;
      moved.mockClear();
      const r = await api('ownerA', 'POST', `/meetings/${m.id}/reschedule`, { startsAt: target.startsAt });
      expect(r.status).toBe(200);
      expect(data(r).meeting).toMatchObject({ rescheduledCount: 1, status: 'BOOKED' });
      expect(new Date(data(r).meeting.startsAt).toISOString()).toBe(new Date(target.startsAt).toISOString());
      expect(moved).toHaveBeenCalledTimes(1);
    });

    it('reschedule to a taken time is a 409 with other times (none of them taken) and changes nothing', async () => {
      const m = await mk(T.A, emp.ownerA.userId, new Date(Date.now() + 10 * DAY + 3_600_000));
      const takenIso = new Date(M.ownerRep1.startsAt).toISOString();
      moved.mockClear();
      const r = await api('ownerA', 'POST', `/meetings/${m.id}/reschedule`, { startsAt: takenIso });
      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ success: false, code: 'SLOT_TAKEN' });
      expect(r.body.alternatives.length).toBeGreaterThanOrEqual(1);
      expect(r.body.alternatives.length).toBeLessThanOrEqual(3);
      for (const a of r.body.alternatives) {
        expect(new Date(a.startsAt).toISOString()).not.toBe(takenIso);
        expect(a).toHaveProperty('endsAt');
      }
      expect(moved).not.toHaveBeenCalled();
      const after = await prisma.aiRepMeeting.findUnique({ where: { id: m.id } });
      expect(after.startsAt.getTime()).toBe(m.startsAt.getTime());
      expect(after.rescheduledCount).toBe(0);
      // The offered alternative really can be booked.
      const again = await api('ownerA', 'POST', `/meetings/${m.id}/reschedule`, { startsAt: r.body.alternatives[0].startsAt });
      expect(again.status).toBe(200);
    });

    it('reschedule rejects bad input, cancelled and past meetings, and people without access', async () => {
      const m = await mk(T.A, emp.ownerA.userId, new Date(Date.now() + 11 * DAY));
      const url = `/meetings/${m.id}/reschedule`;
      for (const body of [{}, { startsAt: 'garbage' }, { startsAt: 5 }, { startsAt: new Date(Date.now() + 12 * DAY).toISOString(), extra: 1 }, { startsAt: 'x'.repeat(50) }]) {
        expect([body, (await api('ownerA', 'POST', url, body)).status]).toEqual([body, 400]);
      }
      const okIso = new Date(Date.now() + 12 * DAY).toISOString();
      expect((await api('ownerA', 'POST', `/meetings/${M.cancelledFuture.id}/reschedule`, { startsAt: okIso })).status).toBe(400);
      expect((await api('ownerA', 'POST', `/meetings/${M.past.id}/reschedule`, { startsAt: okIso })).status).toBe(400);
      for (const [who, id] of [['repA1', M.ownerPlain.id], ['ownerB', m.id], ['ownerA', M.foreign.id]] as const) {
        expect([who, (await api(who, 'POST', `/meetings/${id}/reschedule`, { startsAt: okIso })).status]).toEqual([who, 404]);
      }
      // A time that is not an offered slot (3 am local, off the grid) is never booked.
      const odd = new Date(Date.now() + 12 * DAY); odd.setUTCHours(7, 7, 0, 0);
      const r = await api('ownerA', 'POST', url, { startsAt: odd.toISOString() });
      expect(r.status).not.toBe(200);
      expect((await prisma.aiRepMeeting.findUnique({ where: { id: m.id } })).startsAt.getTime()).toBe(m.startsAt.getTime());
    });

    it('a rep can move a meeting of their own lead', async () => {
      const m = await mk(T.A, emp.ownerA.userId, new Date(Date.now() + 13 * DAY), { leadId: leadRep1.id });
      const target = (await slotsFor('repA1', m.id)).find((s) => new Date(s.startsAt).getTime() !== m.startsAt.getTime())!;
      expect((await api('repA1', 'POST', `/meetings/${m.id}/reschedule`, { startsAt: target.startsAt })).status).toBe(200);
    });

    it('cancel: works once, a repeat is safe and tells the guest only once, access rules apply', async () => {
      const m = await mk(T.A, emp.ownerA.userId, new Date(Date.now() + 15 * DAY));
      cancelled.mockClear();
      const r1 = await api('ownerA', 'POST', `/meetings/${m.id}/cancel`);
      expect(r1.status).toBe(200);
      expect(data(r1).meeting).toMatchObject({ status: 'CANCELLED', cancelledBy: 'OWNER' });
      const r2 = await api('ownerA', 'POST', `/meetings/${m.id}/cancel`);
      expect(r2.status).toBe(200);
      expect(data(r2).meeting.status).toBe('CANCELLED');
      expect(cancelled).toHaveBeenCalledTimes(1);
      for (const [who, id] of [['repA1', M.ownerPlain.id], ['ownerB', M.ownerPlain.id], ['repA1', M.ownerRep2.id]] as const) {
        expect([who, (await api(who, 'POST', `/meetings/${id}/cancel`)).status]).toEqual([who, 404]);
      }
      expect((await prisma.aiRepMeeting.findUnique({ where: { id: M.ownerPlain.id } })).status).toBe('BOOKED');
      expect((await api('ownerA', 'POST', '/meetings/nope/cancel')).status).toBe(400);
      expect((await api('ownerA', 'POST', `/meetings/${randomUUID()}/cancel`)).status).toBe(404);
    });

    it('cancelling frees the time for the public page', async () => {
      const link = data(await api('ownerA', 'GET', '/availability')).availability.link.split('/book/')[1];
      const first = (await pub('GET', `/${link}/slots`)).body.data.slots[0];
      const b = await pub('POST', `/${link}/book`, { startsAt: first.startsAt, name: 'Zed', email: 'zed@x-qa.invalid' });
      expect(b.status).toBe(201);
      const gone = (await pub('GET', `/${link}/slots`)).body.data.slots.map((s: any) => s.startsAt);
      expect(gone).not.toContain(first.startsAt);
      const row = await prisma.aiRepMeeting.findFirst({ where: { manageToken: b.body.data.manageToken } });
      expect((await api('ownerA', 'POST', `/meetings/${row.id}/cancel`)).status).toBe(200);
      expect((await pub('GET', `/${link}/slots`)).body.data.slots.map((s: any) => s.startsAt)).toContain(first.startsAt);
    });
  });

  // ───────────────────────────────────────────────────────── public routes the page calls
  describe('public booking page and manage page', () => {
    let link = '';
    const guest = (n: number | string, extra: Record<string, unknown> = {}) => ({ name: `Pat ${n}`, email: `pat${n}@x-qa.invalid`, ...extra });
    beforeAll(async () => {
      await api('adminA', 'PUT', '/availability', { ...ON, meetingTitle: 'Intro call' });
      link = data(await api('adminA', 'GET', '/availability')).availability.link.split('/book/')[1];
    });

    it('loads without sign-in with names only: no ids, e-mails or settings of the workspace', async () => {
      const r = await pub('GET', `/${link}`);
      expect(r.status).toBe(200);
      expect(data(r)).toEqual({ businessName: 'Acme a Ltd', hostName: 'adminA', title: 'Intro call', meetingMinutes: 30, timezone: 'America/Toronto' });
      expect(r.headers.get('cache-control')).toContain('no-store');
      expect(r.headers.get('x-robots-tag')).toContain('noindex');
      expect(r.text).not.toMatch(new RegExp(`${T.A}|${emp.adminA.userId}|p4ui-qa\\.invalid`));
    });

    it('the times come in order, on the half hour grid, and each has start and end', async () => {
      const r = await pub('GET', `/${link}/slots?tz=Asia/Kolkata`);
      expect(r.status).toBe(200);
      const slots = data(r).slots;
      expect(slots.length).toBeGreaterThan(10);
      expect(slots.map((s: any) => s.startsAt)).toEqual([...slots.map((s: any) => s.startsAt)].sort());
      expect(new Date(slots[0].endsAt).getTime() - new Date(slots[0].startsAt).getTime()).toBe(30 * 60_000);
      expect(data(r).timezone).toBe('America/Toronto');
    });

    it('a bad, switched-off, regenerated or looking-like-a-path link all give one identical neutral answer', async () => {
      await api('repA2', 'PUT', '/availability', { enabled: false });
      const off = data(await api('repA2', 'GET', '/availability')).availability.link.split('/book/')[1];
      const answers = [`/${token()}`, `/${off}`, '/short', `/${'a'.repeat(200)}`, '/%00', `/${link}x`].map((p) => pub('GET', p));
      const results = await Promise.all(answers);
      for (const r of results) expect([r.status, r.body]).toEqual([404, results[0].body]);
      expect(results[0].body).toMatchObject({ success: false, message: 'This booking link is not available.', code: 'NOT_FOUND' });
      expect(JSON.stringify(results[0].body)).not.toMatch(/Acme|tenant|off|disabled|switched/i);
    });

    it('validates the details: name, e-mail, phone, note, time', async () => {
      const slot = (await pub('GET', `/${link}/slots`)).body.data.slots[2];
      for (const body of [guest(1, { name: '' }), guest(1, { name: '   ' }), guest(1, { email: 'nope' }), guest(1, { email: '' }), guest(1, { email: `${'a'.repeat(250)}@x.io` }), guest(1, { phone: 'p'.repeat(60) }), guest(1, { note: 'n'.repeat(2000) }), guest(1, { startsAt: 'soon' }), guest(1, { tenantId: 'x' }), guest(1, { timezone: 'Mars/Base' })]) {
        const r = await pub('POST', `/${link}/book`, { startsAt: slot.startsAt, ...body });
        expect([JSON.stringify(body).slice(0, 60), r.status]).toEqual([JSON.stringify(body).slice(0, 60), 400]);
      }
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: T.A, guestEmail: 'pat1@x-qa.invalid' } })).toBe(0);
      const good = await pub('POST', `/${link}/book`, { startsAt: slot.startsAt, ...guest(2), phone: '+1 416 555 0199', note: 'Hello', timezone: 'Asia/Kolkata' });
      expect(good.status).toBe(201);
      expect(data(good)).toMatchObject({ status: 'BOOKED', canChange: true, guestName: 'Pat 2' });
      expect(data(good).manageToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
      expect(good.text).not.toMatch(/ownerUserId|tenantId|guestEmail|pat2@/);
    });

    it('a double submit of the same booking at once makes exactly one meeting', async () => {
      const slot = (await pub('GET', `/${link}/slots`)).body.data.slots[5];
      const payload = { startsAt: slot.startsAt, ...guest('dbl') };
      booked.mockClear();
      const rs = await Promise.all([pub('POST', `/${link}/book`, payload), pub('POST', `/${link}/book`, payload), pub('POST', `/${link}/book`, payload)]);
      expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: T.A, guestEmail: 'patdbl@x-qa.invalid' } })).toBe(1);
      expect(booked).toHaveBeenCalledTimes(1);
      const taken = rs.find((r) => r.status === 409)!;
      expect(taken.body).toMatchObject({ code: 'SLOT_TAKEN' });
      expect(taken.body.alternatives.length).toBeGreaterThan(0);
      expect(taken.body.alternatives.map((a: any) => a.startsAt)).not.toContain(slot.startsAt);
    });

    it('a booked person can open, move, cancel (repeat safe) and download the calendar file', async () => {
      const slots = (await pub('GET', `/${link}/slots`)).body.data.slots;
      const b = await pub('POST', `/${link}/book`, { startsAt: slots[8].startsAt, ...guest('mv') });
      const mt = data(b).manageToken;
      const page = await pub('GET', `/manage/${mt}`);
      expect(data(page)).toMatchObject({ status: 'BOOKED', canChange: true, bookingOpen: true, guestName: 'Pat mv' });
      const free = (await pub('GET', `/manage/${mt}/slots`)).body.data.slots;
      expect(free.map((s: any) => s.startsAt)).toContain(slots[8].startsAt); // its own time is offered again
      const mv = await pub('POST', `/manage/${mt}/reschedule`, { startsAt: slots[9].startsAt });
      expect(mv.status).toBe(200);
      expect(new Date(data(mv).startsAt).toISOString()).toBe(new Date(slots[9].startsAt).toISOString());
      const dbl = await prisma.aiRepMeeting.findFirst({ where: { tenantId: T.A, guestEmail: 'patdbl@x-qa.invalid' } });
      const taken = await pub('POST', `/manage/${mt}/reschedule`, { startsAt: dbl.startsAt.toISOString() }); // booked in the double-submit test
      expect(taken.status).toBe(409);
      expect(taken.body.alternatives.length).toBeGreaterThan(0);
      const ics = await fetch(`${base}/api/v1/public/booking/manage/${mt}/ics`);
      expect(ics.status).toBe(200);
      expect(ics.headers.get('content-type')).toContain('text/calendar');
      expect(await ics.text()).toContain('BEGIN:VCALENDAR');
      cancelled.mockClear();
      const c1 = await pub('POST', `/manage/${mt}/cancel`);
      const c2 = await pub('POST', `/manage/${mt}/cancel`);
      expect([c1.status, c2.status]).toEqual([200, 200]);
      expect(data(c2)).toMatchObject({ status: 'CANCELLED', canChange: false });
      expect(cancelled).toHaveBeenCalledTimes(1);
      expect((await pub('POST', `/manage/${mt}/reschedule`, { startsAt: slots[10].startsAt })).status).toBe(400);
      const cal = await fetch(`${base}/api/v1/public/booking/manage/${mt}/ics`);
      expect(await cal.text()).toContain('METHOD:CANCEL');
    });

    it('moving too many times is refused with a message; a meeting that has started cannot be changed', async () => {
      const slots = (await pub('GET', `/${link}/slots`)).body.data.slots;
      const m = await mk(T.A, emp.adminA.userId, new Date(slots[20].startsAt), { rescheduledCount: 5, guestEmail: 'limit@x-qa.invalid' });
      const r = await pub('POST', `/manage/${m.manageToken}/reschedule`, { startsAt: slots[21].startsAt });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('REFUSED');
      expect(String(r.body.message)).toMatch(/moved too many times/i);
      const old = await mk(T.A, emp.adminA.userId, new Date(Date.now() - 2 * 3_600_000), { guestEmail: 'old@x-qa.invalid' });
      expect(data(await pub('GET', `/manage/${old.manageToken}`))).toMatchObject({ status: 'BOOKED', canChange: false });
      expect((await pub('POST', `/manage/${old.manageToken}/reschedule`, { startsAt: slots[22].startsAt })).status).toBe(400);
      const c = await pub('POST', `/manage/${old.manageToken}/cancel`);
      expect([c.status, c.status === 200 ? data(c).status : 'x']).toEqual([200, 'CANCELLED']);
    });

    it('a manage link of a meeting whose owner switched booking off can still be cancelled but offers no new times', async () => {
      const slots = (await pub('GET', `/${link}/slots`)).body.data.slots;
      const b = await pub('POST', `/${link}/book`, { startsAt: slots[12].startsAt, ...guest('off') });
      const mt = data(b).manageToken;
      await api('adminA', 'PUT', '/availability', { enabled: false });
      expect(data(await pub('GET', `/manage/${mt}`))).toMatchObject({ canChange: true, bookingOpen: false });
      expect((await pub('GET', `/manage/${mt}/slots`)).body.data.slots).toEqual([]);
      expect((await pub('POST', `/manage/${mt}/reschedule`, { startsAt: slots[13].startsAt })).status).toBe(400);
      expect(data(await pub('POST', `/manage/${mt}/cancel`)).status).toBe('CANCELLED');
      expect((await pub('GET', `/${link}`)).status).toBe(404);
      await api('adminA', 'PUT', '/availability', { enabled: true });
    });

    it('a wrong manage link is the same neutral 404 and never reveals whether a meeting exists', async () => {
      const a = await pub('GET', `/manage/${token()}`);
      const b = await pub('GET', '/manage/short');
      expect([a.status, b.status]).toEqual([404, 404]);
      expect(a.body).toEqual(b.body);
    });
  });
});

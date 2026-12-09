/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-var-requires */
/**
 * Harness for the cross-system end-to-end run (task C7): the REAL CRM app (createApp, real JWT login, real
 * worker tick, real engine) talks over real HTTP to the REAL platform API, started as a child process by the
 * platform repository's launcher (apps/api/test-support/crm-e2e-server.ts) with a mocked telephony provider,
 * a mocked summary model and mocked storage. No outside service is contacted. See README.md.
 *
 * Everything is opt-in: AI_REP_P2_E2E=1, DATABASE_URL on the throwaway database zodo_p2_e2e_crm, and
 * AI_REP_P2_E2E_PLATFORM_DATABASE_URL on zodo_p2_e2e_platform (local host only).
 */
import { ChildProcess, spawn } from 'child_process';
import { randomUUID } from 'crypto';
import http from 'http';
import path from 'path';

export const PORTS = {
  platform: Number(process.env.AI_REP_P2_E2E_PLATFORM_PORT || 4801),
  control: Number(process.env.AI_REP_P2_E2E_CONTROL_PORT || 4802),
  crm: Number(process.env.AI_REP_P2_E2E_CRM_PORT || 4803),
  openai: Number(process.env.AI_REP_P2_E2E_OPENAI_PORT || 4804),
};
export const PLATFORM_URL = `http://127.0.0.1:${PORTS.platform}`;
export const CRM_URL = `http://127.0.0.1:${PORTS.crm}`;
export const REDIS_URL = process.env.AI_REP_P2_E2E_REDIS_URL || 'redis://localhost:6379/11';
const PLATFORM_DB = process.env.AI_REP_P2_E2E_PLATFORM_DATABASE_URL || '';
const PLATFORM_DIR = process.env.AI_REP_P2_E2E_PLATFORM_DIR || path.resolve(__dirname, '../../../../ai-agent-platform/apps/api');

const localOnly = (url: string, name: RegExp) => {
  try {
    const u = new URL(url);
    return ['localhost', '127.0.0.1'].includes(u.hostname) && name.test(u.pathname.slice(1));
  } catch {
    return false;
  }
};
export const e2eEnabled =
  process.env.AI_REP_P2_E2E === '1' &&
  localOnly(process.env.DATABASE_URL || '', /^zodo_p2_e2e_crm$/) &&
  localOnly(PLATFORM_DB, /^zodo_p2_e2e_platform$/) &&
  /\/11$/.test(REDIS_URL);

if (e2eEnabled) {
  // Must be set before any CRM module is loaded.
  process.env.NODE_ENV = 'development'; // never production: both sides allow plain http to localhost only outside production
  process.env.REDIS_URL = '';
  process.env.AI_DAILY_BRIEFING = 'off';
  process.env.AI_REP_WORKER = 'off';
  process.env.OPENAI_API_KEY = 'e2e-dummy-key-not-a-secret';
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${PORTS.openai}/v1`;
  process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || randomUUID() + randomUUID();
  process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || randomUUID() + randomUUID();
  process.env.ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || randomUUID() + randomUUID();
  process.env.SETTINGS_ENCRYPTION_KEY = process.env.SETTINGS_ENCRYPTION_KEY || randomUUID() + randomUUID();
}

// ---------------------------------------------------------------------------
// Mock OpenAI (the CRM's model: product choice, email drafts, call history, reply classification)
// ---------------------------------------------------------------------------
type AiAnswer = { content: string };
export const aiQueue: Record<string, AiAnswer[]> = {};
export const aiCalls: Array<{ schema: string; system: string; user: string }> = [];
export const queueAi = (schema: string, answer: Record<string, unknown>) => {
  (aiQueue[schema] ||= []).push({ content: JSON.stringify(answer) });
};
const aiDefaults: Record<string, AiAnswer> = {
  ai_rep_product: { content: JSON.stringify({ product: 'Website redesign', reason: 'Their site looks dated.' }) },
  email_draft: { content: JSON.stringify({ subject: 'A quick idea for your site', body: 'Hi,\n\nWe rebuild clinic websites.\n\nWould a 15-minute call work?' }) },
  ai_rep_reply: { content: JSON.stringify({ category: 'other', summary: 'Something else', answer: null, confident: false }) },
  ai_rep_call_history: { content: JSON.stringify({ history: 'Emailed once about a website redesign; no reply yet.' }) },
};

export function startMockOpenAi(): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body: any = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        /* ignore */
      }
      const schema = body?.response_format?.json_schema?.name || 'none';
      const messages = Array.isArray(body?.messages) ? body.messages : [];
      aiCalls.push({ schema, system: String(messages.find((m: any) => m.role === 'system')?.content || ''), user: String(messages.find((m: any) => m.role === 'user')?.content || '') });
      const answer = (aiQueue[schema] && aiQueue[schema].shift()) || aiDefaults[schema];
      if (!answer) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'mock: unknown schema', type: 'invalid_request_error' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: `chatcmpl-${randomUUID()}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: body?.model || 'mock',
          choices: [{ index: 0, message: { role: 'assistant', content: answer.content, refusal: null }, finish_reason: 'stop', logprobs: null }],
          usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
        }),
      );
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORTS.openai, '127.0.0.1', () => resolve(server));
  });
}

// ---------------------------------------------------------------------------
// The platform, as a child process (so it can be stopped and started again)
// ---------------------------------------------------------------------------
let platformChild: ChildProcess | null = null;
let platformLog = '';

export function startPlatform(flushRedis: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    platformLog = '';
    const child = spawn('npx', ['ts-node', '--transpile-only', 'test-support/crm-e2e-server.ts'], {
      cwd: PLATFORM_DIR,
      env: {
        ...process.env,
        CRM_E2E_DATABASE_URL: PLATFORM_DB,
        CRM_E2E_REDIS_URL: REDIS_URL,
        CRM_E2E_API_PORT: String(PORTS.platform),
        CRM_E2E_CONTROL_PORT: String(PORTS.control),
        CRM_E2E_FLUSH_REDIS: flushRedis ? 'yes' : 'no',
        // the platform must not inherit the CRM's secrets or database
        DATABASE_URL: PLATFORM_DB,
        REDIS_URL,
        NODE_ENV: 'test',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    platformChild = child;
    const timer = setTimeout(() => reject(new Error(`platform did not start in 120 s\n${platformLog.slice(-1500)}`)), 120_000);
    const onData = (chunk: Buffer) => {
      platformLog += chunk.toString();
      if (platformLog.includes('CRM_E2E_READY')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (!platformLog.includes('CRM_E2E_READY')) reject(new Error(`platform exited (${code})\n${platformLog.slice(-1500)}`));
    });
  });
}

export async function stopPlatform(): Promise<void> {
  const child = platformChild;
  platformChild = null;
  if (!child || child.exitCode !== null) return;
  try {
    await ctl('POST', '/control/shutdown', {});
  } catch {
    /* fall through to a signal */
  }
  await new Promise<void>((resolve) => {
    const t = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 15_000);
    child.once('exit', () => {
      clearTimeout(t);
      resolve();
    });
    child.kill('SIGTERM');
  });
  // npx may leave the node grandchild: make sure the ports are free
  await new Promise((r) => setTimeout(r, 500));
}

export async function ctl(method: 'GET' | 'POST', p: string, body?: unknown): Promise<any> {
  const res = await fetch(`http://127.0.0.1:${PORTS.control}${p}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  });
  const json = await res.json();
  if (res.status !== 200) throw new Error(`control ${p} -> ${res.status} ${JSON.stringify(json)}`);
  return json;
}

export async function platformUp(): Promise<boolean> {
  try {
    await fetch(`http://127.0.0.1:${PORTS.control}/control/provider-calls`, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor<T>(read: () => Promise<T | undefined | null | false> | T | undefined | null | false, label: string, ms = 15_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v as T;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await sleep(100);
  }
}

const ZONES = ['America/Toronto', 'Asia/Kolkata', 'Europe/London', 'Asia/Tokyo', 'Australia/Sydney', 'America/Los_Angeles', 'Pacific/Auckland', 'America/Sao_Paulo', 'Europe/Berlin', 'Asia/Dubai'];
const minutesInZone = (at: Date, zone: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(at);
  return Number(parts.find((p) => p.type === 'hour')!.value) * 60 + Number(parts.find((p) => p.type === 'minute')!.value);
};
/** A timezone where it is comfortably inside the CRM's 09:30-17:30 now, 1 hour ago and 1 hour ahead (and the platform's 08:00-20:00). */
export function dayZone(at = new Date()): string {
  const ok = (zone: string) =>
    [-60, 0, 60].every((d) => {
      const m = minutesInZone(new Date(at.getTime() + d * 60_000), zone);
      return m >= 9 * 60 + 40 && m <= 17 * 60 + 20;
    });
  const zone = ZONES.find(ok);
  if (!zone) throw new Error('no timezone is inside calling hours right now; run this at another time of day');
  return zone;
}
export function nightZone(at = new Date()): string {
  const zone = ZONES.find((z) => {
    const m = minutesInZone(at, z);
    return m < 7 * 60 || m > 21 * 60;
  });
  if (!zone) throw new Error('no timezone is at night right now');
  return zone;
}

// ---------------------------------------------------------------------------
// The CRM, in this process
// ---------------------------------------------------------------------------
export interface Crm {
  prisma: any;
  server: http.Server;
  sent: Array<{ tenantId: string; to: string; subject: string; bodyText: string; leadId?: string }>;
  mailboxes: Map<string, string>;
  /** Make the public webhook route fail (500) for this many requests, or until reset. */
  webhookFailure: { remaining: number };
  /** Every request the CRM's public webhook route received: raw body, headers and the status it answered. */
  webhookLog: Array<{ raw: Buffer; headers: http.IncomingHttpHeaders; status: number; at: number }>;
  runTick: (now?: Date) => Promise<number>;
  runMaintenance: (now?: Date) => Promise<void>;
  processEnrollment: (id: string, now?: Date) => Promise<any>;
}

let crmRef: Crm | null = null;
export const setCurrentCrm = (c: Crm) => {
  crmRef = c;
};
export const currentCrm = () => crmRef;

export async function bootCrm(): Promise<Crm> {
  const { prisma } = require('../../src/config/database');
  const { createApp } = require('../../src/app');
  const { emailsService } = require('../../src/modules/emails/emails.service');
  const sent: Crm['sent'] = [];
  jest.spyOn(emailsService, 'sendEmail').mockImplementation((async (...args: any[]) => {
    const [tenantId, userId, data] = args;
    const row = await prisma.email.create({
      data: {
        tenantId,
        fromAddress: 'owner@qa-sender.test',
        toAddresses: data.toAddresses,
        subject: data.subject,
        bodyText: data.bodyText,
        bodyHtml: data.bodyHtml,
        status: 'SENT',
        folder: 'SENT',
        sentAt: new Date(),
        leadId: data.leadId,
        mailboxOwnerUserId: userId,
      },
    });
    sent.push({ tenantId, to: data.toAddresses[0].email, subject: data.subject, bodyText: data.bodyText, leadId: data.leadId });
    return row;
  }) as any);

  const webhookFailure = { remaining: 0 };
  const webhookLog: Crm['webhookLog'] = [];
  const app = createApp();
  // A switch in front of the real app: makes the CRM's public webhook route fail on demand (a lost webhook).
  const gate = http.createServer((req, res) => {
    if (req.url?.includes('/public/ai-rep/voice-events/')) {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(Buffer.from(c)));
      res.on('finish', () => webhookLog.push({ raw: Buffer.concat(chunks), headers: req.headers, status: res.statusCode, at: Date.now() }));
    }
    if (req.url?.includes('/public/ai-rep/voice-events/') && webhookFailure.remaining !== 0) {
      if (webhookFailure.remaining > 0) webhookFailure.remaining--;
      req.resume();
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{"success":false}');
      return;
    }
    app(req, res);
  });
  await new Promise<void>((resolve, reject) => {
    gate.once('error', reject);
    gate.listen(PORTS.crm, '127.0.0.1', resolve);
  });
  const worker = require('../../src/modules/ai-rep/ai-rep.worker');
  const engine = require('../../src/modules/ai-rep/ai-rep.engine');
  return {
    prisma,
    server: gate,
    sent,
    mailboxes: new Map(),
    webhookFailure,
    webhookLog,
    runTick: worker.runTick,
    runMaintenance: worker.runMaintenance,
    processEnrollment: engine.processEnrollment,
  };
}

export const OPEN_MODULES = ['ai-assistant', 'leads', 'letterbox', 'communication', 'tasks', 'calendar'];
const PERMISSIONS = ['sales_assistant.view', 'leads.view', 'calls.view'];

export interface World {
  label: string;
  tenantId: string;
  userId: string;
  employeeId: string;
  token: string;
  platform: { orgId: string; agentId: string; adminToken: string; key: string; secret: string; clientId: string };
  zone: string;
  api: (method: string, p: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: any; headers: Headers; raw: Buffer }>;
}

/**
 * A fresh CRM tenant (owner with a real JWT, tenant settings, real rows) and a fresh platform organisation
 * with an integration key and webhook secret created through the platform's own admin API. The CRM's
 * connection to it is NOT saved here: scenario 1 does that through the CRM API.
 */
export async function newWorld(crm: Crm, label: string): Promise<World> {
  const { prisma } = crm;
  const { generateAccessToken } = require('../../src/common/utils/jwt');
  const run = randomUUID().slice(0, 8);
  const tenant = await prisma.tenant.create({
    data: { name: `E2E ${label} Digital`, slug: `p2e2e-${label}-${run}`, status: 'ACTIVE', settings: { enabledModules: OPEN_MODULES } },
  });
  const role = await prisma.role.create({ data: { tenantId: tenant.id, name: 'Owner', isSystemRole: true } });
  for (const code of PERMISSIONS) {
    const perm = await prisma.permission.upsert({
      where: { code },
      create: { code, name: code, module: code.split('.')[0], action: code.split('.')[1] },
      update: {},
    });
    await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });
  }
  const user = await prisma.user.create({
    data: { email: `owner-${label}-${run}@qa.invalid`, passwordHash: 'not-a-real-hash', firstName: 'Rakesh', lastName: label, status: 'ACTIVE', tenantId: tenant.id },
  });
  const employee = await prisma.employee.create({ data: { tenantId: tenant.id, userId: user.id, roleId: role.id } });
  const token = generateAccessToken({ userId: user.id, email: user.email, tenantId: tenant.id, employeeId: employee.id, role: 'Owner' });
  crm.mailboxes.set(user.id, tenant.id);

  const seeded = await ctl('POST', '/control/seed', { label: `${label}${run}` });
  const created = await fetch(`${PLATFORM_URL}/api/v1/integration-clients`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${seeded.adminToken}` },
    body: JSON.stringify({ name: `CRM ${label}`, webhookUrl: `${CRM_URL}/api/v1/public/ai-rep/voice-events/${tenant.id}` }),
  });
  const client: any = await created.json();
  if (created.status !== 201) throw new Error(`integration client was not created: ${created.status} ${JSON.stringify(client).slice(0, 200)}`);

  const world: World = {
    label,
    tenantId: tenant.id,
    userId: user.id,
    employeeId: employee.id,
    token,
    platform: { orgId: seeded.organizationId, agentId: seeded.agentId, adminToken: seeded.adminToken, key: client.key, secret: client.webhookSecret, clientId: client.id },
    zone: dayZone(),
    api: async (method, p, body, headers = {}) => {
      const res = await fetch(`${CRM_URL}/api/v1${p}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const raw = Buffer.from(await res.arrayBuffer());
      let json: any = null;
      try {
        json = JSON.parse(raw.toString('utf8'));
      } catch {
        /* binary */
      }
      return { status: res.status, body: json, headers: res.headers, raw };
    },
  };
  return world;
}

export const KNOWLEDGE = {
  pitch: 'We rebuild and maintain websites for small clinics.',
  products: [
    { name: 'Website redesign', description: 'A new clinic website in two weeks', price: 'from $2,400' },
    { name: 'SEO audit', description: 'A one-off audit with a fix list' },
  ],
  faqs: [{ question: 'How long does it take?', answer: 'About two weeks.' }],
  objections: [{ objection: 'Too expensive', answer: 'We have a smaller starter package.' }],
  callToAction: 'a 15-minute call with Rakesh',
  neverSay: ['discounts', 'contract terms'],
};

/** Saves the CRM connection through the CRM API (the owner's Settings > Calls screen). */
export const saveConnection = (w: World, extra: Record<string, unknown> = {}) =>
  w.api('PUT', '/ai-rep/calls/connection', { baseUrl: PLATFORM_URL, apiKey: w.platform.key, webhookSecret: w.platform.secret, ...extra });

export const putSettings = async (w: World, patch: Record<string, unknown>) => {
  const r = await w.api('PUT', '/ai-rep/settings', patch);
  if (r.status !== 200) throw new Error(`PUT /ai-rep/settings failed ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body.data.settings;
};

/** Standard call-enabled configuration: calls on, every day, the plan given, the platform agent. */
export const callSettings = (w: World, plan: Array<{ channel: 'EMAIL' | 'CALL'; day: number }>, extra: Record<string, unknown> = {}) => ({
  enabled: true,
  mode: 'AUTOPILOT',
  knowledge: KNOWLEDGE,
  plan,
  callsEnabled: true,
  callDays: [0, 1, 2, 3, 4, 5, 6],
  quietStart: '00:00',
  quietEnd: '23:59',
  sendDays: [0, 1, 2, 3, 4, 5, 6],
  maxCallAttempts: 3,
  maxCallsPerDay: 50,
  voiceAgentId: w.platform.agentId,
  ...extra,
});

let leadSeq = 0;
export async function makeLead(crm: Crm, w: World, data: Record<string, unknown> = {}) {
  leadSeq++;
  return crm.prisma.lead.create({
    data: {
      tenantId: w.tenantId,
      firstName: `Priya${leadSeq}`,
      lastName: 'Shah',
      companyName: `Shah Dental ${leadSeq}`,
      email: `priya${leadSeq}-${randomUUID().slice(0, 6)}@shah-dental.test`,
      phone: `416555${1000 + leadSeq}`,
      country: 'Canada',
      timezone: w.zone,
      status: 'NEW',
      assignedToId: w.employeeId,
      ...data,
    } as any,
  });
}

export async function enrol(crm: Crm, w: World, leadId: string) {
  const r = await w.api('POST', '/ai-rep/enrollments', { leadIds: [leadId] });
  if (r.status !== 200 || !r.body.data.results[0].enrolled) throw new Error(`enrol failed: ${JSON.stringify(r.body).slice(0, 300)}`);
  return crm.prisma.aiRepEnrollment.findFirst({ where: { tenantId: w.tenantId, leadId } });
}

/** Signed webhook exactly as the platform signs it (used only to replay an event the platform itself sent). */
export async function dropWorld(crm: Crm, tenantIds: string[]) {
  const { prisma } = crm;
  for (const tenantId of tenantIds) {
    const where = { tenantId };
    for (const model of ['aiRepCall', 'aiRepEvent', 'aiRepEnrollment', 'aiRepWebhookEvent', 'aiRepSuppression', 'aiRepVoiceConnection', 'aiRepSettings', 'communicationLog', 'salesCall', 'notification', 'task', 'email', 'auditLog']) {
      await prisma[model]?.deleteMany({ where }).catch(() => undefined);
    }
    await prisma.leadActivity.deleteMany({ where: { lead: { tenantId } } }).catch(() => undefined);
  }
}

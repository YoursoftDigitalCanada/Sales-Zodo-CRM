import { createHash } from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AuditAction, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { requireTenantModules } from '../../common/middleware/module.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors/HttpErrors';
import { sendSuccess } from '../../common/utils/responseFormatter';
import { auditService } from '../audit/audit.service';
import { leadsManager } from '../leads/leads.manager';
import { DuplicateLeadError } from '../leads/leads.service';
import { duplicateDetectionService } from '../leads/duplicate-detection.service';
import { CreateLeadSchema } from '@contracts/lead';
import { signPreview, verifyPreview, csvUploadLimit, CsvProspect } from './csv-import.service';
import { csvProspectSource } from './prospect-source';
import { decryptSecret } from '../../common/utils/secret-crypto';
import { discoveryQuery, searchApolloPeople, signDiscovery, verifyDiscovery, DiscoveredPerson } from './apollo-source';

const router = Router();
router.use(loadEmployee, requireTenantModules('automation', 'ai-assistant'));
const id = z.string().uuid();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: csvUploadLimit, files: 1, fields: 2 } }).single('file');
const discoveryLimit = rateLimit({ windowMs: 60 * 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: req => `${(req as any).context.tenantId}:${(req as any).employee?.id || 'unknown'}` });
function csvUpload(req: any, res: any, next: any) {
  upload(req, res, error => error ? next(new BadRequestError('Upload one CSV smaller than 256 KB')) : next());
}
function parseId(value: string) { if (!id.safeParse(value).success) throw new BadRequestError('Invalid identifier'); return value; }
function criteriaValue(campaign: { criteria: unknown }, key: string): string[] {
  const obj = campaign.criteria as Record<string, unknown>;
  return Array.isArray(obj?.[key]) ? (obj[key] as string[]).map(item => item.toLowerCase()) : [];
}
function evaluate(rows: CsvProspect[], campaign: { criteria: unknown }) {
  const regions = criteriaValue(campaign, 'regions');
  const industries = criteriaValue(campaign, 'industries');
  const titles = criteriaValue(campaign, 'jobTitles');
  const exclusions = criteriaValue(campaign, 'exclusions');
  const accepted: CsvProspect[] = [];
  const skipped: { row: number; reason: string }[] = [];
  for (const row of rows) {
    const search = `${row.firstName} ${row.lastName} ${row.companyName} ${row.email} ${row.website}`.toLowerCase();
    const mismatch = (regions.length && !regions.some(value => row.region.toLowerCase().includes(value))) ? 'Region does not match campaign'
      : (industries.length && !industries.some(value => row.industry.toLowerCase().includes(value))) ? 'Industry does not match campaign'
      : (titles.length && !titles.some(value => row.jobTitle.toLowerCase().includes(value))) ? 'Job title does not match campaign'
      : exclusions.some(value => value && search.includes(value)) ? 'Excluded by campaign' : null;
    if (mismatch) skipped.push({ row: row.row, reason: mismatch }); else accepted.push(row);
  }
  return { accepted, skipped };
}
function csv(req: any) {
  if (!req.file || !/\.csv$/i.test(req.file.originalname) || !['text/csv', 'application/vnd.ms-excel', 'application/octet-stream'].includes(req.file.mimetype)) throw new BadRequestError('Select a CSV file');
  return csvProspectSource.preview(req.file.buffer);
}
async function campaignFor(req: any, activeOnly = true) {
  const campaignId = parseId(req.params.id);
  const campaign = await prisma.prospectingCampaign.findFirst({ where: { id: campaignId, tenantId: req.context.tenantId, ...(activeOnly ? { status: 'DRAFT' } : {}) } });
  if (!campaign) throw new NotFoundError('Campaign not found');
  return campaign;
}
const discoveredSchema = z.array(z.object({ id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/), firstName: z.string().min(1).max(100), lastName: z.string().min(1).max(100),
  company: z.string().min(1).max(200), title: z.string().max(150), region: z.string().max(100), industry: z.string().max(150), website: z.string().max(255) }).strict()).max(20);
function allowedQuery(campaign: { criteria: unknown }, input: unknown) {
  const query = discoveryQuery(input);
  const regions = criteriaValue(campaign, 'regions');
  if (!regions.some(region => region === query.region.toLowerCase())) throw new BadRequestError('Choose an exact campaign region');
  return query;
}
router.post('/campaigns/:id/discovery/preview', requirePermission(PERMISSIONS.AUTOMATION_RUN), requirePermission(PERMISSIONS.LEADS_IMPORT), discoveryLimit, async (req, res, next) => {
  try {
    const campaign = await campaignFor(req);
    const query = allowedQuery(campaign, req.body);
    const provider = await prisma.prospectingProviderCredential.findUnique({ where: { tenantId: req.context.tenantId } });
    if (provider?.provider !== 'apollo') throw new BadRequestError('Configure an Apollo People Search key first');
    const key = decryptSecret(provider.apiKeyEncrypted);
    if (!key) throw new BadRequestError('Discovery key is unavailable');
    const results = await searchApolloPeople(key, query);
    const existing = await prisma.prospectingCandidate.count({ where: { tenantId: req.context.tenantId, campaignId: campaign.id } });
    sendSuccess(res, { query, results, capacityLeft: Math.max(0, campaign.maxCandidates - existing), costCredits: 0,
      previewToken: signDiscovery(req.context.tenantId, req.employee!.id, campaign.id, query, results) });
  } catch (error) { next(error); }
});
router.post('/campaigns/:id/discovery/confirm', requirePermission(PERMISSIONS.AUTOMATION_RUN), requirePermission(PERMISSIONS.LEADS_IMPORT), async (req, res, next) => {
  try {
    const campaign = await campaignFor(req);
    const query = allowedQuery(campaign, req.body.query);
    const people = discoveredSchema.safeParse(req.body.results);
    const key = id.safeParse(req.body.idempotencyKey);
    if (!people.success || !key.success || typeof req.body.previewToken !== 'string') throw new BadRequestError('Valid discovery preview and request key required');
    const results = people.data as DiscoveredPerson[];
    verifyDiscovery(req.body.previewToken, req.context.tenantId, req.employee!.id, campaign.id, query, results);
    if (!results.length) throw new BadRequestError('No prospects to import');
    const tenantId = req.context.tenantId;
    const hash = createHash('sha256').update(JSON.stringify({ query, results })).digest('hex');
    const prior = await prisma.prospectingRun.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: key.data } } });
    if (prior) {
      if (prior.campaignId !== campaign.id || prior.fileHash !== hash) throw new ConflictError('Request key already used');
      sendSuccess(res, prior); return;
    }
    const run = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "ProspectingCampaign" WHERE id = ${campaign.id} AND "tenantId" = ${tenantId} AND status = 'DRAFT' FOR UPDATE`;
      if (!locked.length) throw new ConflictError('Campaign is no longer active');
      const used = await tx.prospectingCandidate.count({ where: { tenantId, campaignId: campaign.id } });
      if (used + results.length > campaign.maxCandidates) throw new ConflictError('Discovery exceeds campaign candidate limit');
      const created = await tx.prospectingRun.create({ data: { tenantId, campaignId: campaign.id, actorEmployeeId: req.employee!.id,
        sourceType: 'APOLLO_PEOPLE', fileHash: hash, idempotencyKey: key.data, acceptedCount: 0 } });
      const exclusions = criteriaValue(campaign, 'exclusions');
      const candidates = results.filter(person => !exclusions.some(value => `${person.firstName} ${person.lastName} ${person.company}`.toLowerCase().includes(value))).map(person => ({
        tenantId, campaignId: campaign.id, runId: created.id, sourceRecordKey: `apollo:${person.id}`, name: `${person.firstName} ${person.lastName}`,
        company: person.company, reason: `People Search: ${person.title || 'role unspecified'} in ${person.region}. Contact details not supplied.`,
        status: 'PENDING', proposedFields: { firstName: person.firstName, lastName: person.lastName, companyName: person.company,
          location: person.region, industry: person.industry || null, jobTitle: person.title || null, website: person.website || null } }));
      const inserted = await tx.prospectingCandidate.createMany({ data: candidates, skipDuplicates: true });
      return tx.prospectingRun.update({ where: { id: created.id }, data: { acceptedCount: inserted.count, rejectedCount: results.length - inserted.count } });
    });
    await auditService.logWithContext(req, AuditAction.CREATE, 'prospecting', 'Imported discovered people for review', { entityType: 'ProspectingRun', entityId: run.id });
    sendSuccess(res, run);
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002' && id.safeParse(req.body?.idempotencyKey).success) {
      const prior = await prisma.prospectingRun.findUnique({ where: { tenantId_idempotencyKey: { tenantId: req.context.tenantId, idempotencyKey: req.body.idempotencyKey } } });
      const parsed = discoveredSchema.safeParse(req.body?.results);
      if (prior && parsed.success && prior.campaignId === req.params.id && prior.fileHash === createHash('sha256').update(JSON.stringify({ query: req.body.query, results: parsed.data })).digest('hex')) {
        sendSuccess(res, prior); return;
      }
      return next(new ConflictError('Discovery request was already processed'));
    }
    next(error);
  }
});
router.post('/campaigns/:id/imports/preview', requirePermission(PERMISSIONS.AUTOMATION_RUN), requirePermission(PERMISSIONS.LEADS_IMPORT), csvUpload, async (req, res, next) => {
  try {
    const campaign = await campaignFor(req);
    const parsed = csv(req);
    const evaluated = evaluate(parsed.accepted, campaign);
    const existing = await prisma.prospectingCandidate.count({ where: { campaignId: campaign.id, tenantId: req.context.tenantId } });
    sendSuccess(res, { acceptedCount: evaluated.accepted.length, rejectedCount: parsed.errors.length + evaluated.skipped.length,
      capacityLeft: Math.max(0, campaign.maxCandidates - existing), sample: evaluated.accepted.slice(0, 5), errors: [...parsed.errors, ...evaluated.skipped].slice(0, 20),
      previewToken: signPreview(req.context.tenantId, req.employee!.id, campaign.id, parsed.fileHash), costCredits: 0 });
  } catch (error) { next(error); }
});
router.post('/campaigns/:id/imports', requirePermission(PERMISSIONS.AUTOMATION_RUN), requirePermission(PERMISSIONS.LEADS_IMPORT), csvUpload, async (req, res, next) => {
  try {
    const campaign = await campaignFor(req);
    const key = id.safeParse(req.body.idempotencyKey);
    if (!key.success || typeof req.body.previewToken !== 'string') throw new BadRequestError('Preview and request key required');
    const parsed = csv(req);
    verifyPreview(req.body.previewToken, req.context.tenantId, req.employee!.id, campaign.id, parsed.fileHash);
    const tenantId = req.context.tenantId;
    const existing = await prisma.prospectingRun.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: key.data } } });
    if (existing) {
      if (existing.campaignId !== campaign.id || existing.fileHash !== parsed.fileHash) throw new ConflictError('Request key already used for another import');
      sendSuccess(res, existing); return;
    }
    const evaluated = evaluate(parsed.accepted, campaign);
    if (!evaluated.accepted.length) throw new BadRequestError('No eligible rows to import');
    const run = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "ProspectingCampaign" WHERE id = ${campaign.id} AND "tenantId" = ${tenantId} AND status = 'DRAFT' FOR UPDATE`;
      if (!locked.length) throw new ConflictError('Campaign is no longer active');
      const used = await tx.prospectingCandidate.count({ where: { tenantId, campaignId: campaign.id } });
      if (used + evaluated.accepted.length > campaign.maxCandidates) throw new ConflictError('Import exceeds campaign candidate limit');
      const created = await tx.prospectingRun.create({ data: { tenantId, campaignId: campaign.id, actorEmployeeId: req.employee!.id,
        fileHash: parsed.fileHash, idempotencyKey: key.data, acceptedCount: evaluated.accepted.length, rejectedCount: parsed.errors.length + evaluated.skipped.length } });
      const emails = evaluated.accepted.map(row => row.email.toLowerCase());
      const phones = evaluated.accepted.map(row => row.phone);
      const leads = await tx.lead.findMany({ where: { tenantId, OR: [{ email: { in: emails, mode: 'insensitive' } }, { phone: { in: phones } }] }, select: { id: true, email: true, phone: true } });
      const contacts = await tx.contact.findMany({ where: { tenantId, OR: [{ email: { in: emails, mode: 'insensitive' } }, { officePhone: { in: phones } }, { mobilePhone: { in: phones } }] },
        select: { id: true, email: true, officePhone: true, mobilePhone: true } });
      const clients = await tx.client.findMany({ where: { tenantId, OR: [{ primaryEmail: { in: emails, mode: 'insensitive' } }, { primaryPhone: { in: phones } }] },
        select: { id: true, primaryEmail: true, primaryPhone: true } });
      const candidates = evaluated.accepted.map(row => {
        const match = leads.find(lead => lead.email?.toLowerCase() === row.email.toLowerCase() || lead.phone === row.phone);
        const contact = contacts.find(item => item.email.toLowerCase() === row.email.toLowerCase() || item.officePhone === row.phone || item.mobilePhone === row.phone);
        const client = clients.find(item => item.primaryEmail.toLowerCase() === row.email.toLowerCase() || item.primaryPhone === row.phone);
        const matchType = match ? 'Lead' : contact ? 'Contact' : client ? 'Client' : null;
        const matchId = match?.id || contact?.id || client?.id;
        const sourceRecordKey = createHash('sha256').update(`${row.email.toLowerCase()}:${row.phone}:${row.companyName.toLowerCase()}`).digest('hex');
        return { tenantId, campaignId: campaign.id, runId: created.id, sourceRecordKey, name: `${row.firstName} ${row.lastName}`, company: row.companyName,
          email: row.email, phone: row.phone, reason: `CSV row ${row.row} matched campaign criteria`, status: matchType ? 'DUPLICATE' : 'PENDING', duplicateLeadId: match?.id,
          duplicateEntityType: matchType, duplicateEntityId: matchId,
          proposedFields: { firstName: row.firstName, lastName: row.lastName, companyName: row.companyName, email: row.email, phone: row.phone,
            location: row.region || null, industry: row.industry || null, jobTitle: row.jobTitle || null, website: row.website || null } };
      });
      const inserted = await tx.prospectingCandidate.createMany({ data: candidates, skipDuplicates: true });
      return tx.prospectingRun.update({ where: { id: created.id }, data: { acceptedCount: inserted.count,
        rejectedCount: parsed.errors.length + evaluated.skipped.length + candidates.length - inserted.count } });
    });
    await auditService.logWithContext(req, AuditAction.CREATE, 'prospecting', 'Imported CSV prospects for review', { entityType: 'ProspectingRun', entityId: run.id });
    sendSuccess(res, run);
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002' && id.safeParse(req.body?.idempotencyKey).success) {
      const existing = await prisma.prospectingRun.findUnique({ where: { tenantId_idempotencyKey: { tenantId: req.context.tenantId, idempotencyKey: req.body.idempotencyKey } } });
      if (existing && existing.campaignId === req.params.id && req.file && existing.fileHash === csv(req).fileHash) { sendSuccess(res, existing); return; }
      return next(new ConflictError('Import was already processed or a candidate already exists'));
    }
    next(error);
  }
});
router.get('/campaigns/:id/runs', requirePermission(PERMISSIONS.AUTOMATION_VIEW), async (req, res, next) => {
  try { const campaign = await campaignFor(req, false); sendSuccess(res, await prisma.prospectingRun.findMany({ where: { tenantId: req.context.tenantId, campaignId: campaign.id }, orderBy: { createdAt: 'desc' }, take: 50 })); }
  catch (error) { next(error); }
});
router.get('/campaigns/:id/candidates', requirePermission(PERMISSIONS.AUTOMATION_VIEW), requirePermission(PERMISSIONS.LEADS_VIEW), async (req, res, next) => {
  try {
    const campaign = await campaignFor(req, false);
    const take = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const cursor = typeof req.query.cursor === 'string' ? parseId(req.query.cursor) : undefined;
    if (cursor && !await prisma.prospectingCandidate.findFirst({ where: { id: cursor, tenantId: req.context.tenantId, campaignId: campaign.id }, select: { id: true } })) {
      throw new BadRequestError('Invalid candidate cursor');
    }
    const status = typeof req.query.status === 'string' && ['PENDING', 'APPROVED', 'REJECTED', 'DUPLICATE'].includes(req.query.status) ? req.query.status : undefined;
    const rows = await prisma.prospectingCandidate.findMany({ where: { tenantId: req.context.tenantId, campaignId: campaign.id, ...(status ? { status } : {}) },
      orderBy: { id: 'asc' }, take: take + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    sendSuccess(res, { candidates: rows.slice(0, take), nextCursor: rows.length > take ? rows[take - 1].id : null });
  } catch (error) { next(error); }
});
router.post('/campaigns/:id/candidates/batch-review', requirePermission(PERMISSIONS.LEADS_IMPORT), async (req, res, next) => {
  try {
    const campaign = await campaignFor(req);
    const parsed = z.object({ candidateIds: z.array(id).min(1).max(50), status: z.enum(['APPROVED', 'REJECTED', 'DUPLICATE']) }).strict().safeParse(req.body);
    if (!parsed.success || new Set(parsed.data.candidateIds).size !== parsed.data.candidateIds.length) throw new BadRequestError('Select 1 to 50 distinct candidates and a review status');
    const results = [];
    for (const candidateId of parsed.data.candidateIds) {
      const updated = await prisma.prospectingCandidate.updateMany({ where: { id: candidateId, tenantId: req.context.tenantId, campaignId: campaign.id, status: 'PENDING' },
        data: { status: parsed.data.status, reviewedById: req.employee!.id, reviewedAt: new Date() } });
      results.push({ candidateId, reviewed: updated.count === 1 });
      if (updated.count === 1) await auditService.logWithContext(req, AuditAction.STATUS_CHANGE, 'prospecting', 'Reviewed prospecting candidate',
        { entityType: 'ProspectingCandidate', entityId: candidateId, newValues: { status: parsed.data.status } });
    }
    sendSuccess(res, { results });
  } catch (error) { next(error); }
});
router.post('/campaigns/:id/candidates/:candidateId/reopen', requirePermission(PERMISSIONS.AUTOMATION_UPDATE), requirePermission(PERMISSIONS.LEADS_IMPORT), async (req, res, next) => {
  try {
    const campaign = await campaignFor(req);
    const candidateId = parseId(req.params.candidateId);
    const parsed = z.object({ reason: z.string().trim().min(10).max(500) }).strict().safeParse(req.body);
    if (!parsed.success) throw new BadRequestError('Give a reason of at least 10 characters');
    const role = req.employee?.role;
    if (!role?.isSystemRole || !['Owner', 'Admin'].includes(role.name)) throw new ConflictError('Only a workspace owner or admin can reopen a review');
    const updated = await prisma.prospectingCandidate.updateMany({ where: { id: candidateId, tenantId: req.context.tenantId, campaignId: campaign.id,
      status: { in: ['REJECTED', 'DUPLICATE'] }, createdLeadId: null }, data: { status: 'PENDING', reviewedById: null, reviewedAt: null, duplicateLeadId: null, duplicateEntityType: null, duplicateEntityId: null } });
    if (updated.count !== 1) throw new ConflictError('Candidate cannot be reopened');
    await auditService.logWithContext(req, AuditAction.STATUS_CHANGE, 'prospecting', 'Reopened prospect review',
      { entityType: 'ProspectingCandidate', entityId: candidateId, newValues: { status: 'PENDING', reason: parsed.data.reason } });
    sendSuccess(res, { candidateId, status: 'PENDING' });
  } catch (error) { next(error); }
});
router.patch('/campaigns/:id/candidates/:candidateId/contact-details', requirePermission(PERMISSIONS.LEADS_IMPORT), requirePermission(PERMISSIONS.LEADS_VIEW), async (req, res, next) => {
  try {
    const campaign = await campaignFor(req);
    const candidateId = parseId(req.params.candidateId);
    const tenantId = req.context.tenantId;
    const parsed = z.object({ email: z.string().trim().email().max(255), phone: z.string().trim().min(7).max(40) }).strict().safeParse(req.body);
    if (!parsed.success) throw new BadRequestError('Enter a valid contact email and phone');
    const candidate = await prisma.prospectingCandidate.findFirst({ where: { id: candidateId, tenantId, campaignId: campaign.id, status: 'APPROVED', createdLeadId: null }, include: { run: true } });
    if (!candidate || candidate.run?.sourceType !== 'APOLLO_PEOPLE') throw new NotFoundError('Approved discovered person not found');
    const fields = { ...(candidate.proposedFields as object), email: parsed.data.email, phone: parsed.data.phone };
    if (!CreateLeadSchema.safeParse({ ...fields, leadType: 'Outbound', leadOwnerType: 'COMPANY', status: 'NEW', temperature: 'COLD' }).success) throw new BadRequestError('Contact details do not meet CRM lead rules');
    const duplicate = await duplicateDetectionService.findDuplicates(tenantId, parsed.data);
    if (duplicate.hasDuplicates) throw new ConflictError('A matching CRM lead exists');
    const [contact, client] = await Promise.all([
      prisma.contact.findFirst({ where: { tenantId, OR: [{ email: { equals: parsed.data.email, mode: 'insensitive' } }, { officePhone: parsed.data.phone }, { mobilePhone: parsed.data.phone }] }, select: { id: true } }),
      prisma.client.findFirst({ where: { tenantId, OR: [{ primaryEmail: { equals: parsed.data.email, mode: 'insensitive' } }, { primaryPhone: parsed.data.phone }] }, select: { id: true } }),
    ]);
    if (contact || client) throw new ConflictError('A matching CRM contact or client exists');
    const changed = await prisma.prospectingCandidate.updateMany({ where: { id: candidateId, tenantId, campaignId: campaign.id, status: 'APPROVED', createdLeadId: null },
      data: { email: parsed.data.email, phone: parsed.data.phone, proposedFields: fields } });
    if (!changed.count) throw new ConflictError('Candidate changed while saving contact details');
    await auditService.logWithContext(req, AuditAction.UPDATE, 'prospecting', 'Completed discovered person contact details', { entityType: 'ProspectingCandidate', entityId: candidateId });
    sendSuccess(res, { candidateId, readyForLead: true });
  } catch (error) { next(error); }
});
router.post('/campaigns/:id/candidates/:candidateId/create-lead', requirePermission(PERMISSIONS.LEADS_CREATE), requirePermission(PERMISSIONS.LEADS_IMPORT), async (req, res, next) => {
  try {
    const campaign = await campaignFor(req);
    const candidateId = parseId(req.params.candidateId);
    const tenantId = req.context.tenantId;
    const candidate = await prisma.prospectingCandidate.findFirst({ where: { id: candidateId, campaignId: campaign.id, tenantId } });
    if (!candidate) throw new NotFoundError('Candidate not found');
    if (candidate.createdLeadId) { sendSuccess(res, { leadId: candidate.createdLeadId, alreadyCreated: true }); return; }
    if (candidate.status !== 'APPROVED') throw new ConflictError('Approve this candidate before creating a lead');
    const input = CreateLeadSchema.safeParse({ ...(candidate.proposedFields as object), leadType: 'Outbound', leadCampaignUTM: campaign.name,
      leadSourceUTM: 'Prospecting CSV', leadOwnerType: 'COMPANY', status: 'NEW', temperature: 'COLD' });
    if (!input.success) throw new BadRequestError(`Candidate needs valid lead details: ${input.error.issues.map(issue => issue.path.join('.')).join(', ')}`);
    const duplicate = await duplicateDetectionService.findDuplicates(tenantId, { email: candidate.email, phone: candidate.phone });
    if (duplicate.hasDuplicates) throw new ConflictError('A matching CRM lead exists; review it before continuing');
    const [contact, client] = await Promise.all([
      prisma.contact.findFirst({ where: { tenantId, OR: [{ email: { equals: candidate.email!, mode: 'insensitive' } }, { officePhone: candidate.phone }, { mobilePhone: candidate.phone }] }, select: { id: true } }),
      prisma.client.findFirst({ where: { tenantId, OR: [{ primaryEmail: { equals: candidate.email!, mode: 'insensitive' } }, { primaryPhone: candidate.phone! }] }, select: { id: true } }),
    ]);
    if (contact || client) throw new ConflictError('A matching CRM contact or client exists; review it before continuing');
    const lead = await leadsManager.createLead(req, tenantId, input.data, req.employee!.id, { onCreated: async (tx: Prisma.TransactionClient, created: { id: string }) => {
      const email = candidate.email!.trim().toLowerCase();
      const phone = (candidate.phone || '').replace(/\D/g, '').slice(-10);
      const lockKeys = [`email:${email}`, ...(phone ? [`phone:${phone}`] : [])].sort();
      for (const lockKey of lockKeys) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}), hashtext(${lockKey}))::text`;
      const active = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "ProspectingCampaign" WHERE id = ${campaign.id} AND "tenantId" = ${tenantId} AND status = 'DRAFT' FOR UPDATE`;
      if (!active.length) throw new ConflictError('Campaign is no longer active');
      const matches = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Lead" WHERE "tenantId" = ${tenantId} AND id <> ${created.id}
        AND (lower(trim(email)) = ${email} OR right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 10) = ${phone}) LIMIT 1`;
      if (matches.length) throw new ConflictError('A matching CRM lead was created while this request was processing');
      const [currentContact, currentClient] = await Promise.all([
        tx.contact.findFirst({ where: { tenantId, OR: [{ email: { equals: candidate.email!, mode: 'insensitive' } }, { officePhone: candidate.phone }, { mobilePhone: candidate.phone }] }, select: { id: true } }),
        tx.client.findFirst({ where: { tenantId, OR: [{ primaryEmail: { equals: candidate.email!, mode: 'insensitive' } }, { primaryPhone: candidate.phone! }] }, select: { id: true } }),
      ]);
      if (currentContact || currentClient) throw new ConflictError('A matching CRM contact or client exists');
      const claimed = await tx.prospectingCandidate.updateMany({ where: { id: candidateId, campaignId: campaign.id, tenantId, status: 'APPROVED', createdLeadId: null },
        data: { createdLeadId: created.id, createdById: req.employee!.id, leadCreatedAt: new Date() } });
      if (claimed.count !== 1) throw new ConflictError('This candidate already created a lead');
    } });
    await auditService.logWithContext(req, AuditAction.CREATE, 'prospecting', 'Created CRM lead from reviewed prospect', { entityType: 'Lead', entityId: lead.id });
    sendSuccess(res, { leadId: lead.id, alreadyCreated: false });
  } catch (error) {
    if (error instanceof DuplicateLeadError) return next(new ConflictError('A matching CRM lead exists; review it before continuing'));
    next(error);
  }
});
export default router;

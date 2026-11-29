import { randomUUID } from 'crypto';
import { Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { PERMISSIONS } from '../../common/constants/permissions';
import { projectsService } from '../projects/projects.service';
import { meetingsService } from '../meetings/meetings.service';
import { createCalendarEventSchema } from '../calendar/calendar.validators';
import { CopilotResponse } from './copilot-intelligence.service';
import { CopilotAccess } from './copilot-permission.guard';
import { authorizeCopilotAction } from './copilot-action-registry';
import { copilotSessionService } from './copilot-session.service';

type Kind = 'deal' | 'stage' | 'meeting';
type Draft = {
    kind: 'sales_workflow';
    workflow: Kind;
    nonce: string;
    createdAt: number;
    index: number;
    values: Record<string, string>;
    labels: Record<string, string>;
};

const FIELDS: Record<Kind, string[]> = {
    deal: ['name', 'account', 'contact', 'value', 'owner', 'closeDate'],
    stage: ['lostReason'],
    meeting: ['title', 'deal', 'start', 'end', 'timezone', 'attendees'],
};
const QUESTIONS: Record<string, string> = {
    name: 'What is the deal name?',
    account: 'Which account owns this deal? Enter its exact name or ID.',
    contact: 'Which contact is the decision maker? Enter an email or ID from that account.',
    value: 'What is the deal value? Enter a positive amount.',
    owner: 'Who owns this deal? Enter **me**, an active employee email, or ID.',
    closeDate: 'What is the expected close date? Enter YYYY-MM-DD.',
    lostReason: 'Why was the deal lost?',
    title: 'What is the meeting title?',
    deal: 'Which deal is this meeting for? Enter its ID.',
    start: 'When does it start? Enter an ISO time with offset, such as 2026-12-01T14:00:00-05:00.',
    end: 'When does it end? Enter an ISO time with offset.',
    timezone: 'What IANA timezone should the invitation show, such as America/Toronto?',
    attendees: 'Who should attend? Enter active employee emails or IDs separated by commas, or **me**.',
};
const STAGES = ['Qualification', 'Demo Scheduled', 'Demo Completed', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'] as const;
const UUID = z.string().uuid();
const YES = /^(yes|confirm|create|book|move)$/i;
const NO = /^(no|cancel|stop)$/i;

function reply(answer: string): CopilotResponse {
    return { answer, suggestedActions: [], suggestedFollowUps: [] };
}

class CopilotSalesWorkflowService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const draft = state.pendingAction as unknown as Draft | undefined;
        if (draft?.kind === 'sales_workflow') {
            this.requireAction(access, draft.workflow);
            if (Date.now() - draft.createdAt > 15 * 60 * 1000) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That draft expired. Nothing was changed.');
            }
            if (NO.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('Cancelled. Nothing was changed.');
            }
            if (draft.index >= FIELDS[draft.workflow].length) {
                if (!YES.test(message.trim())) return reply(`${this.preview(draft)}\n\nReply **yes** to confirm or **cancel** to stop.`);
                return this.confirm(req, access, draft);
            }
            return this.collect(req, access, draft, message.trim());
        }

        if (/^(?:please\s+)?(?:create|add|new)\s+(?:a\s+)?deal$/i.test(message.trim())) {
            access.require('projects', 'create');
            const next = this.newDraft('deal');
            await copilotSessionService.setState(tenantId, employeeId, { pendingAction: next as unknown as Record<string, unknown> });
            return reply(QUESTIONS.name);
        }
        if (/^(?:please\s+)?(?:book|schedule|create)\s+(?:a\s+)?meeting$/i.test(message.trim())) {
            access.require('meetings', 'create');
            const next = this.newDraft('meeting');
            await copilotSessionService.setState(tenantId, employeeId, { pendingAction: next as unknown as Record<string, unknown> });
            return reply(QUESTIONS.title);
        }
        const stageIntent = message.trim().match(/^(?:please\s+)?(?:move|set|update)\s+deal\s+([0-9a-f-]+)\s+(?:to|stage to)\s+(.+)$/i);
        if (!stageIntent) return null;
        access.require('projects', 'view');
        access.require('projects', 'update');
        if (!UUID.safeParse(stageIntent[1]).success) return reply('Enter the deal ID as a UUID.');
        const stage = STAGES.find((candidate) => candidate.toLowerCase() === stageIntent[2].trim().toLowerCase());
        if (!stage) return reply(`Choose a stage: ${STAGES.join(', ')}.`);
        const deal = await this.findDeal(access, stageIntent[1]);
        if (!deal) return reply('That deal is not available to you.');
        if (stage === 'Demo Scheduled' && !await this.hasBookedDealMeeting(tenantId, deal.id)) {
            return reply('Book a meeting for this deal first, then move it to Demo Scheduled.');
        }
        const next = this.newDraft('stage');
        next.values.id = deal.id;
        next.values.stage = stage;
        next.labels.name = deal.name;
        next.labels.oldStage = deal.dealStatus || 'Qualification';
        if (stage === 'Lost') {
            await copilotSessionService.setState(tenantId, employeeId, { pendingAction: next as unknown as Record<string, unknown> });
            return reply(QUESTIONS.lostReason);
        }
        next.index = FIELDS.stage.length;
        await copilotSessionService.setState(tenantId, employeeId, { pendingAction: next as unknown as Record<string, unknown> });
        return reply(`${this.preview(next)}\n\nReply **yes** to confirm or **cancel** to stop.`);
    }

    private newDraft(workflow: Kind): Draft {
        return { kind: 'sales_workflow', workflow, nonce: randomUUID(), createdAt: Date.now(), index: 0, values: {}, labels: {} };
    }

    private requireAction(access: CopilotAccess, workflow: Kind): void {
        if (workflow === 'deal') access.require('projects', 'create');
        if (workflow === 'stage') access.require('projects', 'update');
        if (workflow === 'meeting') access.require('meetings', 'create');
    }

    private async findDeal(access: CopilotAccess, id: string) {
        access.require('projects', 'view');
        return prisma.project.findFirst({
            where: mergeWhereWithAccess({ tenantId: access.tenantId, id, deletedAt: null }, access.projectWhere()),
            select: { id: true, name: true, dealStatus: true, clientId: true, contactId: true, salesRepId: true, dealOwnerId: true, contractValue: true, expectedDealValue: true, dealValue: true },
        });
    }

    private async findAccount(access: CopilotAccess, input: string) {
        access.require('clients', 'view');
        return prisma.client.findMany({
            where: mergeWhereWithAccess({ tenantId: access.tenantId, OR: [{ id: input }, { clientName: { equals: input, mode: 'insensitive' as const } }] }, access.clientWhere()),
            select: { id: true, clientName: true }, take: 2,
        });
    }

    private async employee(access: CopilotAccess, input: string, actorId: string) {
        if (input.toLowerCase() !== 'me') access.requirePermission(PERMISSIONS.USERS_VIEW, 'users');
        return prisma.employee.findMany({
            where: { tenantId: access.tenantId, isActive: true, ...(input.toLowerCase() === 'me' ? { id: actorId } : {
                OR: [{ id: input }, { user: { email: { equals: input, mode: 'insensitive' } } }],
            }) },
            select: { id: true, user: { select: { firstName: true, lastName: true } } }, take: 2,
        });
    }

    private async collect(req: Request, access: CopilotAccess, draft: Draft, answer: string): Promise<CopilotResponse> {
        const field = FIELDS[draft.workflow][draft.index];
        if (!answer) return reply(QUESTIONS[field]);
        if (field === 'name' || field === 'title') {
            if (answer.length > 255) return reply('Please keep the title under 256 characters.');
            draft.values[field] = answer;
        } else if (field === 'account') {
            const matches = await this.findAccount(access, answer);
            if (matches.length !== 1) return reply(matches.length ? 'More than one account matches. Enter its ID.' : 'No accessible account matches. Enter an exact account name or ID.');
            draft.values.clientId = matches[0].id;
            draft.labels.account = matches[0].clientName;
        } else if (field === 'contact') {
            access.require('contacts', 'view');
            const matches = await prisma.contact.findMany({
                where: mergeWhereWithAccess({ tenantId: access.tenantId, companyId: draft.values.clientId, OR: [{ id: answer }, { email: { equals: answer, mode: 'insensitive' as const } }] }, access.contactWhere()),
                select: { id: true, contactName: true }, take: 2,
            });
            if (matches.length !== 1) return reply(matches.length ? 'More than one contact matches. Enter its ID.' : 'No accessible contact in that account matches. Enter its email or ID.');
            draft.values.contactId = matches[0].id;
            draft.labels.contact = matches[0].contactName;
        } else if (field === 'value') {
            const amount = Number(answer.replace(/[$,\s]/g, ''));
            if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) return reply('Enter a positive deal amount, up to 1 billion.');
            draft.values.dealValue = String(amount);
        } else if (field === 'owner') {
            const matches = await this.employee(access, answer, req.employee!.id);
            if (matches.length !== 1) return reply(matches.length ? 'More than one employee matches. Enter an exact ID.' : 'No active employee matches. Enter an email or ID.');
            draft.values.dealOwnerId = matches[0].id;
            draft.labels.owner = `${matches[0].user.firstName} ${matches[0].user.lastName}`.trim();
        } else if (field === 'closeDate') {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(answer) || !Number.isFinite(Date.parse(`${answer}T00:00:00Z`)) || `${new Date(`${answer}T00:00:00Z`).toISOString().slice(0, 10)}` !== answer) return reply('Enter a valid close date as YYYY-MM-DD.');
            if (Date.parse(`${answer}T23:59:59Z`) < Date.now()) return reply('The close date must not be in the past.');
            draft.values.expectedClosureDate = `${answer}T12:00:00.000Z`;
        } else if (field === 'lostReason') {
            if (answer.length > 2000) return reply('Please keep the reason under 2,001 characters.');
            draft.values.lostReason = answer;
        } else if (field === 'deal') {
            if (!UUID.safeParse(answer).success) return reply('Enter a deal UUID.');
            const deal = await this.findDeal(access, answer);
            if (!deal?.clientId) return reply('That accessible deal has no account, so it cannot be used for this meeting.');
            draft.values.dealId = deal.id;
            draft.values.clientId = deal.clientId;
            draft.labels.deal = deal.name;
        } else if (field === 'start' || field === 'end') {
            const parsed = z.string().datetime({ offset: true }).safeParse(answer);
            if (!parsed.success) return reply('Enter an ISO date and time with an explicit UTC offset.');
            const normalized = new Date(answer).toISOString();
            if (field === 'start' && Date.parse(normalized) <= Date.now()) return reply('The meeting must start in the future.');
            if (field === 'end' && Date.parse(normalized) <= Date.parse(draft.values.startTime)) return reply('The end time must be after the start time.');
            draft.values[field === 'start' ? 'startTime' : 'endTime'] = normalized;
        } else if (field === 'timezone') {
            try { new Intl.DateTimeFormat('en', { timeZone: answer }); } catch { return reply('Enter a valid IANA timezone, such as America/Toronto.'); }
            draft.values.timezone = answer;
        } else if (field === 'attendees') {
            const input = answer.split(',').map((item) => item.trim()).filter(Boolean);
            if (!input.length || input.length > 20) return reply('Enter between 1 and 20 employee emails or IDs.');
            const ids: string[] = [];
            const labels: string[] = [];
            for (const item of input) {
                const matches = await this.employee(access, item, req.employee!.id);
                if (matches.length !== 1) return reply(`Could not identify one active employee for **${item}**.`);
                ids.push(matches[0].id);
                labels.push(`${matches[0].user.firstName} ${matches[0].user.lastName}`.trim());
            }
            draft.values.attendeeIds = [...new Set(ids)].join(',');
            draft.labels.attendees = labels.join(', ');
        }
        draft.index++;
        await copilotSessionService.setState(access.tenantId, req.employee!.id, { pendingAction: draft as unknown as Record<string, unknown> });
        return draft.index < FIELDS[draft.workflow].length
            ? reply(QUESTIONS[FIELDS[draft.workflow][draft.index]])
            : reply(`${this.preview(draft)}\n\nReply **yes** to confirm or **cancel** to stop.`);
    }

    private async confirm(req: Request, access: CopilotAccess, draft: Draft): Promise<CopilotResponse> {
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        this.requireAction(access, draft.workflow);
        if (draft.workflow === 'deal') {
            access.require('clients', 'view');
            access.require('contacts', 'view');
            const account = await prisma.client.findFirst({ where: mergeWhereWithAccess({ tenantId, id: draft.values.clientId }, access.clientWhere()), select: { id: true } });
            const contact = await prisma.contact.findFirst({ where: mergeWhereWithAccess({ tenantId, id: draft.values.contactId, companyId: draft.values.clientId }, access.contactWhere()), select: { id: true } });
            if (!account || !contact) return reply('The account or contact is no longer accessible. Cancel and start again.');
            if (draft.values.dealOwnerId !== employeeId) access.requirePermission(PERMISSIONS.USERS_VIEW, 'users');
            const owner = await prisma.employee.findFirst({ where: { tenantId, id: draft.values.dealOwnerId, isActive: true }, select: { id: true } });
            if (!owner) return reply('The deal owner is no longer active. Cancel and start again.');
            if (Date.parse(draft.values.expectedClosureDate) < Date.now() - 24 * 60 * 60 * 1000) return reply('The close date has passed. Cancel and start again.');
            const input = authorizeCopilotAction(access, 'deal.create', {
                name: draft.values.name, clientId: draft.values.clientId, contactId: draft.values.contactId,
                dealValue: Number(draft.values.dealValue), dealOwnerId: draft.values.dealOwnerId,
                expectedClosureDate: draft.values.expectedClosureDate,
            }) as Record<string, unknown>;
            if (!await copilotSessionService.consumePendingAction(tenantId, employeeId, draft.kind, draft.nonce)) return reply('This action was already processed or expired.');
            const deal = await projectsService.createDeal(tenantId, input, req.employee!.userId);
            return reply(`Created deal **${draft.values.name}**. [Open deal](/deals/${deal.id})`);
        }
        if (draft.workflow === 'stage') {
            const deal = await this.findDeal(access, draft.values.id);
            if (!deal) return reply('That deal is no longer available. Cancel and search again.');
            if ((deal.dealStatus || 'Qualification') !== draft.labels.oldStage) return reply('The deal stage changed while you were reviewing it. Cancel and search again.');
            if (draft.values.stage === 'Demo Scheduled' && !await this.hasBookedDealMeeting(tenantId, deal.id)) return reply('The deal meeting is no longer scheduled. Book a meeting before moving this stage.');
            if (draft.values.stage === 'Won' && Number(deal.dealValue || deal.expectedDealValue || deal.contractValue || 0) <= 0) return reply('Won deals require a positive value. Update the deal first.');
            const input = authorizeCopilotAction(access, 'deal.stage', { id: deal.id, stage: draft.values.stage, ...(draft.values.lostReason ? { lostReason: draft.values.lostReason } : {}) }) as { stage: string; lostReason?: string };
            if (!await copilotSessionService.consumePendingAction(tenantId, employeeId, draft.kind, draft.nonce)) return reply('This action was already processed or expired.');
            await projectsService.moveDealStage(deal.id, tenantId, input.stage, input.lostReason ? { lostReason: input.lostReason } : {}, req.employee!.userId);
            return reply(`Moved **${deal.name}** to **${input.stage}**. [Open deal](/deals/${deal.id})`);
        }
        const deal = await this.findDeal(access, draft.values.dealId);
        if (!deal || deal.clientId !== draft.values.clientId) return reply('That deal is no longer accessible. Cancel and start again.');
        const attendeeIds = draft.values.attendeeIds.split(',');
        const activeAttendees = await prisma.employee.count({ where: { tenantId, id: { in: attendeeIds }, isActive: true } });
        if (activeAttendees !== attendeeIds.length) return reply('An attendee is no longer active. Cancel and start again.');
        if (attendeeIds.some((id) => id !== employeeId)) access.requirePermission(PERMISSIONS.USERS_VIEW, 'users');
        if (Date.parse(draft.values.startTime) <= Date.now()) return reply('The meeting start time has passed. Cancel and start again.');
        if (await this.hasConflict(tenantId, employeeId, attendeeIds, draft.values.startTime, draft.values.endTime)) return reply('An attendee is already busy at that time. Change the time in the calendar and try again.');
        const input = authorizeCopilotAction(access, 'meeting.create', {
            title: draft.values.title, startTime: draft.values.startTime, endTime: draft.values.endTime,
            timezone: draft.values.timezone, clientId: deal.clientId,
            referenceDoctype: 'Deal', referenceDocname: deal.id, attendeeIds,
        });
        const data = createCalendarEventSchema.shape.body.parse(input);
        if (!await copilotSessionService.consumePendingAction(tenantId, employeeId, draft.kind, draft.nonce)) return reply('This action was already processed or expired.');
        const meeting = await meetingsService.create(tenantId, data, employeeId);
        return reply(`Booked **${draft.values.title}**. [Open calendar](/calendar?event=${meeting.id})`);
    }

    private async hasConflict(tenantId: string, employeeId: string, attendeeIds: string[], start: string, end: string): Promise<boolean> {
        return Boolean(await prisma.calendarEvent.findFirst({
            where: {
                tenantId, status: 'SCHEDULED', startTime: { lt: new Date(end) }, endTime: { gt: new Date(start) },
                OR: [{ createdById: { in: [employeeId, ...attendeeIds] } }, { attendees: { some: { employeeId: { in: [employeeId, ...attendeeIds] } } } }],
            },
            select: { id: true },
        }));
    }

    private async hasBookedDealMeeting(tenantId: string, dealId: string): Promise<boolean> {
        return Boolean(await prisma.calendarEvent.findFirst({
            where: { tenantId, eventType: 'MEETING', status: 'SCHEDULED', startTime: { gt: new Date() }, referenceDoctype: 'Deal', referenceDocname: dealId },
            select: { id: true },
        }));
    }

    private preview(draft: Draft): string {
        if (draft.workflow === 'deal') return `Review deal:\n- Name: ${draft.values.name}\n- Account: ${draft.labels.account}\n- Contact: ${draft.labels.contact}\n- Value: ${draft.values.dealValue}\n- Owner: ${draft.labels.owner}\n- Close date: ${draft.values.expectedClosureDate.slice(0, 10)}`;
        if (draft.workflow === 'stage') {
            const effects: Record<string, string> = {
                'Demo Scheduled': 'The existing deal automation will reuse the booked meeting and prepare demo follow-up tasks.',
                'Demo Completed': 'The existing deal automation may create a proposal follow-up task.',
                'Proposal Sent': 'The existing deal automation creates a follow-up task; it does not email a proposal.',
                Won: 'The existing deal automation marks the account active, converts a linked lead, and may start downstream billing or onboarding workflows.',
                Lost: 'The existing deal automation closes the deal, updates a linked lead, and may schedule a future follow-up.',
            };
            return `Review stage change for **${draft.labels.name}**:\n- From: ${draft.labels.oldStage}\n- To: ${draft.values.stage}${draft.values.lostReason ? `\n- Lost reason: ${draft.values.lostReason}` : ''}${effects[draft.values.stage] ? `\n\n${effects[draft.values.stage]}` : ''}`;
        }
        return `Review meeting:\n- Title: ${draft.values.title}\n- Deal: ${draft.labels.deal}\n- Start: ${draft.values.startTime}\n- End: ${draft.values.endTime}\n- Timezone: ${draft.values.timezone}\n- Attendees: ${draft.labels.attendees}`;
    }
}

export const copilotSalesWorkflowService = new CopilotSalesWorkflowService();

import { z } from "zod";
import {
  CreateLeadSchema,
  ImportLeadSchema,
  UpdateLeadSchema,
  LeadQuerySchema,
  LeadPipelineQuerySchema,
  LeadIdParamsSchema,
  ConvertLeadSchema,
  BulkAssignLeadsSchema,
  BulkUpdateLeadStatusSchema,
} from "@contracts/lead";
import { LeadStatusSchema } from "@contracts/enums";

export const createLeadSchema = z.object({
  body: CreateLeadSchema.extend({
    skipDuplicateCheck: z.boolean().optional(),
  }),
});

export const updateLeadSchema = z.object({
  body: UpdateLeadSchema,
});

export const leadQuerySchema = z.object({
  query: LeadQuerySchema,
});

export const leadIdSchema = z.object({
  params: LeadIdParamsSchema,
});

export const leadActivitiesQuerySchema = z.object({
  query: z.object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
  }),
});

export const leadStatusUpdateSchema = z.object({
  body: z.object({
    status: LeadStatusSchema,
    closureReason: z.string().trim().min(1).max(1000).optional(),
    duplicateOfLeadId: z.string().uuid().optional(),
    reactivateAt: z.string().datetime().optional(),
  }),
});

export const convertLeadSchema = z.object({
  body: ConvertLeadSchema,
});

export const bulkAssignSchema = z.object({
  body: BulkAssignLeadsSchema,
});

export const assignLeadSchema = z.object({
  body: z.object({
    assignedToId: z.string().uuid().nullable(),
  }),
});

export const bulkStatusSchema = z.object({
  body: BulkUpdateLeadStatusSchema,
});

export const pipelineQuerySchema = z.object({
  query: LeadPipelineQuerySchema,
});

export const setEstimationMethodSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    estimationMethod: z.enum(["PHYSICAL_INSPECTION", "AI_ESTIMATION", "BOTH"]),
  }),
});

export const checkDuplicatesSchema = z.object({
  body: z.object({
    phone: z.string().optional().nullable(),
    email: z.string().email().optional().nullable(),
    excludeLeadId: z.string().uuid().optional(),
  }),
});

export const mergeLeadsSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    sourceLeadId: z.string().uuid(),
  }),
});

export const importLeadsSchema = z.object({
  body: z.object({
    leads: z.array(ImportLeadSchema).min(1, 'At least one lead is required').max(1000, 'Imports are limited to 1000 leads at a time'),
  }),
});

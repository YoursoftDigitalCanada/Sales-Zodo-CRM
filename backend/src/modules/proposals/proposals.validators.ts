import {
  CreateProposalSchema,
  ProposalIdParamsSchema,
  ProposalQuerySchema,
  UpdateProposalSchema,
} from '@contracts/proposal';
import { z } from 'zod';

// ============================================================================
// PROPOSALS Validators — shared contracts
// ============================================================================

export const createProposalSchema = CreateProposalSchema.extend({
  leadId: z.string().uuid().nullable().optional(),
  projectId: z.string().uuid().nullable().optional(),
  clientId: z.string().uuid().nullable().optional(),
  contactId: z.string().uuid().nullable().optional(),
});
export const updateProposalSchema = UpdateProposalSchema.extend({
  projectId: z.string().uuid().nullable().optional(),
  clientId: z.string().uuid().nullable().optional(),
  contactId: z.string().uuid().nullable().optional(),
});
export const proposalQuerySchema = ProposalQuerySchema;
export const proposalIdParamSchema = ProposalIdParamsSchema;

import { Request, Response, NextFunction } from 'express';
import { leadsService } from './leads.service';
import { leadsManager } from './leads.manager';
import {
  sendSuccess,
  sendCreated,
  sendNoContent,
  sendPaginated,
} from '../../common/utils/responseFormatter';
import type { CreateLeadDto, UpdateLeadDto } from '@contracts/lead';
import { sanitizeBody } from '../../common/utils/sanitize-body';
import { duplicateDetectionService } from './duplicate-detection.service';
import { DuplicateLeadError } from './leads.service';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { previewLeadImport } from './lead-import-ai.service';

export class LeadsController {
  /**
   * POST /leads
   * Create a new lead
   */
  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const employeeId = req.user!.employeeId!;
      const {
        skipDuplicateCheck = false,
        ...data
      } = sanitizeBody<CreateLeadDto & { skipDuplicateCheck?: boolean }>(req.body);

      const lead = await leadsManager.createLead(
        req, tenantId, data as CreateLeadDto, employeeId,
        { skipDuplicateCheck }
      );

      sendCreated(res, lead, 'Lead created successfully');
    } catch (error) {
      if (error instanceof DuplicateLeadError) {
        res.status(409).json({
          success: false,
          message: error.message,
          error: 'DUPLICATE_LEAD_DETECTED',
          duplicates: error.duplicates,
        });
        return;
      }
      next(error);
    }
  }

  /**
   * GET /leads
   * Get leads with filters and pagination
   */
  async getMany(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const query = req.query as any;

      const result = await leadsService.getMany(tenantId, query, req.dataAccess);

      sendSuccess(res, result.data, undefined, 200, result.meta);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /leads/pipeline
   * Get leads grouped by status (pipeline view)
   */
  async getPipeline(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { assignedToId, leadSourceId, temperature } = req.query as any;

      const pipeline = await leadsService.getPipeline(tenantId, {
        assignedToId,
        leadSourceId,
        temperature,
      }, req.dataAccess);

      sendSuccess(res, pipeline);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /leads/statistics
   * Get lead statistics
   */
  async getStatistics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { startDate, endDate } = req.query as any;

      const statistics = await leadsService.getStatistics(
        tenantId,
        startDate ? new Date(startDate) : undefined,
        endDate ? new Date(endDate) : undefined,
        req.dataAccess,
      );

      sendSuccess(res, statistics);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /leads/:id
   * Get lead by ID
   */
  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { id } = req.params;

      const lead = await leadsService.getById(id, tenantId);

      sendSuccess(res, lead);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /leads/:id/activities
   * Get lead activities
   */
  async getActivities(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { id } = req.params;
      const limit = Number(req.query.limit || 50);

      const activities = await leadsManager.getActivities(tenantId, id, limit);

      sendSuccess(res, activities);
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /leads/:id
   * Update lead
   */
  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const employeeId = req.user!.employeeId!;
      const { id } = req.params;
      const data = sanitizeBody<UpdateLeadDto>(req.body);

      const lead = await leadsManager.updateLead(req, id, tenantId, data as UpdateLeadDto, employeeId);

      sendSuccess(res, lead, 'Lead updated successfully');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /leads/:id/status
   * Update lead status (with optional closure reason for inactive states)
   */
  async updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { id } = req.params;
      const { status, closureReason, duplicateOfLeadId, reactivateAt } = req.body;

      const lead = await leadsManager.updateLeadStatus(req, id, tenantId, status, {
        closureReason,
        duplicateOfLeadId,
        reactivateAt,
      });

      sendSuccess(res, lead, 'Lead status updated');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /leads/:id/estimation-method
   * Set estimation method for a qualified lead
   */
  async setEstimationMethod(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { id } = req.params;
      const { estimationMethod } = req.body;

      const lead = await leadsService.setEstimationMethod(id, tenantId, estimationMethod);

      sendSuccess(res, lead, 'Estimation method set successfully');
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /leads/:id/assign
   * Assign lead to employee
   */
  async assign(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const employeeId = req.user!.employeeId!;
      const { id } = req.params;
      const { assignedToId } = req.body;

      const lead = await leadsManager.assignLead(
        req,
        id,
        tenantId,
        assignedToId,
        employeeId
      );

      sendSuccess(res, lead, 'Lead assigned successfully');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /leads/:id/convert
   * Convert lead to client
   */
  async convert(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { id } = req.params;
      const options = req.body;

      const result = await leadsManager.convertLeadToClient(req, id, tenantId, options);

      sendSuccess(res, result, 'Lead converted to client successfully');
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /leads/:id
   * Delete lead
   */
  async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { id } = req.params;

      await leadsManager.deleteLead(req, id, tenantId);

      sendNoContent(res);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /leads/bulk/assign
   * Bulk assign leads
   */
  async bulkAssign(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const employeeId = req.user!.employeeId!;
      const { leadIds, assignedToId } = req.body;

      const count = await leadsManager.bulkAssignLeads(
        req,
        leadIds,
        tenantId,
        assignedToId,
        employeeId
      );

      sendSuccess(res, { updatedCount: count }, `${count} leads assigned`);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /leads/bulk/status
   * Bulk update lead status
   */
  async bulkUpdateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { leadIds, status } = req.body;

      const count = await leadsManager.bulkUpdateLeadStatus(req, leadIds, tenantId, status);

      sendSuccess(res, { updatedCount: count }, `${count} leads updated`);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /leads/import
   * Import leads
   */
  async previewImport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.file) {
        throw new BadRequestError('Choose a CSV, JSON, XLSX, or PDF file.', 'LEAD_IMPORT_FILE_REQUIRED');
      }
      const preview = await previewLeadImport(req.file);
      sendSuccess(res, preview, 'Lead import preview ready');
    } catch (error) {
      next(error);
    }
  }

  async import(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const employeeId = req.user!.employeeId!;
      const { leads } = req.body;

      const result = await leadsManager.importLeads(req, tenantId, leads, employeeId);

      sendSuccess(res, result, `Imported ${result.imported} leads`);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /leads/export
   * Export leads
   */
  async export(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const query = req.body;

      const data = await leadsManager.exportLeads(req, tenantId, query);

      sendSuccess(res, data);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /leads/check-duplicates
   * Pre-creation duplicate check
   */
  async checkDuplicates(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const { phone, email, excludeLeadId } = req.body;

      const result = await duplicateDetectionService.findDuplicates(
        tenantId,
        { phone, email },
        excludeLeadId,
      );

      sendSuccess(res, result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /leads/:id/merge
   * Merge source lead into target lead
   */
  async merge(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.context.tenantId;
      const targetLeadId = req.params.id;
      const { sourceLeadId } = req.body;

      const result = await duplicateDetectionService.mergeLeads(
        tenantId,
        targetLeadId,
        sourceLeadId,
      );

      sendSuccess(res, result, 'Leads merged successfully');
    } catch (error) {
      next(error);
    }
  }
}

export const leadsController = new LeadsController();

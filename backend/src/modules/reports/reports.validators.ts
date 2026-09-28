import { z } from 'zod';

const validDate = z.string().trim().refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid date');

export const reportQuerySchema = z.object({
  query: z.object({
    dateFrom: validDate.optional(),
    dateTo: validDate.optional(),
    salesRepId: z.string().uuid('Invalid sales representative ID').optional(),
    granularity: z.enum(['week', 'month']).optional(),
    reportType: z.enum(['sales', 'revenue']).optional(),
  }).refine((query) => {
    if (!query.dateFrom || !query.dateTo) return true;
    return new Date(query.dateFrom).getTime() <= new Date(query.dateTo).getTime();
  }, { message: 'dateFrom must be before or equal to dateTo', path: ['dateTo'] }),
});

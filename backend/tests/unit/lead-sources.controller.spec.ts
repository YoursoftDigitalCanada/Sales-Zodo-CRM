jest.mock('../../src/modules/lead-sources/lead-sources.service', () => ({
  leadSourcesService: {
    getMany: jest.fn(),
    getStatsSummary: jest.fn(),
  },
}));

import { Request, Response, NextFunction } from 'express';
import { leadSourcesController } from '../../src/modules/lead-sources/lead-sources.controller';
import { leadSourcesService } from '../../src/modules/lead-sources/lead-sources.service';

describe('lead source database errors', () => {
  const req = { context: { tenantId: 'tenant-a' }, query: {} } as unknown as Request;
  const res = { json: jest.fn() } as unknown as Response;
  const next = jest.fn() as NextFunction;

  beforeEach(() => jest.clearAllMocks());

  it('passes list schema errors to the API error handler instead of showing an empty catalog', async () => {
    const error = { code: 'P2022', message: 'Missing database column' };
    (leadSourcesService.getMany as jest.Mock).mockRejectedValue(error);

    await leadSourcesController.getMany(req, res, next);

    expect(next).toHaveBeenCalledWith(error);
    expect(res.json).not.toHaveBeenCalled();
  });

  it('passes summary schema errors to the API error handler instead of fake zero totals', async () => {
    const error = { code: 'P2022', message: 'Missing database column' };
    (leadSourcesService.getStatsSummary as jest.Mock).mockRejectedValue(error);

    await leadSourcesController.getStatsSummary(req, res, next);

    expect(next).toHaveBeenCalledWith(error);
    expect(res.json).not.toHaveBeenCalled();
  });
});

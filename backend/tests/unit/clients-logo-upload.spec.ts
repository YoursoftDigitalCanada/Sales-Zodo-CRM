const mockUpdate = jest.fn();

jest.mock('../../src/modules/clients/clients.service', () => ({
  clientsService: { update: mockUpdate },
}));

import { clientsController } from '../../src/modules/clients/clients.controller';

describe('clients logo upload', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const makeRes = () => {
    const res: Record<string, jest.Mock> = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
  };

  beforeEach(() => {
    mockUpdate.mockReset();
  });

  it('points clientLogo at the stored file', async () => {
    mockUpdate.mockResolvedValue({ id: 'c1', clientLogo: `/uploads/${tenantId}/client-logos/a.png` });
    const req = { params: { id: 'c1' }, context: { tenantId }, file: { filename: 'a.png' } };
    const next = jest.fn();

    await clientsController.uploadLogo(req as never, makeRes() as never, next);

    expect(next).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith('c1', tenantId, { clientLogo: `/uploads/${tenantId}/client-logos/a.png` });
  });

  it('rejects a request without a file', async () => {
    const req = { params: { id: 'c1' }, context: { tenantId } };
    const next = jest.fn();

    await clientsController.uploadLogo(req as never, makeRes() as never, next);

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'Logo file is required' }));
  });
});

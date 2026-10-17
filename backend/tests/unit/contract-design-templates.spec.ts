const mockTemplate = {
  findMany: jest.fn(),
  count: jest.fn(),
  findFirst: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: { contractTemplate: mockTemplate } }));

import { contractTemplatesService } from '../../src/modules/contracts/contract-templates.service';
import { createContractTemplateSchema, updateContractTemplateSchema, contractTemplateQuerySchema } from '../../src/modules/contracts/contracts.validators';

const design = {
  version: 1,
  theme: { accentColor: '#3388AA', fontFamily: 'times', pageSize: 'LETTER', showLogo: false },
  sections: [{ id: 'one', type: 'PARAGRAPH', body: 'Work description' }],
};

describe('contract template API service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTemplate.findFirst.mockResolvedValue({ id: 'template-1', tenantId: 'tenant-1', design });
    mockTemplate.findMany.mockResolvedValue([{ id: 'template-1', tenantId: 'tenant-1', design }]);
    mockTemplate.count.mockResolvedValue(1);
    mockTemplate.create.mockResolvedValue({ id: 'template-1', tenantId: 'tenant-1', design });
    mockTemplate.update.mockResolvedValue({ id: 'template-1', tenantId: 'tenant-1', design });
    mockTemplate.delete.mockResolvedValue({ id: 'template-1' });
  });

  it('validates names, descriptions, design, and nonempty updates', () => {
    expect(createContractTemplateSchema.safeParse({ name: 'Standard', design }).success).toBe(true);
    expect(createContractTemplateSchema.safeParse({ name: 'Standard', kind: 'CONTRACTOR', design }).success).toBe(true);
    expect(createContractTemplateSchema.safeParse({ name: '<img>', design }).success).toBe(false);
    expect(createContractTemplateSchema.safeParse({ name: 'Standard', design, tenantId: 'other' }).success).toBe(false);
    expect(updateContractTemplateSchema.safeParse({}).success).toBe(false);
    expect(updateContractTemplateSchema.safeParse({ design }).success).toBe(true);
  });

  it('scopes list and lookup to the request tenant', async () => {
    expect(contractTemplateQuerySchema.parse({}).limit).toBe(100);
    const query = contractTemplateQuerySchema.parse({ page: '2', limit: '10', search: 'standard' });
    await contractTemplatesService.list('tenant-1', query);
    expect(mockTemplate.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1' }), skip: 10, take: 10,
    }));
    expect(mockTemplate.count).toHaveBeenCalledWith({ where: expect.objectContaining({ tenantId: 'tenant-1' }) });

    await contractTemplatesService.getById('template-1', 'tenant-1');
    expect(mockTemplate.findFirst).toHaveBeenCalledWith({ where: { id: 'template-1', tenantId: 'tenant-1' } });
    mockTemplate.findFirst.mockResolvedValueOnce(null);
    await expect(contractTemplatesService.getById('template-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('creates under the request tenant and scopes update and delete by compound key', async () => {
    await contractTemplatesService.create('tenant-1', createContractTemplateSchema.parse({ name: 'Standard', design }));
    expect(mockTemplate.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: 'tenant-1', kind: 'SALES', design }) });

    await contractTemplatesService.update('template-1', 'tenant-1', updateContractTemplateSchema.parse({ name: 'Revised' }));
    expect(mockTemplate.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_tenantId: { id: 'template-1', tenantId: 'tenant-1' } },
    }));

    await contractTemplatesService.delete('template-1', 'tenant-1');
    expect(mockTemplate.delete).toHaveBeenCalledWith({ where: { id_tenantId: { id: 'template-1', tenantId: 'tenant-1' } } });
  });

  it('does not mutate a template belonging to another tenant', async () => {
    mockTemplate.findFirst.mockResolvedValue(null);
    await expect(contractTemplatesService.update('template-1', 'tenant-2', { name: 'Nope' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(contractTemplatesService.delete('template-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
    expect(mockTemplate.update).not.toHaveBeenCalled();
    expect(mockTemplate.delete).not.toHaveBeenCalled();
  });

  it('reports tenant-local duplicate names as conflicts', async () => {
    mockTemplate.create.mockRejectedValue({ code: 'P2002' });
    await expect(contractTemplatesService.create('tenant-1', createContractTemplateSchema.parse({ name: 'Standard', design })))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  it('returns not found when a template disappears between lookup and mutation', async () => {
    mockTemplate.update.mockRejectedValueOnce({ code: 'P2025' });
    await expect(contractTemplatesService.update('template-1', 'tenant-1', { name: 'Revised' }))
      .rejects.toMatchObject({ statusCode: 404 });
    mockTemplate.delete.mockRejectedValueOnce({ code: 'P2025' });
    await expect(contractTemplatesService.delete('template-1', 'tenant-1'))
      .rejects.toMatchObject({ statusCode: 404 });
  });
});

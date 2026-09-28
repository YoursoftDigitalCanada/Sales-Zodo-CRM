import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '@/lib/axios';
import { getServicesPage, getServiceSummary } from './services-service';

vi.mock('@/lib/axios', () => ({ default: { get: vi.fn() } }));

describe('service catalog API', () => {
  beforeEach(() => vi.clearAllMocks());

  it('uses server pagination metadata instead of treating the first page as the whole catalog', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { data: [{ id: 'service-1', name: 'Implementation' }], meta: { total: 25, totalPages: 3 } },
    });

    await expect(getServicesPage({ page: '2', limit: '12', search: 'implementation' })).resolves.toEqual({
      services: [{ id: 'service-1', name: 'Implementation' }],
      total: 25,
      totalPages: 3,
    });
    expect(api.get).toHaveBeenCalledWith('/services', { params: { page: '2', limit: '12', search: 'implementation' } });
  });

  it('rejects a malformed response instead of showing a false empty state', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { data: null, meta: { total: 0 } } });
    await expect(getServicesPage({ page: '1' })).rejects.toThrow('unexpected format');
  });

  it('loads tenant summary values from the API', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { data: { total: 7, active: 5, inactive: 2, avgPrice: 125.5 } },
    });
    await expect(getServiceSummary()).resolves.toEqual({ total: 7, active: 5, inactive: 2, avgPrice: 125.5 });
    expect(api.get).toHaveBeenCalledWith('/services/summary');
  });
});

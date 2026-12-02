import { handleDiscoveryIntent } from '../../src/modules/copilot/copilot-discovery.service';

describe('copilot discovery routing', () => {
  const access = { require: jest.fn() } as any;
  beforeEach(() => access.require.mockReset());
  it('keeps ordinary CRM searches on their existing path', () => {
    expect(handleDiscoveryIntent('Search my leads in CRM', access)).toBeNull();
    expect(access.require).not.toHaveBeenCalled();
  });
  it('checks lead-view access and never invents external results', () => {
    expect(handleDiscoveryIntent('Find 10 roofing companies in Toronto', access)?.answer).toContain('No external search was run');
    expect(access.require).toHaveBeenCalledWith('leads', 'view');
  });
  it('asks for missing location after access check', () => {
    expect(handleDiscoveryIntent('Find roofing companies', access)?.answer).toContain('Which city');
    expect(access.require).toHaveBeenCalledWith('leads', 'view');
  });
  it('propagates a permission denial', () => {
    access.require.mockImplementation(() => { throw new Error('forbidden'); });
    expect(() => handleDiscoveryIntent('Find roofing companies in Toronto', access)).toThrow('forbidden');
  });
});

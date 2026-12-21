import { fileQuerySchema } from '../../src/modules/files/files.validators';

describe('file list query', () => {
  it('turns shared=true into a boolean filter', async () => {
    const parsed = await fileQuerySchema.parseAsync({ query: { shared: 'true' } });
    expect(parsed.query.shared).toBe(true);
  });

  it('turns shared=false into false', async () => {
    const parsed = await fileQuerySchema.parseAsync({ query: { shared: 'false' } });
    expect(parsed.query.shared).toBe(false);
  });

  it('leaves the shared filter off when it is not sent', async () => {
    const parsed = await fileQuerySchema.parseAsync({ query: {} });
    expect(parsed.query.shared).toBeUndefined();
  });

  it('rejects other values', async () => {
    await expect(fileQuerySchema.parseAsync({ query: { shared: 'yes' } })).rejects.toThrow();
  });
});

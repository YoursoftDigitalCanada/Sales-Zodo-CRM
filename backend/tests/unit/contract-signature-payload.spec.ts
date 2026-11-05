import { publicContractSignatureSchema } from '../../src/modules/contracts/contract-signature.schema';

const valid = {
  signerName: 'Buyer Person', agreed: true,
  placement: { page: 2, x: 0.4, y: 0.5 },
  signature: { kind: 'TYPED' },
};

describe('public contract signing payload', () => {
  it('accepts only date placement options, never a client-supplied date value', () => {
    const dateStamp = { placement: { page: 1, x: 0.2, y: 0.6, width: 0.32, height: 0.08 }, includeTime: true, timeZone: 'America/Toronto' };
    expect(publicContractSignatureSchema.safeParse({ ...valid, dateStamp }).success).toBe(true);
    expect(publicContractSignatureSchema.safeParse({ ...valid, dateStamp: { ...dateStamp, date: '2030-01-01' } }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, dateStamp: { ...dateStamp, timeZone: 'Invalid/Zone' } }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, dateStamp: { ...dateStamp, placement: { ...dateStamp.placement, page: 0 } } }).success).toBe(false);
  });
  it('accepts an explicit typed signature and document position', () => {
    expect(publicContractSignatureSchema.parse(valid)).toEqual({ ...valid, placement: { ...valid.placement, width: 0.32, height: 0.08 } });
    expect(publicContractSignatureSchema.parse({ ...valid, placement: { ...valid.placement, width: 0.5, height: 0.2 } }).placement)
      .toEqual({ ...valid.placement, width: 0.5, height: 0.2 });
  });

  it('requires consent and a valid, bounded page position', () => {
    expect(publicContractSignatureSchema.safeParse({ ...valid, agreed: false }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, placement: { page: 0, x: 0.4, y: 0.5 } }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, placement: { page: 2, x: 0.9, y: 0.5 } }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, placement: { page: 2, x: 0.4, y: Number.NaN } }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, placement: { page: 2, x: 0.7, y: 0.5, width: 0.4, height: 0.08 } }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, placement: { page: 2, x: 0.4, y: 0.9, width: 0.32, height: 0.2 } }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, placement: { page: 2, x: 0.4, y: 0.5, width: 0.05, height: 0.08 } }).success).toBe(false);
  });

  it('rejects markup, oversized images, and extra private fields', () => {
    expect(publicContractSignatureSchema.safeParse({ ...valid, signature: { kind: 'DRAWN', dataUrl: '<svg onload=alert(1)>' } }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, signature: { kind: 'DRAWN', dataUrl: `data:image/png;base64,${'A'.repeat(350_000)}` } }).success).toBe(false);
    expect(publicContractSignatureSchema.safeParse({ ...valid, tenantId: 'other-tenant' }).success).toBe(false);
  });
});

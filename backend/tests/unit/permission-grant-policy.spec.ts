import { assertPermissionGrantsAllowed } from '../../src/modules/permissions/permission-grant-policy';

const grant = { id: 'payment-view', code: 'payments.view' };

describe('permission grant policy', () => {
  it('rejects an unauthenticated service-level grant', () => {
    expect(() => assertPermissionGrantsAllowed([grant], undefined)).toThrow();
  });

  it('does not allow delegated administrators to grant permissions they lack', () => {
    expect(() => assertPermissionGrantsAllowed([grant], {
      permissionCodes: ['invoices.view', 'roles.assign-permissions'],
      isSystemOwner: false,
    })).toThrow('You cannot grant permissions that you do not hold');
  });

  it('permits a role editor to keep an existing grant while changing another setting', () => {
    expect(() => assertPermissionGrantsAllowed([grant], {
      permissionCodes: ['roles.assign-permissions'],
      isSystemOwner: false,
    }, [grant.id])).not.toThrow();
  });

  it('does not offer roofing grants to a Sales CRM owner', () => {
    const previousVariant = process.env.PRODUCT_VARIANT;
    process.env.PRODUCT_VARIANT = 'sales-crm';
    try {
      expect(() => assertPermissionGrantsAllowed(
        [{ id: 'roof-view', code: 'roof-estimator.view' }],
        { permissionCodes: [], isSystemOwner: true },
      )).toThrow('Roofing permissions are unavailable');
    } finally {
      if (previousVariant === undefined) delete process.env.PRODUCT_VARIANT;
      else process.env.PRODUCT_VARIANT = previousVariant;
    }
  });
});

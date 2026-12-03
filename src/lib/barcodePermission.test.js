import { describe, expect, it } from 'vitest';
import {
  applyPermissionChange,
  canGrantOwnerOnlyPermissions,
  getFeatureAccessLevel,
  getOwnerOnlyPermissionKeys,
  getStaffPermissionUiFeatures,
  getSubscriptionFeatureKey,
  normalizeAccessControl,
  omitOwnerOnlyPermissions,
} from './accessControl';
import { normalizeStaffMeta } from './business/staff';
import { codeGeneratorDenial } from './inventory/itemCode';

const staff = (permissions) => normalizeAccessControl({ role: 'staff', permissions });

describe('barcodes permission', () => {
  it('gives owners and platform admins manage', () => {
    expect(getFeatureAccessLevel(normalizeAccessControl({ role: 'owner', permissions: {} }), 'barcodes', 'owner')).toBe('manage');
    expect(getFeatureAccessLevel(null, 'barcodes', 'super_admin')).toBe('manage');
  });

  it('is none for staff unless set, and keeps view/manage', () => {
    expect(getFeatureAccessLevel(staff({ inventory: 'manage' }), 'barcodes', 'staff')).toBe('none');
    expect(getFeatureAccessLevel(staff({ inventory: 'view', barcodes: 'view' }), 'barcodes', 'staff')).toBe('view');
    expect(getFeatureAccessLevel(staff({ inventory: 'manage', barcodes: 'manage' }), 'barcodes', 'staff')).toBe('manage');
  });

  it('needs inventory, like the server', () => {
    const next = applyPermissionChange({}, 'barcodes', 'view');
    expect(next.inventory).toBe('view');
    expect(applyPermissionChange(next, 'inventory', 'none').barcodes).toBe('none');
  });

  it('follows the Inventory menu for the client', () => {
    expect(getSubscriptionFeatureKey('barcodes')).toBe('inventory');
  });
});

describe('owner-only staff permissions', () => {
  const meta = normalizeStaffMeta({
    features: [
      { key: 'inventory', label: 'Inventory' },
      { key: 'barcodes', label: 'Barcode generator', ownerOnly: true },
      { key: 'futureSecret', label: 'Future', ownerOnly: true },
    ],
    categories: [
      { key: 'general_staff', label: 'General', defaultPermissions: { inventory: 'manage', barcodes: 'manage' } },
    ],
  });

  it('reads ownerOnly from staff meta, not only a fixed key', () => {
    expect(getOwnerOnlyPermissionKeys(meta.features)).toEqual(expect.arrayContaining(['barcodes', 'futureSecret']));
    const row = getStaffPermissionUiFeatures(meta.features).find((feature) => feature.key === 'barcodes');
    expect(row.ownerOnly).toBe(true);
  });

  it('never turns it on from a preset', () => {
    expect(meta.categories[0].defaultPermissions.barcodes).toBe('none');
    expect(meta.categories[0].defaultPermissions.inventory).toBe('manage');
  });

  it('only owners and platform admins may change it', () => {
    expect(canGrantOwnerOnlyPermissions('owner')).toBe(true);
    expect(canGrantOwnerOnlyPermissions('super_admin')).toBe(true);
    expect(canGrantOwnerOnlyPermissions('staff')).toBe(false);
  });

  it('leaves it out of what a staff manager sends', () => {
    const sent = omitOwnerOnlyPermissions({ inventory: 'view', barcodes: 'manage' }, meta.ownerOnlyKeys);
    expect(sent).toEqual({ inventory: 'view' });
  });
});

describe('codeGeneratorDenial', () => {
  it('tells no access apart from a switched-off menu', () => {
    expect(codeGeneratorDenial({ status: 403, payload: { feature: 'barcodes', requiredAccess: 'manage' } })).toBe('noAccess');
    expect(codeGeneratorDenial({ status: 403, payload: { code: 'FEATURE_DISABLED' } })).toBe('featureDisabled');
    expect(codeGeneratorDenial({ status: 403, payload: { errorCode: 'FEATURE_DISABLED' } })).toBe('featureDisabled');
    expect(codeGeneratorDenial({ status: 500 })).toBeNull();
  });
});

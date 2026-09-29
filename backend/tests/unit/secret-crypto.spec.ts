import crypto from 'crypto';
import { config } from '../../src/config';
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  isMaskedSecret,
} from '../../src/common/utils/secret-crypto';

describe('secret-crypto', () => {
  it('encrypts and decrypts secrets without exposing the raw value', () => {
    const encrypted = encryptSecret('smtp-password');

    expect(encrypted).toMatch(/^enc:/);
    expect(encrypted).not.toContain('smtp-password');
    expect(isEncryptedSecret(encrypted)).toBe(true);
    expect(decryptSecret(encrypted)).toBe('smtp-password');
  });

  it('preserves already encrypted values', () => {
    const encrypted = encryptSecret('imap-password');

    expect(encryptSecret(encrypted)).toBe(encrypted);
  });

  it('handles masked and malformed secrets safely', () => {
    expect(isMaskedSecret('••••••••')).toBe(true);
    expect(isEncryptedSecret('plain-text')).toBe(false);
    expect(decryptSecret('enc:invalid-payload')).toBe('');
  });

  it('reads tenant secrets written with the legacy JWT key after a dedicated key is configured', () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(config.settings, 'encryptionKey')!;
    const iv = crypto.randomBytes(12);
    const legacyKey = crypto.createHash('sha256').update(config.jwt.accessSecret).digest();
    const cipher = crypto.createCipheriv('aes-256-gcm', legacyKey, iv);
    const ciphertext = Buffer.concat([cipher.update('existing-tenant-smtp-password', 'utf8'), cipher.final()]);
    const legacyValue = `enc:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ciphertext.toString('base64')}`;

    try {
      Object.defineProperty(config.settings, 'encryptionKey', {
        ...originalDescriptor,
        value: `${config.jwt.accessSecret}-dedicated-settings-key`,
      });
      expect(decryptSecret(legacyValue)).toBe('existing-tenant-smtp-password');
      expect(decryptSecret(encryptSecret('new-tenant-smtp-password'))).toBe('new-tenant-smtp-password');
    } finally {
      Object.defineProperty(config.settings, 'encryptionKey', originalDescriptor);
    }
  });
});

import { decryptSecret, isEncryptedSecret } from '../../src/common/utils/secret-crypto';
import {
  MASKED_INTEGRATION_SECRET,
  maskIntegrationConfig,
  protectIntegrationConfig,
  revealIntegrationConfig,
  sanitizeLeadSourceLogPayload,
} from '../../src/modules/lead-sources/lead-source-config-security';
import { toLeadSourceResponseDto } from '../../src/modules/lead-sources/lead-sources.dto';

describe('lead source integration configuration security', () => {
  it('encrypts stored credentials and masks them in API responses', () => {
    const protectedConfig = protectIntegrationConfig({
      authType: 'bearer',
      api_key: 'provider-secret',
      nested: { clientSecret: 'nested-secret', pageId: 'page-1' },
    }) as Record<string, any>;

    expect(isEncryptedSecret(protectedConfig.api_key)).toBe(true);
    expect(decryptSecret(protectedConfig.api_key)).toBe('provider-secret');
    expect(isEncryptedSecret(protectedConfig.nested.clientSecret)).toBe(true);

    const response = toLeadSourceResponseDto({
      id: 'source-1',
      name: 'Website',
      integrationConfig: protectedConfig,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(response.integrationConfig.api_key).toBe(MASKED_INTEGRATION_SECRET);
    expect(response.integrationConfig.nested.clientSecret).toBe(MASKED_INTEGRATION_SECRET);
    expect(response.integrationConfig.nested.pageId).toBe('page-1');
  });

  it('preserves an existing encrypted value when a masked response is saved', () => {
    const existing = protectIntegrationConfig({ apiKey: 'keep-me' }) as Record<string, string>;
    const updated = protectIntegrationConfig(
      { apiKey: MASKED_INTEGRATION_SECRET, leadsPath: 'data.items' },
      existing,
    ) as Record<string, string>;

    expect(updated.apiKey).toBe(existing.apiKey);
    expect(revealIntegrationConfig(updated)).toEqual({
      apiKey: 'keep-me',
      leadsPath: 'data.items',
    });
  });

  it('redacts credentials and contact data from integration logs', () => {
    expect(sanitizeLeadSourceLogPayload({
      email: 'person@example.com',
      phone_number: '+15551234567',
      headers: { Authorization: 'Bearer secret', accept: 'application/json' },
      campaign: 'spring',
    })).toEqual({
      email: '[REDACTED]',
      phone_number: '[REDACTED]',
      headers: { Authorization: '[REDACTED]', accept: 'application/json' },
      campaign: 'spring',
    });
  });

  it('never reveals encrypted values through the masking helper', () => {
    const protectedConfig = protectIntegrationConfig({ token: 'secret' });
    expect(maskIntegrationConfig(protectedConfig)).toEqual({ token: MASKED_INTEGRATION_SECRET });
  });
});

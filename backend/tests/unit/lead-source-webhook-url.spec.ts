import { leadSourceWebhookUrl } from '../../src/modules/lead-sources/lead-source-webhook-url';
import { toLeadSourceResponseDto } from '../../src/modules/lead-sources/lead-sources.dto';

describe('lead source webhook URL', () => {
  const previousBaseUrl = process.env.API_BASE_URL;

  afterEach(() => {
    if (previousBaseUrl === undefined) delete process.env.API_BASE_URL;
    else process.env.API_BASE_URL = previousBaseUrl;
  });

  it('uses the Sales CRM API domain for new sources', () => {
    delete process.env.API_BASE_URL;
    expect(leadSourceWebhookUrl('source-1'))
      .toBe('https://salesapi.zodo.ca/api/v1/webhooks/leads/source-1');
  });

  it('repairs only URLs saved with the former generic default', () => {
    process.env.API_BASE_URL = 'https://salesapi.zodo.ca/';
    expect(leadSourceWebhookUrl('source-1', 'https://api.zodo.ca/api/v1/webhooks/leads/source-1'))
      .toBe('https://salesapi.zodo.ca/api/v1/webhooks/leads/source-1');
    expect(leadSourceWebhookUrl('source-1', 'https://customer.example/api/v1/webhooks/leads/source-1'))
      .toBe('https://customer.example/api/v1/webhooks/leads/source-1');
  });

  it('does not advertise a webhook for a source without one', () => {
    expect(toLeadSourceResponseDto({ id: 'source-1', name: 'Manual', webhookUrl: null }).webhookUrl)
      .toBeNull();
  });
});

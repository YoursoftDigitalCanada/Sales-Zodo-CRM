const LEGACY_DEFAULT_ORIGIN = 'https://api.zodo.ca';
const DEFAULT_ORIGIN = 'https://salesapi.zodo.ca';

export function leadSourceWebhookUrl(sourceId: string, storedUrl?: string | null): string {
  const origin = (process.env.API_BASE_URL || DEFAULT_ORIGIN).replace(/\/+$/, '');
  const legacyPath = `/api/v1/webhooks/leads/${sourceId}`;
  if (storedUrl && storedUrl !== `${LEGACY_DEFAULT_ORIGIN}${legacyPath}`) {
    return storedUrl;
  }
  return `${origin}${legacyPath}`;
}

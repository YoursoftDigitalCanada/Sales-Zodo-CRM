/** Read-only account check. No prospect search or enrichment is submitted. */
export async function checkBetterContactAccount(apiKey: string): Promise<{ creditsLeft: number | null }> {
  const response = await fetch('https://app.bettercontact.rocks/api/v2/account', {
    method: 'GET',
    headers: { 'X-API-Key': apiKey },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401 || response.status === 403) throw new Error('Provider rejected the API key');
  if (!response.ok) throw new Error('Provider account check is unavailable');
  const account = await response.json() as { credits_left?: unknown };
  const credits = Number(account.credits_left);
  return { creditsLeft: Number.isFinite(credits) ? credits : null };
}

import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { parse } from 'csv-parse/sync';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { config } from '../../config';
import { CreateLeadSchema } from '@contracts/lead';

export type CsvProspect = { row: number; firstName: string; lastName: string; companyName: string; email: string; phone: string; region: string; industry: string; jobTitle: string; website: string };
const fields = ['firstName', 'lastName', 'companyName', 'email', 'phone', 'region', 'industry', 'jobTitle', 'website'] as const;
export const csvUploadLimit = 256 * 1024;
export function parseProspects(buffer: Buffer) {
  if (!buffer.length || buffer.length > csvUploadLimit || buffer.includes(0)) throw new BadRequestError('Use a UTF-8 CSV file smaller than 256 KB');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { throw new BadRequestError('CSV must use UTF-8 encoding'); }
  let records: Record<string, string>[];
  try {
    records = parse(text.replace(/^\uFEFF/, ''), { columns: (headers: string[]) => {
      const cleaned = headers.map(value => value.trim());
      if (new Set(cleaned).size !== cleaned.length || !['firstName', 'lastName', 'companyName', 'email', 'phone', 'region'].every(key => cleaned.includes(key))) throw new Error('CSV needs unique firstName,lastName,companyName,email,phone,region columns');
      if (cleaned.some(key => !fields.includes(key as typeof fields[number]))) throw new Error('CSV contains an unknown column');
      return cleaned;
    }, skip_empty_lines: true, trim: true, bom: true, relax_quotes: false, relax_column_count: false });
  } catch (error) { throw new BadRequestError((error as Error).message || 'Invalid CSV'); }
  if (!records.length || records.length > 200) throw new BadRequestError('CSV must contain 1 to 200 prospects');
  const accepted: CsvProspect[] = [];
  const errors: { row: number; reason: string }[] = [];
  records.forEach((item, index) => {
    const row = index + 2;
    const values = Object.fromEntries(fields.map(key => [key, String(item[key] || '').trim()])) as Record<typeof fields[number], string>;
    if (Object.values(values).some(value => value.length > 255 || /^[=@\t\r]/.test(value))) { errors.push({ row, reason: 'Unsafe or oversized field' }); return; }
    if (!values.firstName || !values.lastName || !values.companyName || !values.email || !values.phone || !values.region) { errors.push({ row, reason: 'Missing required lead or region field' }); return; }
    if (!CreateLeadSchema.safeParse({ firstName: values.firstName, lastName: values.lastName, companyName: values.companyName, email: values.email, phone: values.phone,
      website: values.website || undefined, industry: values.industry || undefined, jobTitle: values.jobTitle || undefined }).success) {
      errors.push({ row, reason: 'Lead name, email, Canadian phone, website, or optional field is invalid' }); return;
    }
    accepted.push({ row, ...values });
  });
  return { accepted, errors, fileHash: createHash('sha256').update(buffer).digest('hex') };
}
export function signPreview(tenantId: string, employeeId: string, campaignId: string, hash: string) {
  const expires = Date.now() + 10 * 60_000;
  const value = `${tenantId}:${employeeId}:${campaignId}:${hash}:${expires}`;
  return `${expires}.${createHmac('sha256', config.jwt.accessSecret).update(value).digest('hex')}`;
}
export function verifyPreview(token: string, tenantId: string, employeeId: string, campaignId: string, hash: string) {
  const [rawExpires, signature] = token.split('.');
  const expires = Number(rawExpires);
  if (!Number.isSafeInteger(expires) || expires < Date.now() || expires > Date.now() + 11 * 60_000 || !signature || !/^[a-f0-9]{64}$/.test(signature)) throw new BadRequestError('CSV preview expired; preview the file again');
  const expected = signFor(tenantId, employeeId, campaignId, hash, expires);
  if (!timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))) throw new BadRequestError('CSV preview does not match this file');
}
function signFor(tenantId: string, employeeId: string, campaignId: string, hash: string, expires: number) {
  return createHmac('sha256', config.jwt.accessSecret).update(`${tenantId}:${employeeId}:${campaignId}:${hash}:${expires}`).digest('hex');
}

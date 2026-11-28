import { parseProspects, signPreview, verifyPreview } from '../../src/modules/prospecting/csv-import.service';
const csv = (lines: string) => Buffer.from(`firstName,lastName,companyName,email,phone,region,industry,jobTitle\n${lines}`);
test('accepts eligible UTF-8 CSV rows and preserves international phone prefixes', () => {
  const result = parseProspects(csv('Ada,Lovelace,Acme,ada@example.com,+1 416 555 1212,Ontario,Roofing,Owner\n'));
  expect(result.accepted).toMatchObject([{ row: 2, firstName: 'Ada', email: 'ada@example.com', phone: '+1 416 555 1212' }]);
  expect(result.errors).toEqual([]);
});
test.each([
  ['duplicate headers', Buffer.from('firstName,firstName,lastName,companyName,email,phone\na,b,c,d,e,f')],
  ['missing headers', Buffer.from('firstName,lastName,email,phone\na,b,c,d')],
  ['invalid UTF-8', Buffer.from([0xff, 0xfe])],
  ['empty file', Buffer.alloc(0)],
  ['oversized file', Buffer.alloc(256 * 1024 + 1, 65)],
  ['too many rows', csv(Array.from({ length: 201 }, (_, i) => `A,B,C,a${i}@example.com,4165551212,Ontario,Roofing,Owner`).join('\n'))],
])('rejects %s', (_label, input) => expect(() => parseProspects(input)).toThrow());
test('reports malformed prospect rows without accepting them', () => {
  const result = parseProspects(csv('A,B,C,,4165551212,Ontario,Roofing,Owner\n=FORMULA,B,C,a@example.com,4165551212,Ontario,Roofing,Owner\n'));
  expect(result.accepted).toEqual([]);
  expect(result.errors).toHaveLength(2);
});
test('preview token binds workspace, employee, campaign, file, and expiry', () => {
  const token = signPreview('tenant-a', 'employee-a', 'campaign-a', 'file-hash');
  expect(() => verifyPreview(token, 'tenant-a', 'employee-a', 'campaign-a', 'file-hash')).not.toThrow();
  expect(() => verifyPreview(token, 'tenant-b', 'employee-a', 'campaign-a', 'file-hash')).toThrow();
  expect(() => verifyPreview(token, 'tenant-a', 'employee-b', 'campaign-a', 'file-hash')).toThrow();
  expect(() => verifyPreview(token, 'tenant-a', 'employee-a', 'campaign-b', 'file-hash')).toThrow();
  expect(() => verifyPreview(token, 'tenant-a', 'employee-a', 'campaign-a', 'other-file')).toThrow();
  expect(() => verifyPreview('1.' + token.split('.')[1], 'tenant-a', 'employee-a', 'campaign-a', 'file-hash')).toThrow();
});

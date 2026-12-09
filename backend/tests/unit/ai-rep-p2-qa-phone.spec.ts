import { toE164, leadCallNumber } from '../../src/modules/ai-rep/voice/phone';
import { validRegionZone } from '../../src/modules/ai-rep/ai-rep.guard';

describe('phone length rules by country (round 2)', () => {
  it.each([
    ['+91 98765 43210', null, '+919876543210'],
    ['98765 43210', 'India', '+919876543210'],
    ['09876543210', 'India', '+919876543210'],
    ['(416) 555-0123', 'Canada', '+14165550123'],
    ['+1 416 555 0123', null, '+14165550123'],
    ['020 7946 0958', 'UK', '+442079460958'],
    ['+44 (0)20 7946 0958', null, '+442079460958'],
    ['+61 412 345 678', null, '+61412345678'],
    ['+971 50 123 4567', null, '+971501234567'],
    ['050 123 4567', 'UAE', '+971501234567'],
  ])('accepts %s (%s)', (raw, country, want) => {
    expect(toE164(raw, country)).toBe(want);
  });
  it.each([
    ['+1 416 555 012', null], ['+1 116 555 0123', null],
    ['+44 20 7946', null], ['+971 50 12', null], ['+61 4', null], ['12345', 'Canada'], ['0000000', 'India'], ['+', null], ['abc', 'UK'],
  ])('rejects %s (%s)', (raw, country) => {
    expect(toE164(raw, country)).toBeNull();
  });
  it('phone first then mobileNo, bad phone falls through', () => {
    expect(leadCallNumber({ phone: '123', mobileNo: '+91 98765 43210' })).toEqual({ number: '+919876543210', field: 'mobileNo' });
  });
});

describe('C2-BUG-5: a listed country with a fixed length does not accept one digit more or less after +', () => {
  it.each(['+91 98765 4321', '+91 98765 432101', '+44 20 7946 095', '+65 6123 456'])('rejects %s', (raw) => {
    expect(toE164(raw, null)).toBeNull();
  });
});

describe('validRegionZone', () => {
  it.each(['America/Toronto', 'Asia/Kolkata', 'Pacific/Auckland', 'Australia/Sydney', 'America/Argentina/Buenos_Aires'])('keeps %s', (z) => {
    expect(validRegionZone(z)).toBeTruthy();
  });
  it.each(['EST', 'UTC', 'GMT', 'Etc/GMT+5', 'US/Eastern', 'EST5EDT', 'Nowhere/City', '', null, undefined, 'America/'])('drops %s', (z) => {
    expect(validRegionZone(z as any)).toBeFalsy();
  });
});

describe('round 3: real numbers are still accepted with exact lengths', () => {
  it.each([
    ['+91 98765 43210', '+919876543210'], ['+44 7911 123456', '+447911123456'], ['+44 20 7946 0958', '+442079460958'],
    ['+971 50 123 4567', '+971501234567'], ['+971 4 123 4567', '+97141234567'], ['+61 412 345 678', '+61412345678'], ['+61 2 9876 5432', '+61298765432'],
    ['+64 21 123 456', '+6421123456'], ['+353 87 123 4567', '+353871234567'], ['+353 1 234 5678', '+35312345678'], ['+65 6123 4567', '+6561234567'],
    ['+33 6 12 34 56 78', '+33612345678'], ['+31 6 12345678', '+31612345678'], ['+1 (212) 555-0198', '+12125550198'],
  ])('%s', (raw, want) => expect(toE164(raw, null)).toBe(want));
  it.each([
    ['+49 30 123456'], ['+44 16977 3456'],
  ])('suspicion (informational, short but real): %s', (raw) => {
    process.stderr.write(`INFO ${raw} -> ${toE164(raw, null)}\n`);
  });
});

describe('round 4: country length ranges', () => {
  it.each([
    ['+44 20 7946 0958', null, '+442079460958'], ['+44 7911 123456', null, '+447911123456'], ['+44 16977 3456', null, '+44169773456'],
    ['+44 800 123456', null, '+44800123456'], ['07911 123456', 'UK', '+447911123456'], ['447911123456', 'UK', '+447911123456'],
    ['+971 50 123 4567', null, '+971501234567'], ['+971 4 123 4567', null, '+97141234567'], ['0501234567', 'UAE', '+971501234567'],
    ['+61 412 345 678', null, '+61412345678'], ['0412 345 678', 'Australia', '+61412345678'], ['+61 (0)2 9876 5432', null, '+61298765432'],
    ['+39 06 1234 5678', null, '+390612345678'], ['06 1234 5678', 'Italy', '+390612345678'], ['+39 312 345 6789', null, '+393123456789'],
    ['+49 30 1234567', null, '+49301234567'], ['030 1234567', 'Germany', '+49301234567'], ['+41 44 123 45 67', null, '+41441234567'],
    ['+34 612 345 678', null, '+34612345678'], ['+32 470 12 34 56', null, '+32470123456'], ['+91 98765 43210', null, '+919876543210'],
    ['919876543210', 'India', '+919876543210'], ['(416) 555-0123', 'Canada', '+14165550123'], ['1 416 555 0123', 'USA', '+14165550123'],
  ])('accepts %s (%s)', (raw, country, want) => expect(toE164(raw, country)).toBe(want));
  it.each([
    ['+44 20 7946 095', null], ['+44 7911 12345', null], ['+44 7911 1234567', null], ['+971 5 123 4567', null], ['+971 4 123 45678', null],
    ['+61 412 345 67', null], ['+61 412 345 6789', null], ['+91 98765 4321', null], ['+91 98765 432101', null], ['+1 116 555 0123', null],
    ['+1 416 555 012', null], ['1416555012', 'USA'], ['+41 44 123 45 6', null], ['+34 612 345 67', null], ['+65 6123 456', null],
  ])('rejects %s (%s)', (raw, country) => expect(toE164(raw, country)).toBeNull());
});

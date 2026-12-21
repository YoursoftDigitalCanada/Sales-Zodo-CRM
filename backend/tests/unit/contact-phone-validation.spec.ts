import {
  CANADIAN_PHONE_VALIDATION_MESSAGE,
  PHONE_VALIDATION_MESSAGE,
  extractCanadianPhoneDigits,
  formatPhoneNumber,
  getCanadianPhoneError,
  getPhoneError,
  isValidCanadianPhoneNumber,
  isValidPhoneNumber,
  parsePhoneNumber,
} from '@contracts/contact';
import { CreateLeadSchema } from '@contracts/lead';

describe('phone validation (Canada, US and India)', () => {
  it.each([
    '(416) 555-0123',
    '416-555-0123',
    '416.555.0123',
    '4165550123',
    '1 416 555 0123',
    '+1 (604) 555-0199',
    '+14165550123',
  ])('accepts the Canadian number %s', (value) => {
    expect(isValidPhoneNumber(value)).toBe(true);
    expect(parsePhoneNumber(value)?.region).toBe('NANP');
  });

  it.each(['+1 212 555 0123', '(212) 555-0123', '1-310-555-0100', '+1 305.555.0142'])('accepts the US number %s', (value) => {
    expect(isValidPhoneNumber(value)).toBe(true);
    expect(parsePhoneNumber(value)?.region).toBe('NANP');
  });

  it.each([
    '+91 98765 43210',
    '+919876543210',
    '+91-98765-43210',
    '91 98765 43210',
    '098765 43210',
    '0091 98765 43210',
    '+91 0 98765 43210',
    '+91 6123 456 789',
    '011 2345 6789',
    '+91 80 2345 6789',
  ])('accepts the Indian number %s', (value) => {
    expect(isValidPhoneNumber(value)).toBe(true);
    expect(parsePhoneNumber(value)?.region).toBe('IN');
  });

  it.each([
    ['UK +44', '+44 20 7946 0958'],
    ['UK mobile', '+44 7911 123456'],
    ['Singapore (10 digits with +)', '+65 6123 4567'],
    ['10 digits after + with no country code', '+4165550123'],
    ['short number', '555-0123'],
    ['too short', '41655501'],
    ['too long', '416555012345'],
    ['NANP area code starting 0', '(016) 555-0123'],
    ['NANP area code starting 1', '(116) 555-0123'],
    ['NANP exchange starting 0', '(416) 055-0123'],
    ['NANP exchange starting 1', '+1 416 155 0123'],
    ['letters', '416-555-CALL'],
    ['text around digits', 'phone 4165550123'],
    ['Indian number starting 0 after +91', '+91 01234 56789'],
    ['Indian number too short', '+91 98765 4321'],
    ['empty', ''],
  ])('rejects %s (%s)', (_label, value) => {
    expect(isValidPhoneNumber(value)).toBe(false);
  });

  it('formats NANP and Indian numbers without mixing them up', () => {
    expect(formatPhoneNumber('+1 416 555 0123')).toBe('(416) 555-0123');
    expect(formatPhoneNumber('2125550123')).toBe('(212) 555-0123');
    expect(formatPhoneNumber('+919876543210')).toBe('+91 98765 43210');
    expect(formatPhoneNumber('098765-43210')).toBe('+91 98765 43210');
    expect(formatPhoneNumber('  +44 20 7946 0958 ')).toBe('+44 20 7946 0958');
  });

  it('names the accepted countries and examples in the error', () => {
    expect(PHONE_VALIDATION_MESSAGE).toBe(
      'Enter a valid Canadian, US or Indian phone number, e.g. (416) 555-0123, +1 212 555 0123 or +91 98765 43210.',
    );
    expect(getPhoneError('+44 20 7946 0958', 'Phone')).toBe(PHONE_VALIDATION_MESSAGE);
    expect(getPhoneError('', 'Phone', { required: true })).toBe('Phone is required.');
    expect(getPhoneError('+91 98765 43210', 'Phone')).toBeNull();
  });

  it('keeps the old Canadian export names as aliases', () => {
    expect(CANADIAN_PHONE_VALIDATION_MESSAGE).toBe(PHONE_VALIDATION_MESSAGE);
    expect(isValidCanadianPhoneNumber).toBe(isValidPhoneNumber);
    expect(getCanadianPhoneError).toBe(getPhoneError);
    expect(extractCanadianPhoneDigits('+1 (416) 555-0123')).toBe('4165550123');
    expect(extractCanadianPhoneDigits('+91 98765 43210')).toBeNull();
  });

  it('applies to the shared lead schema', () => {
    expect(CreateLeadSchema.shape.phone.safeParse('+91 98765 43210').success).toBe(true);
    expect(CreateLeadSchema.shape.phone.safeParse('+1 212 555 0123').success).toBe(true);
    const uk = CreateLeadSchema.shape.phone.safeParse('+44 20 7946 0958');
    expect(uk.success).toBe(false);
    expect(uk.success ? '' : uk.error.issues[0].message).toBe(PHONE_VALIDATION_MESSAGE);
  });
});

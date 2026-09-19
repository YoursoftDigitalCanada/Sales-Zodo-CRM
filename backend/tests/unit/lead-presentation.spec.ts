import { formatLeadScore, getLeadScorePercent, getStoredLeadScore, getVisibleLeadNotes } from '../../../frontend/src/features/leads/lead-presentation';

describe('lead presentation', () => {
  it.each([undefined, null, '', '50', NaN, -1, 101, 1.5])('does not fabricate a score for %s', (input) => {
    expect(getStoredLeadScore(input)).toBeNull();
    expect(formatLeadScore(input)).toBe('Not scored');
  });

  it.each([0, 1, 4, 10, 64, 70, 100])('preserves the stored score %s without rescaling it', (input) => {
    expect(getStoredLeadScore(input)).toBe(input);
    expect(formatLeadScore(input, 100)).toBe(`${input}/100`);
    expect(getLeadScorePercent(input, 100)).toBe(input);
  });

  it.each([0, 1, 4, 8, 10])('does not assign a scale or percentage to historical score %s', (input) => {
    expect(formatLeadScore(input)).toBe(`${input} (scale unknown)`);
    expect(getLeadScorePercent(input)).toBeNull();
    expect(getLeadScorePercent(input, null)).toBeNull();
  });

  it.each([11, 70, 100])('recognizes unversioned %s as outside the legacy scale', (input) => {
    expect(formatLeadScore(input)).toBe(`${input}/100`);
    expect(getLeadScorePercent(input)).toBe(input);
  });

  it('does not reinterpret an unsupported explicit scale', () => {
    expect(formatLeadScore(8, 10)).toBe('8 (scale unknown)');
    expect(getLeadScorePercent(8, 10)).toBeNull();
  });

  it('hides demo markers without altering source notes or user-authored text', () => {
    const id = 'a971f148-9801-4d7f-bf56-6266a9a675d2';
    const raw = `[ZODO_DEMO_REQUEST:${id}:START]\r\nSource: ZODO website demo request\r\nRequested topics: Roofing CRM\r\n[ZODO_DEMO_REQUEST:${id}:END]\r\n\r\n[2026-09-19 | Sales]\r\nCustomer asked for pricing.\r\nReference [my-request-id]`;
    expect(getVisibleLeadNotes(raw)).toBe('Source: ZODO website demo request\nRequested topics: Roofing CRM\n\n[2026-09-19 | Sales]\nCustomer asked for pricing.\nReference [my-request-id]');
    expect(raw).toContain(`[ZODO_DEMO_REQUEST:${id}:START]`);
    expect(raw).toContain(`[ZODO_DEMO_REQUEST:${id}:END]`);
  });
});

import { describe, expect, it } from 'vitest';
import { leadConversionState } from './conversion-state';

describe('lead conversion display state', () => {
  it('keeps conversion available when intake linked an account but not a deal', () => {
    expect(leadConversionState({ converted: false, convertedToDealId: null })).toEqual({
      hasDeal: false,
      isConverted: false,
      needsReview: false,
    });
  });

  it('does not label a qualified lead as converted until conversion is recorded', () => {
    expect(leadConversionState({ converted: false, convertedToDealId: 'deal-1' })).toEqual({
      hasDeal: true,
      isConverted: false,
      needsReview: false,
    });
  });

  it('shows incomplete historical conversions for review', () => {
    expect(leadConversionState({ converted: true, convertedToDealId: null })).toEqual({
      hasDeal: false,
      isConverted: false,
      needsReview: true,
    });
  });

  it('labels a completed conversion only when both flag and deal exist', () => {
    expect(leadConversionState({ converted: true, convertedToDealId: 'deal-1' }).isConverted).toBe(true);
  });
});

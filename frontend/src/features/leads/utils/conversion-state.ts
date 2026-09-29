export interface LeadConversionLinks {
  converted: boolean;
  convertedToDealId?: string | null;
}

export function leadConversionState(lead: LeadConversionLinks) {
  const hasDeal = Boolean(lead.convertedToDealId);
  return {
    hasDeal,
    isConverted: lead.converted && hasDeal,
    needsReview: lead.converted && !hasDeal,
  };
}

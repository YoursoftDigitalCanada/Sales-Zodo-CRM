/**
 * Phone fields for a lead create/update request (NEW-047). The mobile number is sent on its own so a
 * mobile that differs from the phone is kept; a cleared mobile is sent as null and the API then falls
 * back to the phone. Fields that are not in the form data are left out, so they stay unchanged.
 */
export function leadPhonePayload(data: { phone?: string | null; mobileNo?: string | null }): { phone?: string; mobileNo?: string | null } {
  const payload: { phone?: string; mobileNo?: string | null } = {
    phone: data.phone?.trim() || undefined,
  };
  if ("mobileNo" in data) payload.mobileNo = data.mobileNo?.trim() || null;
  return payload;
}

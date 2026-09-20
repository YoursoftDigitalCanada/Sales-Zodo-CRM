import { Prisma } from '@prisma/client';

type LeadIdentity = {
  convertedToContactId?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  mobileNo?: string | null;
};

export async function findLeadContact(
  tx: Prisma.TransactionClient,
  tenantId: string,
  companyId: string,
  lead: LeadIdentity,
) {
  const accountScope = { tenantId, OR: [{ companyId }, { companyId: null }] };
  if (lead.convertedToContactId) {
    const linked = await tx.contact.findFirst({
      where: { ...accountScope, id: lead.convertedToContactId },
    });
    // Older phone-based automation could attach another person at the company.
    // A retained link must not override an available, conflicting email identity.
    if (linked && (!lead.email?.trim() || linked.email?.trim().toLowerCase() === lead.email.trim().toLowerCase())) return linked;
  }

  const email = lead.email?.trim();
  const fullName = [lead.firstName, lead.middleName, lead.lastName].filter(Boolean).join(' ').trim();
  const phone = lead.phone || lead.mobileNo;
  // An email is stronger evidence than a shared office phone or a matching name.
  const identity: Prisma.ContactWhereInput | null = email
    ? { email: { equals: email, mode: 'insensitive' } }
    : fullName && phone
      ? { contactName: { equals: fullName, mode: 'insensitive' }, OR: [{ mobilePhone: phone }, { officePhone: phone }] }
      : null;
  if (!identity) return null;

  const matches = await tx.contact.findMany({
    where: { AND: [accountScope, identity] },
    take: 2,
  });
  // Ambiguous matches require a human decision; never attach an arbitrary person.
  return matches.length === 1 ? matches[0] : null;
}

// Explicit, dry-run-first repair of a single legacy website demo lead.
// Never sends notifications or modifies/deletes the unrelated person's contact.
async function repairDemoLeadContact(db, leadId, apply = false) {
  return db.$transaction(async tx => {
    const lead = await tx.lead.findUnique({ where: { id: leadId }, include: { convertedToContact: true, convertedToClient: true } });
    if (!lead || !lead.notes?.includes('Source: ZODO website demo request') || !lead.email || !lead.convertedToContact || !lead.convertedToClient) {
      throw new Error('Not an eligible linked website demo lead');
    }
    if (lead.convertedToClient.tenantId !== lead.tenantId || lead.convertedToContact.tenantId !== lead.tenantId) throw new Error('Tenant mismatch');
    const normalize = value => String(value || '').trim().toLowerCase();
    if (normalize(lead.email) === normalize(lead.convertedToContact.email)) return { status: 'already-correct', leadId };
    const matches = await tx.contact.findMany({ where: {
      tenantId: lead.tenantId, email: { equals: lead.email.trim(), mode: 'insensitive' },
      OR: [{ companyId: lead.convertedToClientId }, { companyId: null }],
    }, take: 2 });
    if (matches.length > 1) throw new Error('Ambiguous contact matches; manual review required');
    const before = { leadId, tenantId: lead.tenantId, contactId: lead.convertedToContactId, clientId: lead.convertedToClientId };
    if (!apply) return { status: 'dry-run', ...before, replacementContactId: matches[0]?.id || null, wouldCreateContact: !matches.length };
    const contact = matches[0] || await tx.contact.create({ data: {
      tenantId: lead.tenantId, companyId: lead.convertedToClientId, type: 'LEAD',
      contactName: [lead.firstName, lead.middleName, lead.lastName].filter(Boolean).join(' ') || lead.email,
      firstName: lead.firstName, lastName: lead.lastName, email: lead.email.trim(),
      officePhone: lead.phone, mobilePhone: lead.mobileNo || lead.phone,
      assignedToId: lead.assignedToId, isPrimaryContact: false,
    } });
    const updated = await tx.lead.updateMany({ where: { id: lead.id, tenantId: lead.tenantId, convertedToContactId: before.contactId }, data: { convertedToContactId: contact.id } });
    if (updated.count !== 1) throw new Error('Lead changed during repair');
    const projects = await tx.project.findMany({ where: { tenantId: lead.tenantId, leadId: lead.id, contactId: before.contactId }, select: { id: true, contactId: true } });
    for (const project of projects) {
      await tx.project.update({ where: { id: project.id }, data: { contactId: contact.id } });
      const oldLink = await tx.contactDeal.findFirst({ where: { tenantId: lead.tenantId, dealId: project.id, contactId: before.contactId } });
      if (oldLink) {
        const duplicate = await tx.contactDeal.findUnique({ where: { contactId_dealId: { contactId: contact.id, dealId: project.id } } });
        if (duplicate) throw new Error('Existing deal association needs manual review');
        await tx.contactDeal.update({ where: { id: oldLink.id }, data: { contactId: contact.id } });
      }
    }
    await tx.leadActivity.create({ data: { leadId, type: 'UPDATED', title: 'Corrected legacy demo lead contact',
      description: 'Linked the website requester by email identity; unrelated contact and organization primary contact retained.',
      metadata: { repair: 'TK-0088', before, afterContactId: contact.id, contactCreated: !matches.length, projects },
    } });
    return { status: 'repaired', leadId, contactId: contact.id, projectCount: projects.length };
  }, { isolationLevel: 'Serializable' });
}

module.exports = { repairDemoLeadContact };
if (require.main === module) {
  require('dotenv').config();
  const { PrismaClient } = require('@prisma/client');
  const db = new PrismaClient();
  const leadId = process.argv[2];
  if (!/^[a-f0-9-]{36}$/.test(leadId || '')) throw new Error('A single lead UUID is required');
  repairDemoLeadContact(db, leadId, process.argv.includes('--apply'))
    .then(result => console.log(JSON.stringify(result)))
    .catch(error => { console.error(error.message); process.exitCode = 1; })
    .finally(() => db.$disconnect());
}

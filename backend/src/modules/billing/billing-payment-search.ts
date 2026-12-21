/** ?search= on the payments list: payment number, reference, invoice number or customer name. */
export function paymentSearchWhere(search: unknown) {
  const term = typeof search === 'string' ? search.trim() : '';
  if (!term) return {};
  const contains = { contains: term, mode: 'insensitive' as const };
  return {
    OR: [
      { paymentNumber: contains },
      { reference: contains },
      { invoice: { invoiceNumber: contains } },
      { client: { clientName: contains } },
    ],
  };
}

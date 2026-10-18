const mockContract = {
  count: jest.fn(),
  create: jest.fn(),
  findFirst: jest.fn(),
  update: jest.fn(),
  updateMany: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: { contract: mockContract } }));

import { Prisma } from '@prisma/client';
import { MAX_CONTRACT_DESIGN_BYTES, contractDesignSchema, sendableContractDesignSchema, type ContractRichTextNode } from '../../src/modules/contracts/contract-design.schema';
import { toContractResponseDto } from '../../src/modules/contracts/contracts.dto';
import { contractsRepository } from '../../src/modules/contracts/contracts.repository';
import { createContractSchema, updateContractSchema } from '../../src/modules/contracts/contracts.validators';

const design = contractDesignSchema.parse({
  version: 1,
  theme: { accentColor: '#12A4B6', fontFamily: 'helvetica', pageSize: 'A4', showLogo: true },
  sections: [
    { id: 'intro', type: 'HEADING', title: 'Services agreement' },
    { id: 'scope', type: 'BULLETS', title: 'Scope', items: ['Planning', 'Delivery'] },
  ],
});

describe('contract design validation and persistence', () => {
  const create = {
    title: 'Agreement', kind: 'CONTRACTOR', contactId: '7258d396-afdb-4abd-9ecb-84951d49304c',
    value: 100, startDate: '2026-10-18', endDate: '2026-11-18',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockContract.count.mockResolvedValue(0);
    mockContract.findFirst.mockResolvedValue({ id: 'contract-1', tenantId: 'tenant-1', updatedAt: new Date('2026-10-18T00:00:00.000Z') });
    mockContract.create.mockResolvedValue({ id: 'contract-1', design });
    mockContract.update.mockResolvedValue({ id: 'contract-1', design });
    mockContract.updateMany.mockResolvedValue({ count: 1 });
  });

  it('accepts the canonical design on create and update', () => {
    expect(createContractSchema.parse({ ...create, design }).design).toEqual(design);
    expect(updateContractSchema.parse({ design: null }).design).toBeNull();
  });

  it('rejects HTML, unknown properties, invalid theme values, and duplicate section IDs', () => {
    expect(contractDesignSchema.safeParse({ ...design, sections: [{ id: 'a', type: 'PARAGRAPH', body: '<b>unsafe</b>' }] }).success).toBe(false);
    expect(contractDesignSchema.safeParse({ ...design, sections: [{ id: 'a', type: 'PARAGRAPH', body: 'ok', html: '<b>unsafe</b>' }] }).success).toBe(false);
    expect(contractDesignSchema.safeParse({ ...design, theme: { ...design.theme, accentColor: 'red' } }).success).toBe(false);
    expect(contractDesignSchema.safeParse({ ...design, sections: [design.sections[0], design.sections[0]] }).success).toBe(false);
    expect(contractDesignSchema.safeParse({ ...design, version: 2 }).success).toBe(false);
    expect(contractDesignSchema.safeParse({ ...design, sections: [{ id: 'a', type: 'PARAGRAPH', body: '{{unknown.token}}' }] }).success).toBe(false);
    expect(contractDesignSchema.safeParse({ ...design, sections: [{ id: 'a', type: 'PARAGRAPH', body: '{{company.name}}' }] }).success).toBe(true);
  });

  it('accepts structured formatting while rejecting unsafe links and mismatched text', () => {
    const richText = { type: 'doc', content: [
      { type: 'paragraph', attrs: { textAlign: 'center' }, content: [
        { type: 'text', text: 'Agreed ', marks: [{ type: 'bold' }] },
        { type: 'text', text: 'terms', marks: [{ type: 'italic' }, { type: 'underline' }] },
      ] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Deliverables', marks: [{ type: 'link', attrs: { href: 'https://example.com/terms' } }] },
      ] }] }] },
    ] };
    const section = { id: 'formatted', type: 'CLAUSE', body: 'Agreed terms Deliverables', richText };
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [section] }).success).toBe(true);
    expect(contractDesignSchema.safeParse({ ...design, sections: [{ ...section, body: 'Different terms' }] }).success).toBe(false);
    const unsafe: ContractRichTextNode = structuredClone(richText);
    unsafe.content![1].content![0].content![0].content![0].marks![0].attrs!.href = 'javascript:alert(1)';
    expect(contractDesignSchema.safeParse({ ...design, sections: [{ ...section, richText: unsafe }] }).success).toBe(false);
    const styled: ContractRichTextNode = structuredClone(richText);
    styled.content![0].content![0].marks!.push({ type: 'textStyle', attrs: { fontSize: '18px', color: '#1d4ed8', backgroundColor: '#fef08a', fontFamily: 'Arial' } });
    expect(contractDesignSchema.safeParse({ ...design, sections: [{ ...section, richText: styled }] }).success).toBe(true);
    styled.content![0].content![0].marks!.at(-1)!.attrs!.color = 'url(javascript:alert(1))';
    expect(contractDesignSchema.safeParse({ ...design, sections: [{ ...section, richText: styled }] }).success).toBe(false);
  });

  it('allows incomplete drafts but rejects empty content before sending', () => {
    expect(contractDesignSchema.safeParse({ ...design, sections: [] }).success).toBe(true);
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [] }).success).toBe(false);
    expect(sendableContractDesignSchema.safeParse(design).success).toBe(true);
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [{ id: 'heading', type: 'HEADING', title: 'Only a title' }] }).success).toBe(false);
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [{ id: 'break', type: 'PAGE_BREAK' }] }).success).toBe(false);
  });

  it('ignores only empty generated import paragraphs when sending an existing draft', () => {
    const imported = { id: 'import-page-1-block-1', type: 'PARAGRAPH' as const };
    const content = { id: 'import-page-1-block-2', type: 'CLAUSE' as const, body: 'The agreed services remain unchanged.' };
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [imported, content] }).success).toBe(true);
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [imported] }).success).toBe(false);
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [{ ...imported, id: 'user-written' }, content] }).success).toBe(false);
  });

  it('rejects page breaks that would create blank signed pages', () => {
    const paragraph = { id: 'text', type: 'PARAGRAPH', body: 'Completed scope' };
    const pageBreak = { id: 'break', type: 'PAGE_BREAK' };
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [pageBreak, paragraph] }).success).toBe(false);
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [paragraph, pageBreak] }).success).toBe(false);
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [paragraph, pageBreak, { ...pageBreak, id: 'break2' }, { ...paragraph, id: 'text2' }] }).success).toBe(false);
    expect(sendableContractDesignSchema.safeParse({ ...design, sections: [paragraph, pageBreak, { ...paragraph, id: 'text2' }] }).success).toBe(true);
  });

  it('bounds section count and total serialized size', () => {
    const manySections = Array.from({ length: 101 }, (_, index) => ({ id: `s${index}`, type: 'HEADING', title: 'Title' }));
    expect(contractDesignSchema.safeParse({ ...design, sections: manySections }).success).toBe(false);
    const largeSections = Array.from({ length: 7 }, (_, index) => ({ id: `s${index}`, type: 'PARAGRAPH', body: 'x'.repeat(10_000) }));
    expect(Buffer.byteLength(JSON.stringify({ ...design, sections: largeSections }))).toBeGreaterThan(64 * 1024);
    expect(contractDesignSchema.safeParse({ ...design, sections: largeSections }).success).toBe(true);

    const paragraph = { type: 'paragraph', content: Array.from({ length: 160 }, () => ({
      type: 'text', text: 'x', marks: [{ type: 'bold' }, { type: 'italic' }, { type: 'underline' }, { type: 'strike' }],
    })) };
    const oversizedSections = Array.from({ length: 70 }, (_, index) => ({
      id: `oversized-${index}`, type: 'PARAGRAPH', body: Array(10).fill('x'.repeat(160)).join('\n'),
      richText: { type: 'doc', content: Array(10).fill(paragraph) },
    }));
    expect(Buffer.byteLength(JSON.stringify({ ...design, sections: oversizedSections }))).toBeGreaterThan(MAX_CONTRACT_DESIGN_BYTES);
    expect(contractDesignSchema.safeParse({ ...design, sections: oversizedSections })).toMatchObject({
      success: false,
      error: { issues: expect.arrayContaining([expect.objectContaining({ message: 'Design must be 10 MB or less' })]) },
    });
  });

  it('persists design on create and exposes it in responses', async () => {
    await contractsRepository.create('tenant-1', { ...createContractSchema.parse({ ...create, design }) });
    expect(mockContract.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', design }),
    }));
    expect(toContractResponseDto({ design } as any).design).toEqual(design);
    expect(toContractResponseDto({ design: null } as any).design).toBeNull();
  });

  it('updates design within the tenant and allows clearing it', async () => {
    await contractsRepository.update('contract-1', 'tenant-1', { design });
    expect(mockContract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: 'contract-1', tenantId: 'tenant-1', updatedAt: new Date('2026-10-18T00:00:00.000Z'), status: 'DRAFT',
        signingStatus: null, signingTokenHash: null, signingTokenEncrypted: null,
      },
      data: expect.objectContaining({ design }),
    }));

    await contractsRepository.updateIfStatus('contract-1', 'tenant-1', 'DRAFT', { design: null });
    expect(mockContract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'contract-1', tenantId: 'tenant-1', status: 'DRAFT' },
      data: expect.objectContaining({ design: Prisma.DbNull }),
    }));
  });

  it('rejects an edit if signing preparation or another status change wins', async () => {
    mockContract.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(contractsRepository.update('contract-1', 'tenant-1', { design })).rejects.toMatchObject({ statusCode: 409 });
    expect(mockContract.findFirst).toHaveBeenCalledTimes(1);
  });
});

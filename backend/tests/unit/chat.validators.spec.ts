import {
    MAX_CHAT_ATTACHMENTS,
    MAX_CHAT_ATTACHMENT_URL_LENGTH,
    sendMessageSchema,
} from '../../src/modules/chat/chat.validators';

const dataUrlOfLength = (length: number) => `data:application/pdf;base64,${'A'.repeat(length - 28)}`;

describe('chat sendMessageSchema attachment limits', () => {
    it('accepts a small attachment', () => {
        const result = sendMessageSchema.safeParse({
            body: { attachments: [{ type: 'file', name: 'a.pdf', url: dataUrlOfLength(1000) }] },
        });
        expect(result.success).toBe(true);
    });

    it('rejects a single attachment over 5 MB', () => {
        const result = sendMessageSchema.safeParse({
            body: { attachments: [{ type: 'file', name: 'big.pdf', url: dataUrlOfLength(MAX_CHAT_ATTACHMENT_URL_LENGTH + 1) }] },
        });
        expect(result.success).toBe(false);
        if (!result.success) {
            expect(result.error.issues[0].message).toBe('Each attachment can be up to 5 MB');
        }
    });

    it('rejects attachments that are over 7 MB together', () => {
        const nearlyFive = dataUrlOfLength(MAX_CHAT_ATTACHMENT_URL_LENGTH - 10);
        const result = sendMessageSchema.safeParse({
            body: {
                attachments: [
                    { type: 'file', url: nearlyFive },
                    { type: 'file', url: nearlyFive },
                ],
            },
        });
        expect(result.success).toBe(false);
        if (!result.success) {
            expect(result.error.issues.map((issue) => issue.message)).toContain('Attachments in one message can be up to 7 MB in total');
        }
    });

    it('rejects too many attachments', () => {
        const attachments = Array.from({ length: MAX_CHAT_ATTACHMENTS + 1 }, () => ({ type: 'image', url: dataUrlOfLength(100) }));
        const result = sendMessageSchema.safeParse({ body: { attachments } });
        expect(result.success).toBe(false);
    });

    it('still requires content or an attachment', () => {
        const result = sendMessageSchema.safeParse({ body: { content: '   ' } });
        expect(result.success).toBe(false);
    });
});

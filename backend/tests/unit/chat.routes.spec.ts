jest.mock('../../src/modules/chat/chat.controller', () => ({
  chatController: {
    getDirectory: jest.fn(),
    getConversations: jest.fn(),
    createConversation: jest.fn(),
    getConversation: jest.fn(),
    updateConversationSettings: jest.fn(),
    deleteConversation: jest.fn(),
    getMessages: jest.fn(),
    sendMessage: jest.fn(),
    updateMessage: jest.fn(),
    deleteMessage: jest.fn(),
  },
}));

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticate: jest.fn((_req, _res, next) => next()),
  loadEmployee: jest.fn((_req, _res, next) => next()),
}));

import router from '../../src/modules/chat/chat.routes';
import { PERMISSIONS } from '../../src/common/constants/permissions';

function route(method: string, path: string) {
  return (router as any).stack.find((layer: any) => (
    layer.route?.path === path && layer.route?.methods?.[method]
  )).route;
}

function request(permissions: string[]) {
  return {
    permissions,
    employee: { role: { name: 'Sales', isSystemRole: false } },
    user: { userId: 'user-1' },
  } as any;
}

describe('chat route permission surface', () => {
  it.each([
    ['get', '/directory', PERMISSIONS.CHAT_VIEW],
    ['get', '/conversations', PERMISSIONS.CHAT_VIEW],
    ['post', '/conversations', PERMISSIONS.CHAT_CREATE],
    ['get', '/conversations/:id', PERMISSIONS.CHAT_VIEW],
    ['patch', '/conversations/:id/settings', PERMISSIONS.CHAT_CREATE],
    ['delete', '/conversations/:id', PERMISSIONS.CHAT_DELETE],
    ['get', '/conversations/:id/messages', PERMISSIONS.CHAT_VIEW],
    ['post', '/conversations/:id/messages', PERMISSIONS.CHAT_CREATE],
    ['patch', '/conversations/:id/messages/:messageId', PERMISSIONS.CHAT_CREATE],
    ['delete', '/conversations/:id/messages/:messageId', PERMISSIONS.CHAT_DELETE],
  ])('requires the exact chat permission for %s %s', async (method, path, permission) => {
    const guard = route(method, path).stack[0].handle;
    const otherPermissions = [
      PERMISSIONS.CHAT_VIEW,
      PERMISSIONS.CHAT_CREATE,
      PERMISSIONS.CHAT_DELETE,
    ].filter((candidate) => candidate !== permission);
    const denied = jest.fn();
    const allowed = jest.fn();

    await guard(request(otherPermissions), {}, denied);
    await guard(request([permission]), {}, allowed);

    expect(denied.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
    expect(allowed).toHaveBeenCalledWith();
  });
});

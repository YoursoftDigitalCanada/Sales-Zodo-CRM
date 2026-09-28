jest.mock('../../src/config', () => ({
  config: { ai: { openaiApiKey: 'test-only-key', openaiModel: 'test-model' } },
}));

const loggerError = jest.fn();
jest.mock('../../src/common/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: loggerError },
}));

import { llmAdapterService } from '../../src/modules/copilot/llm-adapter.service';

const options = {
  systemPrompt: 'Use supplied CRM facts only.',
  userMessage: 'Write a follow-up',
  contextSummary: 'A test lead requested a demo.',
};

describe('LLM adapter delivery behavior', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('returns generated text when the provider succeeds', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'Subject: Demo follow-up\n\nHello.' } }], usage: { total_tokens: 24 } }),
    });
    global.fetch = fetchMock as typeof fetch;

    await expect(llmAdapterService.generate(options)).resolves.toEqual({
      text: 'Subject: Demo follow-up\n\nHello.',
      tokensUsed: 24,
      model: 'test-model',
    });
    expect(fetchMock).toHaveBeenCalledWith('https://api.openai.com/v1/chat/completions', expect.objectContaining({
      signal: expect.any(AbortSignal),
    }));
  });

  it('returns no generated result and records a provider failure', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503 }) as typeof fetch;

    await expect(llmAdapterService.generate(options)).resolves.toBeNull();
    expect(loggerError).toHaveBeenCalledWith('[LLM] API error', { status: 503 });
  });

  it('aborts a stalled provider request after the timeout', async () => {
    jest.useFakeTimers();
    const fetchMock = jest.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    global.fetch = fetchMock as typeof fetch;

    const result = llmAdapterService.generate(options);
    await jest.advanceTimersByTimeAsync(15000);

    await expect(result).resolves.toBeNull();
    expect(loggerError).toHaveBeenCalledWith('[LLM] Generation failed', { error: 'Provider request timed out' });
  });
});

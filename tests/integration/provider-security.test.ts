import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateConnection } from '../../src/ai/provider.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AI provider security', () => {
  it('sends the Google API key via header instead of URL query parameters', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'OK' }] } }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    vi.stubGlobal('fetch', fetchMock);

    const result = await validateConnection({
      provider: 'google',
      apiKey: 'google-secret-key',
      model: 'gemini-2.0-flash',
    });

    expect(result.valid).toBe(true);

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).not.toContain('google-secret-key');
    expect(url).not.toContain('?key=');
    expect(options.headers).toMatchObject({ 'x-goog-api-key': 'google-secret-key' });
  });

  it('redacts provider credentials from API error messages', async () => {
    const apiKey = 'sk-test-secret-key-12345678901234567890';
    const fetchMock = vi.fn(async () => new Response(
      `Authorization failed for Bearer ${apiKey}`,
      { status: 401 },
    ));

    vi.stubGlobal('fetch', fetchMock);

    const result = await validateConnection({
      provider: 'openai',
      apiKey,
      model: 'gpt-test',
    });

    expect(result.valid).toBe(false);
    expect(result.error).toContain('sk-***');
    expect(result.error).not.toContain(apiKey);
  });

  it('redacts the configured credential when the network layer throws', async () => {
    const apiKey = 'short-provider-secret';
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error(`Connection failed while using ${apiKey}`);
    }));

    const result = await validateConnection({
      provider: 'openai',
      apiKey,
      model: 'gpt-test',
    });

    expect(result.valid).toBe(false);
    expect(result.error).toContain('***');
    expect(result.error).not.toContain(apiKey);
  });

  it('keeps Anthropic credentials in headers and out of request URLs', async () => {
    const apiKey = 'anthropic-secret-key';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      content: [{ type: 'text', text: 'OK' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    vi.stubGlobal('fetch', fetchMock);

    const result = await validateConnection({
      provider: 'anthropic',
      apiKey,
      model: 'claude-test',
    });

    expect(result.valid).toBe(true);

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).not.toContain(apiKey);
    expect(options.headers).toMatchObject({ 'x-api-key': apiKey });
  });
});

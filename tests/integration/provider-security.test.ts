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
});
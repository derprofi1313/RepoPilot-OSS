import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  saveAIConfig,
  loadAIConfig,
  resetAIConfig,
  hasAIConfig,
  maskApiKey,
  isValidProvider,
  runDiagnostics,
  getConfigDir,
  getEffectiveConfig,
} from '../../src/ai/config.js';
import type { AIProviderConfig } from '../../src/ai/types.js';

describe('AI configuration management', () => {
  const testConfigDir = path.join(os.tmpdir(), `repopilot-test-config-${Date.now()}`);
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.REPOPILOT_CONFIG_DIR = testConfigDir;
    // Clean up test config dir
    if (fs.existsSync(testConfigDir)) {
      fs.rmSync(testConfigDir, { recursive: true });
    }
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    if (fs.existsSync(testConfigDir)) {
      fs.rmSync(testConfigDir, { recursive: true });
    }
  });

  it('saves and loads AI configuration', () => {
    const config: AIProviderConfig = {
      provider: 'openai',
      apiKey: 'sk-test-1234567890abcdef',
      model: 'gpt-4o',
    };

    saveAIConfig(config);
    expect(hasAIConfig()).toBe(true);

    const loaded = loadAIConfig();
    expect(loaded).not.toBeNull();
    expect(loaded!.provider).toBe('openai');
    expect(loaded!.apiKey).toBe('sk-test-1234567890abcdef');
    expect(loaded!.model).toBe('gpt-4o');
  });

  it('returns null when no config exists', () => {
    expect(hasAIConfig()).toBe(false);
    expect(loadAIConfig()).toBeNull();
  });

  it('resets configuration', () => {
    saveAIConfig({
      provider: 'anthropic',
      apiKey: 'sk-ant-test123',
    });
    expect(hasAIConfig()).toBe(true);

    const result = resetAIConfig();
    expect(result).toBe(true);
    expect(hasAIConfig()).toBe(false);
    expect(loadAIConfig()).toBeNull();
  });

  it('handles invalid config file gracefully', () => {
    const configDir = getConfigDir();
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true });
    }
    fs.writeFileSync(path.join(configDir, 'ai-config.json'), 'not valid json');

    const loaded = loadAIConfig();
    expect(loaded).toBeNull();
  });

  it('handles config with missing required fields gracefully', () => {
    const configDir = getConfigDir();
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true });
    }
    fs.writeFileSync(
      path.join(configDir, 'ai-config.json'),
      JSON.stringify({ provider: 'openai' }) // missing apiKey
    );

    const loaded = loadAIConfig();
    expect(loaded).toBeNull();
  });

  it('respects environment variable overrides', () => {
    saveAIConfig({
      provider: 'openai',
      apiKey: 'stored-key',
    });

    process.env.REPOPILOT_AI_PROVIDER = 'anthropic';
    process.env.REPOPILOT_AI_KEY = 'env-key';
    process.env.REPOPILOT_AI_MODEL = 'claude-3-opus-20240229';

    const effective = getEffectiveConfig();
    expect(effective).not.toBeNull();
    expect(effective!.provider).toBe('anthropic');
    expect(effective!.apiKey).toBe('env-key');
    expect(effective!.model).toBe('claude-3-opus-20240229');
  });

  it('falls back to stored config when env vars are incomplete', () => {
    saveAIConfig({
      provider: 'openai',
      apiKey: 'stored-key',
    });

    process.env.REPOPILOT_AI_PROVIDER = 'anthropic';
    // Missing REPOPILOT_AI_KEY

    const effective = getEffectiveConfig();
    expect(effective).not.toBeNull();
    expect(effective!.provider).toBe('openai');
    expect(effective!.apiKey).toBe('stored-key');
  });
});

describe('API key security', () => {
  it('masks API keys for display', () => {
    expect(maskApiKey('sk-1234567890abcdef1234567890')).toBe('sk-1...7890');
    expect(maskApiKey('short')).toBe('****');
    expect(maskApiKey('123456789')).toBe('1234...6789');
    expect(maskApiKey('')).toBe('****');
    expect(maskApiKey('12345678')).toBe('****');
  });

  it('never reveals the full key in mask output', () => {
    const key = 'sk-proj-abcdefghijklmnopqrstuvwxyz123456';
    const masked = maskApiKey(key);
    expect(masked).not.toBe(key);
    expect(masked.length).toBeLessThan(key.length);
    expect(masked).toContain('...');
  });

  it('diagnostics output masks API keys', () => {
    const testConfigDir = path.join(os.tmpdir(), `repopilot-diag-test-${Date.now()}`);
    process.env.REPOPILOT_CONFIG_DIR = testConfigDir;

    saveAIConfig({
      provider: 'openai',
      apiKey: 'sk-real-secret-key-12345678',
    });

    const diagnostics = runDiagnostics();
    const fullOutput = diagnostics.join('\n');

    // Should contain masked key
    expect(fullOutput).toContain('sk-r...5678');
    // Should NOT contain full key
    expect(fullOutput).not.toContain('sk-real-secret-key-12345678');

    // Clean up
    fs.rmSync(testConfigDir, { recursive: true });
  });
});

describe('provider validation', () => {
  it('validates known providers', () => {
    expect(isValidProvider('openai')).toBe(true);
    expect(isValidProvider('anthropic')).toBe(true);
    expect(isValidProvider('google')).toBe(true);
    expect(isValidProvider('openrouter')).toBe(true);
  });

  it('rejects unknown providers', () => {
    expect(isValidProvider('unknown')).toBe(false);
    expect(isValidProvider('cohere')).toBe(false);
    expect(isValidProvider('')).toBe(false);
  });
});

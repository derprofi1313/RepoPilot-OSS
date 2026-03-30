/**
 * AI configuration management for RepoPilot.
 *
 * Configuration is stored in a local, gitignored directory.
 * API keys are never written to generated outputs, logs, or reports.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import type { AIProviderConfig, AIProviderName } from './types.js';

const CONFIG_DIR_NAME = '.repopilot-config';
const CONFIG_FILE_NAME = 'ai-config.json';

interface StoredConfig {
  provider: AIProviderName;
  apiKey: string;
  model?: string;
  baseUrl?: string;
  configuredAt: string;
}

/**
 * Returns the config directory path.
 * Priority: REPOPILOT_CONFIG_DIR env var > user home directory.
 */
export function getConfigDir(): string {
  const envDir = process.env.REPOPILOT_CONFIG_DIR;
  if (envDir) return path.resolve(envDir);
  return path.join(os.homedir(), CONFIG_DIR_NAME);
}

/**
 * Returns the full path to the config file.
 */
export function getConfigFilePath(): string {
  return path.join(getConfigDir(), CONFIG_FILE_NAME);
}

/**
 * Check if AI configuration exists.
 */
export function hasAIConfig(): boolean {
  return fs.existsSync(getConfigFilePath());
}

/**
 * Load stored AI provider configuration.
 * Returns null if no config exists or config is invalid.
 * Never throws — invalid config returns null with optional diagnostic.
 */
export function loadAIConfig(): AIProviderConfig | null {
  const configPath = getConfigFilePath();
  if (!fs.existsSync(configPath)) return null;

  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as StoredConfig;

    if (!parsed.provider || !parsed.apiKey) return null;

    return {
      provider: parsed.provider,
      apiKey: parsed.apiKey,
      model: parsed.model,
      baseUrl: parsed.baseUrl,
    };
  } catch {
    return null;
  }
}

/**
 * Save AI provider configuration to the local config directory.
 * Creates the directory if it doesn't exist.
 * File permissions are set to owner-only when possible.
 */
export function saveAIConfig(config: AIProviderConfig): void {
  const configDir = getConfigDir();
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true });
  }

  const stored: StoredConfig = {
    provider: config.provider,
    apiKey: config.apiKey,
    model: config.model,
    baseUrl: config.baseUrl,
    configuredAt: new Date().toISOString(),
  };

  const configPath = getConfigFilePath();
  fs.writeFileSync(configPath, JSON.stringify(stored, null, 2), { mode: 0o600 });
}

/**
 * Delete stored AI configuration (reset).
 */
export function resetAIConfig(): boolean {
  const configPath = getConfigFilePath();
  if (!fs.existsSync(configPath)) return false;

  try {
    fs.unlinkSync(configPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Mask an API key for safe display (e.g., "sk-...abcd").
 * Never reveals the full key.
 */
export function maskApiKey(key: string): string {
  if (key.length <= 8) return '****';
  const prefix = key.slice(0, 4);
  const suffix = key.slice(-4);
  return `${prefix}...${suffix}`;
}

/**
 * Validate that a provider name is recognized.
 */
export function isValidProvider(provider: string): provider is AIProviderName {
  return ['openai', 'anthropic', 'google', 'openrouter'].includes(provider);
}

/**
 * Run diagnostics on the current AI configuration.
 * Returns an array of diagnostic messages.
 */
export function runDiagnostics(): string[] {
  const diagnostics: string[] = [];

  const configDir = getConfigDir();
  diagnostics.push(`Config directory: ${configDir}`);
  diagnostics.push(`Config directory exists: ${fs.existsSync(configDir)}`);

  const configPath = getConfigFilePath();
  diagnostics.push(`Config file path: ${configPath}`);
  diagnostics.push(`Config file exists: ${fs.existsSync(configPath)}`);

  const config = loadAIConfig();
  if (config) {
    diagnostics.push(`Provider: ${config.provider}`);
    diagnostics.push(`API key: ${maskApiKey(config.apiKey)}`);
    diagnostics.push(`Model: ${config.model ?? '(default)'}`);
    if (config.baseUrl) diagnostics.push(`Base URL: ${config.baseUrl}`);
  } else {
    diagnostics.push('No valid AI configuration found.');
  }

  // Check environment variable overrides
  if (process.env.REPOPILOT_AI_PROVIDER) {
    diagnostics.push(`Environment override - provider: ${process.env.REPOPILOT_AI_PROVIDER}`);
  }
  if (process.env.REPOPILOT_AI_KEY) {
    diagnostics.push('Environment override - API key: present (masked)');
  }
  if (process.env.REPOPILOT_AI_MODEL) {
    diagnostics.push(`Environment override - model: ${process.env.REPOPILOT_AI_MODEL}`);
  }

  return diagnostics;
}

/**
 * Get the effective AI config, with environment variable overrides.
 * Environment variables take precedence over stored config.
 */
export function getEffectiveConfig(): AIProviderConfig | null {
  const envProvider = process.env.REPOPILOT_AI_PROVIDER;
  const envKey = process.env.REPOPILOT_AI_KEY;
  const envModel = process.env.REPOPILOT_AI_MODEL;

  if (envProvider && envKey && isValidProvider(envProvider)) {
    return {
      provider: envProvider,
      apiKey: envKey,
      model: envModel,
    };
  }

  return loadAIConfig();
}

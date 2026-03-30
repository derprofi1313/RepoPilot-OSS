import { describe, it, expect } from 'vitest';
import { analyzeDescription } from '../../src/analyzers/description.js';
import { fixtureContext } from '../helpers.js';

describe('analyzeDescription', () => {
  it('extracts description from package.json', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const result = await analyzeDescription(ctx);

    expect(result).not.toBeNull();
    expect(result!.value).toContain('sample');
    expect(result!.confidence).toBe('high');
    expect(result!.source).toContain('package.json');
  });

  it('extracts description from pyproject.toml', async () => {
    const ctx = await fixtureContext('sample-python-project');
    const result = await analyzeDescription(ctx);

    expect(result).not.toBeNull();
    expect(result!.value).toContain('sample');
    expect(result!.confidence).toBe('high');
  });

  it('falls back to README for minimal project', async () => {
    const ctx = await fixtureContext('sample-minimal');
    const result = await analyzeDescription(ctx);

    expect(result).not.toBeNull();
    expect(result!.confidence).toBe('medium');
    expect(result!.source).toContain('README');
  });
});

import { describe, it, expect } from 'vitest';
import { analyzeLanguages } from '../../src/analyzers/languages.js';
import { fixtureContext } from '../helpers.js';

describe('analyzeLanguages', () => {
  it('detects TypeScript as primary language in a Node project', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const { languages, primaryLanguage } = analyzeLanguages(ctx);

    expect(primaryLanguage).not.toBeNull();
    expect(primaryLanguage!.name).toBe('TypeScript');
    expect(languages.some(l => l.name === 'TypeScript')).toBe(true);
  });

  it('detects Python as primary language in a Python project', async () => {
    const ctx = await fixtureContext('sample-python-project');
    const { languages, primaryLanguage } = analyzeLanguages(ctx);

    expect(primaryLanguage).not.toBeNull();
    expect(primaryLanguage!.name).toBe('Python');
    expect(languages.some(l => l.name === 'Python')).toBe(true);
  });

  it('detects JavaScript in a minimal project', async () => {
    const ctx = await fixtureContext('sample-minimal');
    const { languages, primaryLanguage } = analyzeLanguages(ctx);

    expect(primaryLanguage).not.toBeNull();
    expect(primaryLanguage!.name).toBe('JavaScript');
    expect(languages.length).toBeGreaterThan(0);
  });

  it('calculates language percentages that sum close to 100', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const { languages } = analyzeLanguages(ctx);

    const total = languages.reduce((sum, l) => sum + l.percentage, 0);
    // Rounding might cause slight deviation
    expect(total).toBeGreaterThanOrEqual(95);
    expect(total).toBeLessThanOrEqual(105);
  });
});

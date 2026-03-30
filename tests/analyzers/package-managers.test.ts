import { describe, it, expect } from 'vitest';
import { analyzePackageManagers } from '../../src/analyzers/package-managers.js';
import { createMockContext, fixtureContext } from '../helpers.js';

describe('analyzePackageManagers', () => {
  it('detects npm in a Node project', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const results = await analyzePackageManagers(ctx);

    expect(results.length).toBeGreaterThan(0);
    expect(results.some(pm => pm.name === 'npm')).toBe(true);
    expect(results[0].configFile).toBe('package.json');
  });

  it('detects pip/pyproject in a Python project', async () => {
    const ctx = await fixtureContext('sample-python-project');
    const results = await analyzePackageManagers(ctx);

    // Should detect the pyproject.toml based package manager
    expect(results.length).toBeGreaterThan(0);
  });

  it('returns empty for minimal project', async () => {
    const ctx = await fixtureContext('sample-minimal');
    const results = await analyzePackageManagers(ctx);

    expect(results.length).toBe(0);
  });

  it('prefers a specific JS package manager over npm fallback', async () => {
    const ctx = createMockContext({
      'package.json': '{"name":"demo"}',
      'pnpm-lock.yaml': 'lockfileVersion: "9.0"\n',
    });

    const results = await analyzePackageManagers(ctx);

    expect(results.some(pm => pm.name === 'pnpm')).toBe(true);
    expect(results.some(pm => pm.name === 'npm')).toBe(false);
  });
});

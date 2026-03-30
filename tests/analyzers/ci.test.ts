import { describe, it, expect } from 'vitest';
import { analyzeCI } from '../../src/analyzers/ci.js';
import { fixtureContext } from '../helpers.js';

describe('analyzeCI', () => {
  it('detects GitHub Actions', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const results = await analyzeCI(ctx);

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].platform).toBe('GitHub Actions');
    expect(results[0].configFile).toContain('.github/workflows/');
  });

  it('extracts triggers from workflow', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const results = await analyzeCI(ctx);

    expect(results[0].triggerKeys).toBeDefined();
    expect(results[0].triggerKeys!.length).toBeGreaterThan(0);
    expect(results[0].triggerSummary).toContain('Runs on');
    expect(results[0].triggerSummary).toContain('pull requests');
    expect(results[0].triggerSummary).not.toContain('pull_request');
  });

  it('returns empty for project without CI', async () => {
    const ctx = await fixtureContext('sample-minimal');
    const results = await analyzeCI(ctx);

    expect(results.length).toBe(0);
  });
});

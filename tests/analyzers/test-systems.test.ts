import { describe, it, expect } from 'vitest';
import { analyzeTestSystems } from '../../src/analyzers/test-systems.js';
import { createMockContext, fixtureContext } from '../helpers.js';

describe('analyzeTestSystems', () => {
  it('detects vitest in a Node project', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const results = await analyzeTestSystems(ctx);

    expect(results.length).toBeGreaterThan(0);
    expect(results.some(t => t.framework === 'vitest')).toBe(true);
  });

  it('finds test directories', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const results = await analyzeTestSystems(ctx);

    const vitest = results.find(t => t.framework === 'vitest');
    expect(vitest).toBeDefined();
    expect(vitest!.testDirectories.length).toBeGreaterThan(0);
  });

  it('detects pytest in a Python project', async () => {
    const ctx = await fixtureContext('sample-python-project');
    const results = await analyzeTestSystems(ctx);

    expect(results.some(t => t.framework === 'pytest')).toBe(true);
  });

  it('provides test commands', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const results = await analyzeTestSystems(ctx);

    const vitest = results.find(t => t.framework === 'vitest');
    expect(vitest!.testCommands.length).toBeGreaterThan(0);
  });

  it('does not detect pytest from an unrelated pyproject.toml', async () => {
    const ctx = createMockContext({
      'pyproject.toml': [
        '[project]',
        'name = "demo"',
        'version = "1.0.0"',
      ].join('\n'),
      'tests/test_main.py': 'def test_placeholder():\n    assert True\n',
    });

    const results = await analyzeTestSystems(ctx);

    expect(results.some(t => t.framework === 'pytest')).toBe(false);
  });
});

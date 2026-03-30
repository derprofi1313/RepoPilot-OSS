import { describe, it, expect } from 'vitest';
import { analyzeLinting } from '../../src/analyzers/linting.js';
import { createMockContext, fixtureContext } from '../helpers.js';

describe('analyzeLinting', () => {
  it('detects lint tools from the sample Python fixture', async () => {
    const ctx = await fixtureContext('sample-python-project');
    const results = await analyzeLinting(ctx);

    expect(results.some(tool => tool.tool === 'Ruff')).toBe(true);
  });

  it('detects Ruff and mypy from pyproject.toml sections', async () => {
    const ctx = createMockContext({
      'pyproject.toml': [
        '[project]',
        'name = "demo"',
        '',
        '[tool.ruff]',
        'line-length = 100',
        '',
        '[tool.mypy]',
        'strict = true',
      ].join('\n'),
    });

    const results = await analyzeLinting(ctx);

    expect(results.some(tool => tool.tool === 'Ruff')).toBe(true);
    expect(results.some(tool => tool.tool === 'mypy')).toBe(true);
  });

  it('does not invent pyproject-based lint tools without matching sections', async () => {
    const ctx = createMockContext({
      'pyproject.toml': [
        '[project]',
        'name = "demo"',
        'version = "1.0.0"',
      ].join('\n'),
    });

    const results = await analyzeLinting(ctx);

    expect(results.some(tool => tool.tool === 'Ruff')).toBe(false);
    expect(results.some(tool => tool.tool === 'mypy')).toBe(false);
  });
});
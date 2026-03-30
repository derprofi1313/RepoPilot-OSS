import { describe, it, expect } from 'vitest';
import { analyzeStructure } from '../../src/analyzers/structure.js';
import { fixtureContext } from '../helpers.js';

describe('analyzeStructure', () => {
  it('identifies src directory role', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const { directoryRoles } = analyzeStructure(ctx);

    const src = directoryRoles.find(d => d.path === 'src');
    expect(src).toBeDefined();
    expect(src!.role).toBe('Main source code');
    expect(src!.important).toBe(true);
  });

  it('identifies tests directory', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const { directoryRoles } = analyzeStructure(ctx);

    const tests = directoryRoles.find(d => d.path === 'tests');
    expect(tests).toBeDefined();
    expect(tests!.role).toBe('Test files');
  });

  it('identifies migrations as caution area', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const { cautionAreas } = analyzeStructure(ctx);

    const migrations = cautionAreas.find(a => a.path === 'migrations');
    expect(migrations).toBeDefined();
    expect(migrations!.reason).toContain('destructive');
  });

  it('detects important files', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const { importantFiles } = analyzeStructure(ctx);

    expect(importantFiles.some(f => f.value === 'package.json')).toBe(true);
  });

  it('identifies CI workflow paths as caution areas', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const { cautionAreas } = analyzeStructure(ctx);

    const ciWorkflow = cautionAreas.find(a => a.path === '.github/workflows');
    expect(ciWorkflow).toBeDefined();
    expect(ciWorkflow!.reason).toContain('CI/CD');
  });
});

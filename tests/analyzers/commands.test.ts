import { describe, it, expect } from 'vitest';
import {
  analyzeCommands,
  discoverPackageJsonScriptsAsync,
  synthesizeWorkflow,
  classifyCommandRisk,
} from '../../src/analyzers/commands.js';
import { analyzeBuildSystems } from '../../src/analyzers/build-systems.js';
import { analyzeTestSystems } from '../../src/analyzers/test-systems.js';
import { analyzeLinting } from '../../src/analyzers/linting.js';
import { analyzeContributing } from '../../src/analyzers/contributing.js';
import { analyzeDocs } from '../../src/analyzers/docs.js';
import { analyzeStructure } from '../../src/analyzers/structure.js';
import { fixtureContext } from '../helpers.js';

describe('analyzeCommands', () => {
  it('discovers test, lint, and build commands from a Node project', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const buildSystems = await analyzeBuildSystems(ctx);
    const testSystems = await analyzeTestSystems(ctx);
    const linting = await analyzeLinting(ctx);

    const commands = analyzeCommands(ctx, buildSystems, testSystems, linting);

    expect(commands.length).toBeGreaterThan(0);
    expect(commands.some(c => c.risk === 'read-only')).toBe(true);
    expect(commands.some(c => c.risk === 'workspace-write')).toBe(true);
    expect(commands.some(c => c.safe === true)).toBe(true);
    expect(commands.some(c => c.safe === false)).toBe(true);
  });

  it('includes TypeScript type check for TS projects', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const buildSystems = await analyzeBuildSystems(ctx);
    const testSystems = await analyzeTestSystems(ctx);
    const linting = await analyzeLinting(ctx);

    const commands = analyzeCommands(ctx, buildSystems, testSystems, linting);

    expect(commands.some(c => c.command.includes('tsc --noEmit'))).toBe(true);
  });

  it('deduplicates commands', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const buildSystems = await analyzeBuildSystems(ctx);
    const testSystems = await analyzeTestSystems(ctx);
    const linting = await analyzeLinting(ctx);

    const commands = analyzeCommands(ctx, buildSystems, testSystems, linting);
    const commandStrings = commands.map(c => c.command);

    expect(new Set(commandStrings).size).toBe(commandStrings.length);
  });
});

describe('discoverPackageJsonScriptsAsync', () => {
  it('discovers additional scripts from package.json', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const existing = [
      {
        command: 'npm test',
        purpose: 'test',
        confidence: 'high' as const,
        risk: 'read-only' as const,
        safe: true,
        writesToWorkspace: false,
        changesExternalState: false,
        requiresConfirmation: false,
      },
      {
        command: 'npm run build',
        purpose: 'build',
        confidence: 'high' as const,
        risk: 'workspace-write' as const,
        safe: false,
        writesToWorkspace: true,
        changesExternalState: false,
        requiresConfirmation: false,
      },
    ];

    const additional = await discoverPackageJsonScriptsAsync(ctx, existing);

    // sample-node-project has typecheck and format scripts
    expect(additional.some(c => c.command.includes('typecheck'))).toBe(true);
    const format = additional.find(c => c.command === 'npm run format');
    expect(format?.risk).toBe('workspace-write');
    expect(format?.safe).toBe(false);
  });

  it('returns empty for project without package.json', async () => {
    const ctx = await fixtureContext('sample-minimal');
    const additional = await discoverPackageJsonScriptsAsync(ctx, []);

    expect(additional.length).toBe(0);
  });
});

describe('classifyCommandRisk', () => {
  it('classifies read-only validation commands as read-only', () => {
    expect(classifyCommandRisk('npm test', 'read-only')).toBe('read-only');
    expect(classifyCommandRisk('npx tsc --noEmit', 'read-only')).toBe('read-only');
  });

  it('classifies writing commands as workspace-write', () => {
    expect(classifyCommandRisk('npm run build', 'workspace-write')).toBe('workspace-write');
    expect(classifyCommandRisk('npm run format -- --write', 'read-only')).toBe('workspace-write');
  });

  it('classifies high-impact commands as destructive', () => {
    expect(classifyCommandRisk('npm run db:migrate', 'read-only')).toBe('destructive');
    expect(classifyCommandRisk('make deploy', 'workspace-write')).toBe('destructive');
  });
});

describe('synthesizeWorkflow', () => {
  it('produces validation steps for a well-configured project', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const buildSystems = await analyzeBuildSystems(ctx);
    const testSystems = await analyzeTestSystems(ctx);
    const linting = await analyzeLinting(ctx);
    const contributing = await analyzeContributing(ctx);
    const docs = analyzeDocs(ctx);
    const { directoryRoles, importantFiles, cautionAreas } = analyzeStructure(ctx);
    const safeCommands = analyzeCommands(ctx, buildSystems, testSystems, linting);

    const workflow = synthesizeWorkflow(
      ctx, safeCommands, testSystems, linting, buildSystems,
      contributing, cautionAreas, docs, directoryRoles, importantFiles,
    );

    expect(workflow.validationSteps.length).toBeGreaterThan(0);
    expect(workflow.validationSteps.some(s => s.purpose.includes('test') || s.purpose.includes('Test'))).toBe(true);
  });

  it('produces a read-first list', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const buildSystems = await analyzeBuildSystems(ctx);
    const testSystems = await analyzeTestSystems(ctx);
    const linting = await analyzeLinting(ctx);
    const contributing = await analyzeContributing(ctx);
    const docs = analyzeDocs(ctx);
    const { directoryRoles, importantFiles, cautionAreas } = analyzeStructure(ctx);
    const safeCommands = analyzeCommands(ctx, buildSystems, testSystems, linting);

    const workflow = synthesizeWorkflow(
      ctx, safeCommands, testSystems, linting, buildSystems,
      contributing, cautionAreas, docs, directoryRoles, importantFiles,
    );

    expect(workflow.readFirst.length).toBeGreaterThan(0);
    expect(workflow.readFirst[0]).toContain('README');
  });

  it('produces PR expectations', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const buildSystems = await analyzeBuildSystems(ctx);
    const testSystems = await analyzeTestSystems(ctx);
    const linting = await analyzeLinting(ctx);
    const contributing = await analyzeContributing(ctx);
    const docs = analyzeDocs(ctx);
    const { directoryRoles, importantFiles, cautionAreas } = analyzeStructure(ctx);
    const safeCommands = analyzeCommands(ctx, buildSystems, testSystems, linting);

    const workflow = synthesizeWorkflow(
      ctx, safeCommands, testSystems, linting, buildSystems,
      contributing, cautionAreas, docs, directoryRoles, importantFiles,
    );

    expect(workflow.prExpectations.length).toBeGreaterThan(0);
    expect(workflow.prExpectations.some(e => e.includes('test'))).toBe(true);
  });

  it('produces change approach guidance', async () => {
    const ctx = await fixtureContext('sample-node-project');
    const buildSystems = await analyzeBuildSystems(ctx);
    const testSystems = await analyzeTestSystems(ctx);
    const linting = await analyzeLinting(ctx);
    const contributing = await analyzeContributing(ctx);
    const docs = analyzeDocs(ctx);
    const { directoryRoles, importantFiles, cautionAreas } = analyzeStructure(ctx);
    const safeCommands = analyzeCommands(ctx, buildSystems, testSystems, linting);

    const workflow = synthesizeWorkflow(
      ctx, safeCommands, testSystems, linting, buildSystems,
      contributing, cautionAreas, docs, directoryRoles, importantFiles,
    );

    expect(workflow.changeApproach.length).toBeGreaterThan(0);
    expect(workflow.changeApproach.some(a => a.includes('diff') || a.includes('small'))).toBe(true);
  });
});

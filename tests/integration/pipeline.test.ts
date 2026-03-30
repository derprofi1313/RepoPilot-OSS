import { describe, it, expect } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import { fixturePath } from '../helpers.js';

describe('pipeline (integration)', () => {
  it('analyzes a Node.js project end-to-end', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    // Basic metadata
    expect(result.repoName).toBe('sample-node-project');
    expect(result.fileCount).toBeGreaterThan(0);
    expect(result.version).toBe('1.0.0');

    // Languages
    expect(result.languages.length).toBeGreaterThan(0);
    expect(result.primaryLanguage).not.toBeNull();
    expect(result.primaryLanguage!.name).toBe('TypeScript');

    // Package managers
    expect(result.packageManagers.length).toBeGreaterThan(0);

    // Build systems
    expect(result.buildSystems.length).toBeGreaterThan(0);

    // Test systems
    expect(result.testSystems.length).toBeGreaterThan(0);

    // Linting
    expect(result.linting.length).toBeGreaterThan(0);

    // CI
    expect(result.ci.length).toBeGreaterThan(0);

    // Docs
    expect(result.docs.length).toBeGreaterThan(0);

    // Structure
    expect(result.directoryRoles.length).toBeGreaterThan(0);
    expect(result.importantFiles.length).toBeGreaterThan(0);
    expect(result.cautionAreas.length).toBeGreaterThan(0);

    // Description
    expect(result.description).not.toBeNull();
    expect(result.description!.confidence).toBe('high');

    // Contributing
    expect(result.contributing.hasContributingGuide).toBe(true);

    // Safe commands
    expect(result.safeCommands.length).toBeGreaterThan(0);
    expect(result.safeCommands.every(c => c.risk)).toBe(true);
    expect(result.safeCommands.every(c => c.safe === (c.risk === 'read-only'))).toBe(true);

    // Trust model
    expect(result.trust).toBeDefined();
    expect(result.trust.observedFacts.length).toBeGreaterThan(0);
    expect(result.trust.maintainerConfirmations.length).toBeGreaterThan(0);

    // Purpose synthesis
    expect(result.projectPurpose).not.toBeNull();
    expect(result.projectPurpose!.summary.length).toBeGreaterThan(40);
    expect(result.repositoryUnderstanding).not.toBeNull();
    expect(result.repositoryUnderstanding!.repositoryKind).not.toBe('unknown');
    expect(result.repositoryUnderstanding!.codebaseExplanation.length).toBeGreaterThan(80);
  });

  it('analyzes a Python project end-to-end', async () => {
    const result = await analyze(fixturePath('sample-python-project'));

    expect(result.primaryLanguage!.name).toBe('Python');
    expect(result.testSystems.some(t => t.framework === 'pytest')).toBe(true);
    expect(result.linting.some(l => l.tool === 'Ruff')).toBe(true);
    expect(result.buildSystems.some(b => b.name === 'Make')).toBe(true);
  });

  it('handles minimal project gracefully', async () => {
    const result = await analyze(fixturePath('sample-minimal'));

    // Should still produce a valid result
    expect(result.repoName).toBe('sample-minimal');
    expect(result.fileCount).toBeGreaterThan(0);

    // Should have unknowns for missing tooling
    expect(result.unknowns.length).toBeGreaterThan(0);
    expect(result.unknowns.some(u => u.area === 'Testing')).toBe(true);
  });
});

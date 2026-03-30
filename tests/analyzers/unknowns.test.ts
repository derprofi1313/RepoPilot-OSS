import { describe, it, expect } from 'vitest';
import { analyzeUnknowns } from '../../src/analyzers/unknowns.js';
import type { AnalysisResult } from '../../src/types.js';

describe('analyzeUnknowns', () => {
  it('flags missing test framework', () => {
    const partial: Partial<AnalysisResult> = {
      description: { value: 'A project', confidence: 'high', source: 'test' },
      languages: [{ name: 'TypeScript', percentage: 100, extensions: ['.ts'], fileCount: 10 }],
      testSystems: [],
      buildSystems: [{ name: 'tsc', configFile: 'tsconfig.json', buildCommands: [] }],
      ci: [],
      linting: [],
      release: null,
      contributing: { hasContributingGuide: false, hasPrTemplate: false, hasIssueTemplates: false, hasCodeOwners: false },
      defaultBranch: { value: 'main', confidence: 'high', source: 'test' },
    };

    const unknowns = analyzeUnknowns(partial);
    expect(unknowns.some(u => u.area === 'Testing')).toBe(true);
  });

  it('flags missing description', () => {
    const partial: Partial<AnalysisResult> = {
      description: null,
      languages: [{ name: 'JavaScript', percentage: 100, extensions: ['.js'], fileCount: 1 }],
      testSystems: [{ framework: 'jest', testCommands: [], testDirectories: [] }],
      buildSystems: [],
      ci: [],
      linting: [],
      release: null,
      contributing: { hasContributingGuide: true, hasPrTemplate: false, hasIssueTemplates: false, hasCodeOwners: false },
      defaultBranch: null,
    };

    const unknowns = analyzeUnknowns(partial);
    expect(unknowns.some(u => u.area === 'Project description')).toBe(true);
    expect(unknowns.some(u => u.area === 'Default branch')).toBe(true);
  });

  it('produces no unknowns for well-configured project', () => {
    const partial: Partial<AnalysisResult> = {
      description: { value: 'A great project', confidence: 'high', source: 'package.json' },
      languages: [{ name: 'TypeScript', percentage: 100, extensions: ['.ts'], fileCount: 10 }],
      testSystems: [{ framework: 'vitest', testCommands: [{ value: 'npm test', confidence: 'high', source: 'test' }], testDirectories: ['tests'] }],
      buildSystems: [{ name: 'tsc', configFile: 'tsconfig.json', buildCommands: [] }],
      ci: [{ platform: 'GitHub Actions', configFile: '.github/workflows/ci.yml' }],
      linting: [{ tool: 'ESLint', configFile: 'eslint.config.js' }],
      release: { strategy: { value: 'semantic-release', confidence: 'high', source: 'test' } },
      contributing: { hasContributingGuide: true, hasPrTemplate: true, hasIssueTemplates: true, hasCodeOwners: true },
      defaultBranch: { value: 'main', confidence: 'high', source: 'test' },
    };

    const unknowns = analyzeUnknowns(partial);
    expect(unknowns.length).toBe(0);
  });
});

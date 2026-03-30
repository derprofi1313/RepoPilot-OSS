import { describe, it, expect } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import { generateClaudeMd, generateReportMd, generateReportJson } from '../../src/generators/index.js';
import { fixturePath } from '../helpers.js';

describe('generators (integration)', () => {
  it('generates operational CLAUDE.md', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);

    expect(claudeMd).toContain('# sample-node-project');
    expect(claudeMd).toContain('## Repository Purpose');
    expect(claudeMd).toContain('## Codebase Focus');
    expect(claudeMd).toContain('## Operating Rules');
    expect(claudeMd).toContain('## Trust Semantics');
    expect(claudeMd).toContain('## Validation and Command Policy');
    expect(claudeMd).toContain('## Risk and Escalation');

    // Behavior manual, not repository inventory
    expect(claudeMd).not.toContain('## Project Overview');
    expect(claudeMd).not.toContain('## Directory Structure');
  });

  it('generates evidence-oriented report.md', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('# RepoPilot Maintainer Report');
    expect(report).toContain('## Quick Review');
    expect(report).toContain('## Project Purpose Synthesis');
    expect(report).toContain('## Codebase Explanation');
    expect(report).toContain('## Trust Ledger');
    expect(report).toContain('## Branch and CI Context');
    expect(report).toContain('## Validation and Command Risk');
    expect(report).toContain('Evidence:');
  });

  it('generates report.json with trust and repository-understanding structure', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = generateReportJson(result);

    const parsed = JSON.parse(json);
    expect(parsed.repoName).toBe('sample-node-project');
    expect(parsed.languages).toBeInstanceOf(Array);
    expect(parsed.version).toBe('1.0.0');
    expect(parsed.trust).toBeDefined();
    expect(parsed.trust.observedFacts.length).toBeGreaterThan(0);
    expect(parsed.projectPurpose).toBeDefined();
    expect(parsed.projectPurpose.summary.length).toBeGreaterThan(50);
    expect(parsed.repositoryPurpose).toBeTypeOf('string');
    expect(parsed.repositoryRole).toBeTypeOf('string');
    expect(parsed.repositoryKind).toBeTypeOf('string');
    expect(parsed.codebaseExplanation).toBeTypeOf('string');
    expect(parsed.majorFunctionalAreas).toBeInstanceOf(Array);
    expect(parsed.likelyEntrypoints).toBeInstanceOf(Array);
  });

  it('CLAUDE.md includes escalation guidance for caution areas', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);

    expect(claudeMd).toContain('## Risk and Escalation');
    expect(claudeMd).toContain('migrations');
    expect(claudeMd).toContain('Stop and escalate when:');
  });

  it('minimal project CLAUDE.md still surfaces maintainer confirmations', async () => {
    const result = await analyze(fixturePath('sample-minimal'));
    const claudeMd = generateClaudeMd(result);

    expect(claudeMd).toContain('No test framework detected');
    expect(claudeMd).not.toContain('Purpose confidence is limited');
    expect(claudeMd).toMatch(/Purpose confidence is (low|medium)/);
  });
});

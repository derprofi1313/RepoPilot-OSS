import { describe, it, expect } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import { generateClaudeMd, generateReportMd } from '../../src/generators/index.js';
import { fixturePath } from '../helpers.js';

describe('CLAUDE.md behavior orientation', () => {
  it('focuses on operating behavior instead of repository inventory', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);

    expect(claudeMd).toContain('## Repository Purpose');
    expect(claudeMd).toContain('## Codebase Focus');
    expect(claudeMd).toContain('## Operating Rules');
    expect(claudeMd).toContain('## Trust Semantics');
    expect(claudeMd).toContain('## Validation and Command Policy');
    expect(claudeMd).toContain('## Risk and Escalation');

    expect(claudeMd).not.toContain('## Summary');
    expect(claudeMd).not.toContain('## Directory Structure');
    expect(claudeMd).not.toContain('Files scanned');
  });

  it('contains explicit uncertainty and broad-edit controls', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);

    expect(claudeMd).toContain('Use repository evidence before assumptions');
    expect(claudeMd).toContain('avoid broad refactors unless requested');
    expect(claudeMd).toContain('Stop and escalate when:');
    expect(claudeMd).toContain('Likely entrypoints:');
  });

  it('includes risk-aware command policy split', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);

    expect(claudeMd).toContain('### Read-only');
    expect(claudeMd).toContain('### Workspace-write');
    expect(claudeMd).toContain('### Destructive/high-impact');
  });

  it('avoids repeating project-purpose prose in trust section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);

    expect(claudeMd).not.toContain('Repository purpose synthesis generated');
  });

  it('surfaces CI context with explicit branch distinction', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);

    expect(claudeMd).toContain('CI context:');
    expect(claudeMd).toContain('Runs on pushes and pull requests.');
    expect(claudeMd).toContain('do not define the repository default branch');
    expect(claudeMd).not.toContain('pull_request');
  });
});

describe('report.md evidence orientation', () => {
  it('provides maintainers with quick review checkpoints and trust ledger', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('## Quick Review');
    expect(report).toContain('| Checkpoint | Status |');
    expect(report).toContain('## Project Purpose Synthesis');
    expect(report).toContain('## Codebase Explanation');
    expect(report).toContain('## Trust Ledger');
    expect(report).toContain('### Observed Facts');
    expect(report).toContain('### Inferred Conclusions');
    expect(report).toContain('### Maintainer Confirmations');
  });

  it('includes evidence traces and confidence labels', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('Evidence:');
    expect(report).toMatch(/\*\*(high|medium|low)\*\*/);
    expect(report).toContain('Confidence: **high**');
  });

  it('contains synthesized CI interpretation without parser residue', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('## Branch and CI Context');
    expect(report).toContain('Runs on pushes and pull requests.');
    expect(report).toContain('validation triggers, not proof of the repository default branch');
    expect(report).not.toContain('pull_request');
  });

  it('contains rigorous command risk classification table', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('## Validation and Command Risk');
    expect(report).toContain('| Command | Risk | Writes Workspace | Requires Maintainer Confirmation | Purpose |');
    expect(report).toContain('workspace-write');
    expect(report).toContain('read-only');
  });
});

describe('output separation of concerns', () => {
  it('keeps CLAUDE.md prescriptive and report.md audit-oriented', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);
    const report = generateReportMd(result);

    expect(claudeMd).toContain('## Operating Rules');
    expect(claudeMd).toContain('## Risk and Escalation');
    expect(claudeMd).not.toContain('## Quick Review');
    expect(claudeMd).not.toContain('| Checkpoint | Status |');
    expect(claudeMd).not.toContain('Major functional areas:');

    expect(report).toContain('## Quick Review');
    expect(report).toContain('Major functional areas:');
    expect(report).toContain('## Trust Ledger');
    expect(report).not.toContain('## Operating Rules');
  });

  it('renders trust semantics in both outputs with different fidelity', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);
    const report = generateReportMd(result);

    expect(claudeMd).toContain('## Trust Semantics');
    expect(report).toContain('## Trust Ledger');

    expect(claudeMd).not.toContain('Evidence:');
    expect(report).toContain('Evidence:');
  });
});

describe('command classification consistency', () => {
  it('never marks workspace-writing commands as safe read-only commands', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    const writingCommands = result.safeCommands.filter(command => command.writesToWorkspace);
    expect(writingCommands.length).toBeGreaterThan(0);
    for (const command of writingCommands) {
      expect(command.safe).toBe(false);
      expect(command.risk).not.toBe('read-only');
    }
  });

  it('keeps destructive commands gated behind maintainer confirmation', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    for (const command of result.safeCommands) {
      if (command.risk === 'destructive') {
        expect(command.requiresConfirmation).toBe(true);
      }
    }
  });
});

import { describe, it, expect } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import { generateClaudeMd } from '../../src/generators/index.js';
import type { AITarget } from '../../src/generators/index.js';
import { fixturePath } from '../helpers.js';

describe('target differentiation', () => {
  it('claude and cursor outputs have different structures', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result, 'claude');
    const cursor = generateClaudeMd(result, 'cursor');

    expect(claude).toContain('## Trust Semantics');
    expect(claude).toContain('## Operating Rules');
    expect(claude).toContain('## Validation and Command Policy');
    expect(claude).toContain('## Codebase Focus');

    expect(cursor).toContain('## Rules');
    expect(cursor).toContain('## Verification');
    expect(cursor).not.toContain('## Trust Semantics');
    expect(cursor).not.toContain('## Operating Rules');
  });

  it('codex output is task-oriented with risk split', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const codex = generateClaudeMd(result, 'codex');

    expect(codex).toContain('## Read-Only Commands');
    expect(codex).toContain('## Mutating or Stateful Commands');
    expect(codex).toContain('## Verification');
    expect(codex).toContain('## Context Files');

    expect(codex).not.toContain('## Trust Semantics');
    expect(codex).not.toContain('## Risk and Escalation');
  });

  it('copilot output stays brief and convention-focused', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const copilot = generateClaudeMd(result, 'copilot');

    expect(copilot).toContain('## Project Context');
    expect(copilot).toContain('## Coding Guidelines');
    expect(copilot).not.toContain('## Validation Scope');
    expect(copilot).not.toContain('## Command Risk Policy');
  });

  it('all targets produce valid non-empty output', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const targets: AITarget[] = ['claude', 'cursor', 'copilot', 'codex', 'windsurf', 'generic'];

    for (const target of targets) {
      const output = generateClaudeMd(result, target);
      expect(output.length).toBeGreaterThan(100);
      expect(output).toContain('sample-node-project');
    }
  });

  it('no two targets produce identical output', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const targets: AITarget[] = ['claude', 'cursor', 'copilot', 'codex', 'windsurf', 'generic'];
    const outputs = targets.map(t => generateClaudeMd(result, t));

    for (let i = 0; i < outputs.length; i++) {
      for (let j = i + 1; j < outputs.length; j++) {
        expect(outputs[i]).not.toBe(outputs[j]);
      }
    }
  });

  it('claude output is the most comprehensive', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const targets: AITarget[] = ['claude', 'cursor', 'copilot', 'codex', 'windsurf', 'generic'];
    const outputs = targets.map(t => ({ target: t, length: generateClaudeMd(result, t).length }));

    const claudeLength = outputs.find(o => o.target === 'claude')!.length;
    for (const other of outputs) {
      if (other.target !== 'claude') {
        expect(claudeLength).toBeGreaterThan(other.length);
      }
    }
  });

  it('cursor and windsurf share rules format but have different labels', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const cursor = generateClaudeMd(result, 'cursor');
    const windsurf = generateClaudeMd(result, 'windsurf');

    expect(cursor).toContain('## Rules');
    expect(windsurf).toContain('## Rules');

    expect(cursor).toContain('Cursor');
    expect(windsurf).toContain('Windsurf');
  });
});

describe('CI trigger formatting', () => {
  it('renders CI summaries as clean language, not parser residue', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result, 'claude');

    expect(claude).toContain('Runs on pushes and pull requests.');
    expect(claude).not.toContain('pull_request');
    expect(claude).not.toContain('workflow_dispatch');
  });
});

describe('report.md trust audit', () => {
  it('contains trust-ledger reasoning sections', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const { generateReportMd } = await import('../../src/generators/report-md.js');
    const report = generateReportMd(result);

    expect(report).toContain('## Trust Ledger');
    expect(report).toContain('### Observed Facts');
    expect(report).toContain('### Inferred Conclusions');
    expect(report).toContain('### Maintainer Confirmations');
  });

  it('shows confidence levels for trust entries', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const { generateReportMd } = await import('../../src/generators/report-md.js');
    const report = generateReportMd(result);

    expect(report).toMatch(/\*\*(high|medium|low)\*\*/);
  });
});

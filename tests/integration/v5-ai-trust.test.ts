import { describe, it, expect } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import { generateClaudeMd, generateReportMd, generateReportJson } from '../../src/generators/index.js';
import { fixturePath } from '../helpers.js';

describe('trust model with AI synthesis separation', () => {
  it('never places AI synthesis output in observed facts', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    // In static mode, there should be no AI-related entries in observed facts
    for (const entry of result.trust.observedFacts) {
      expect(entry.statement.toLowerCase()).not.toContain('ai-assisted');
      expect(entry.statement.toLowerCase()).not.toContain('ai synthesis');
      expect(entry.statement.toLowerCase()).not.toContain('llm');
    }
  });

  it('sets synthesisSource to static when no AI config is provided', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.aiAnalysis.enabled).toBe(false);
    expect(result.aiAnalysis.synthesisSource).toBe('static');
    expect(result.aiAnalysis.provider).toBeNull();
    expect(result.aiAnalysis.model).toBeNull();
    expect(result.aiAnalysis.synthesisTimestamp).toBeNull();
  });

  it('repository understanding has synthesisSource field', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.repositoryUnderstanding).not.toBeNull();
    expect(result.repositoryUnderstanding!.synthesisSource).toBe('static');
  });

  it('report.md includes analysis mode section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('## Analysis Mode');
    expect(report).toContain('Static analysis only');
  });

  it('report.md includes synthesis source in purpose section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('Synthesis:');
    expect(report).toContain('Static analysis only');
  });

  it('report.json includes AI metadata fields', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));

    expect(json.aiAssistedAnalysisEnabled).toBe(false);
    expect(json.aiProvider).toBeNull();
    expect(json.aiModel).toBeNull();
    expect(json.synthesisSource).toBe('static');
    expect(json.aiKeyInsights).toEqual([]);
    expect(json.aiArchitecturalObservations).toEqual([]);
    expect(json.aiRiskAreas).toEqual([]);
    expect(json.aiUncertaintyNotes).toEqual([]);
  });

  it('report.json includes all required structured fields', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));

    // All required fields from the spec
    expect(json).toHaveProperty('aiAssistedAnalysisEnabled');
    expect(json).toHaveProperty('aiProvider');
    expect(json).toHaveProperty('aiModel');
    expect(json).toHaveProperty('synthesisSource');
    expect(json).toHaveProperty('repositoryPurpose');
    expect(json).toHaveProperty('repositoryKind');
    expect(json).toHaveProperty('repositoryRole');
    expect(json).toHaveProperty('codebaseExplanation');
    expect(json).toHaveProperty('majorFunctionalAreas');
    expect(json).toHaveProperty('likelyEntrypoints');
    expect(json).toHaveProperty('centralModules');
    expect(json).toHaveProperty('architecturalConfidence');
    expect(json).toHaveProperty('evidenceReferences');
    expect(json).toHaveProperty('observedSignals');
    expect(json).toHaveProperty('synthesizedSignals');
    expect(json).toHaveProperty('reviewNotes');
    expect(json).toHaveProperty('aiUncertaintyNotes');
  });

  it('quick review table includes synthesis source', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('| Synthesis source | static |');
  });
});

describe('CLAUDE.md synthesis labeling', () => {
  it('does not add synthesis label in static-only mode', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);

    // In static mode, no AI synthesis labels should appear
    expect(claude).not.toContain('AI-assisted content');
    expect(claude).not.toContain('Synthesis source: `hybrid`');
  });

  it('preserves all existing CLAUDE.md sections', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);

    expect(claude).toContain('## Repository Purpose');
    expect(claude).toContain('## Codebase Focus');
    expect(claude).toContain('## Operating Rules');
    expect(claude).toContain('## Trust Semantics');
    expect(claude).toContain('## Validation and Command Policy');
    expect(claude).toContain('## Risk and Escalation');
  });
});

describe('fixture/example detection with trust preservation', () => {
  it('identifies fixture repositories and avoids misclassification as products', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.repositoryUnderstanding).not.toBeNull();
    expect(['fixture', 'test-harness', 'example']).toContain(
      result.repositoryUnderstanding!.repositoryKind
    );
    expect(result.repositoryUnderstanding!.repositoryPurpose.toLowerCase()).not.toContain(
      'production product'
    );
  });

  it('prevents confusing scanned repo with the analyzer tool', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.repositoryUnderstanding).not.toBeNull();
    // The fixture should be recognized as a fixture, not described as RepoPilot itself
    expect(result.repositoryUnderstanding!.repositoryPurpose.toLowerCase()).not.toContain(
      'developer/tooling repository'
    );
  });
});

describe('output usefulness quality', () => {
  it('purpose summary is multi-sentence and specific', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const purpose = result.repositoryUnderstanding!.repositoryPurpose;

    // Count sentences
    const sentences = purpose.split(/[.!?]+/).filter(s => s.trim().length > 0);
    expect(sentences.length).toBeGreaterThanOrEqual(2);

    // Should be specific, not generic
    expect(purpose.length).toBeGreaterThan(100);
  });

  it('codebase explanation references actual files', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const explanation = result.repositoryUnderstanding!.codebaseExplanation;

    // Should reference real code paths
    expect(explanation).toContain('`');
    expect(explanation.length).toBeGreaterThan(100);
  });

  it('uncertainty is surfaced when evidence is weak', async () => {
    const result = await analyze(fixturePath('sample-minimal'));

    expect(result.repositoryUnderstanding).not.toBeNull();
    expect(result.repositoryUnderstanding!.uncertaintyNotes.length).toBeGreaterThan(0);
    expect(result.repositoryUnderstanding!.architecturalConfidence).not.toBe('high');
  });

  it('report.md does not contain raw parser residue', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    // No raw YAML or JSON fragments
    expect(report).not.toContain('pull_request');
    expect(report).not.toContain('"push"');
    expect(report).not.toContain('[push,');
  });
});

import { describe, it, expect } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import { generateReportJson } from '../../src/generators/index.js';
import { fixturePath } from '../helpers.js';

function sentenceCount(text: string): number {
  return text
    .split(/[.!?]+/)
    .map(part => part.trim())
    .filter(Boolean).length;
}

describe('repository understanding synthesis', () => {
  it('identifies fixture/test-target repositories instead of misclassifying them as tooling', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const understanding = result.repositoryUnderstanding;

    expect(understanding).not.toBeNull();
    expect(['fixture', 'test-harness', 'example']).toContain(understanding!.repositoryKind);
    expect(understanding!.repositoryPurpose.toLowerCase()).not.toContain('developer/tooling repository');
    expect(understanding!.repositoryPurpose.toLowerCase()).toContain('not the analyzer implementation itself');
  });

  it('produces multi-sentence, evidence-grounded purpose summaries when signals are strong', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const purpose = result.projectPurpose;

    expect(purpose).not.toBeNull();
    expect(purpose!.confidence).toBe('high');
    expect(sentenceCount(purpose!.summary)).toBeGreaterThanOrEqual(3);
    expect(purpose!.observedSignals.length).toBeGreaterThanOrEqual(4);
    expect(purpose!.evidence.length).toBeGreaterThan(0);
  });

  it('synthesizes a codebase explanation that references real modules and signals', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const understanding = result.repositoryUnderstanding;

    expect(understanding).not.toBeNull();
    expect(understanding!.codebaseExplanation).toContain('`src/index.ts`');
    expect(understanding!.codebaseExplanation.toLowerCase()).toContain('migration');
    expect(understanding!.codebaseExplanation.toLowerCase()).toContain('ci');
    expect(understanding!.majorFunctionalAreas.length).toBeGreaterThanOrEqual(2);
    expect(understanding!.likelyEntrypoints.length).toBeGreaterThan(0);
  });

  it('uses cautious wording when evidence is weak', async () => {
    const result = await analyze(fixturePath('sample-minimal'));
    const purpose = result.projectPurpose;

    expect(purpose).not.toBeNull();
    expect(purpose!.confidence).toBe('low');
    expect(purpose!.summary).toMatch(/limited|uncertain|partial|cautious/i);
    expect(purpose!.uncertaintyNote).toBeDefined();
  });

  it('avoids repetitive template phrasing across different repositories', async () => {
    const nodeResult = await analyze(fixturePath('sample-node-project'));
    const pythonResult = await analyze(fixturePath('sample-python-project'));

    const nodeFirstSentence = nodeResult.projectPurpose!.summary.split(/[.!?]+/)[0].trim();
    const pythonFirstSentence = pythonResult.projectPurpose!.summary.split(/[.!?]+/)[0].trim();

    expect(nodeFirstSentence.length).toBeGreaterThan(20);
    expect(pythonFirstSentence.length).toBeGreaterThan(20);
    expect(nodeFirstSentence).not.toBe(pythonFirstSentence);
  });

  it('includes structured repository-understanding fields in report.json', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const reportJson = JSON.parse(generateReportJson(result));

    expect(reportJson.repositoryPurpose).toBeTypeOf('string');
    expect(reportJson.repositoryRole).toBeTypeOf('string');
    expect(reportJson.repositoryKind).toMatch(/product|service|library|cli|fixture|example|test-harness|tooling|unknown/);
    expect(reportJson.codebaseExplanation).toBeTypeOf('string');
    expect(Array.isArray(reportJson.majorFunctionalAreas)).toBe(true);
    expect(Array.isArray(reportJson.likelyEntrypoints)).toBe(true);
    expect(reportJson.architecturalConfidence).toMatch(/high|medium|low/);
    expect(Array.isArray(reportJson.evidenceReferences)).toBe(true);
    expect(Array.isArray(reportJson.reviewNotes)).toBe(true);
    expect(Array.isArray(reportJson.aiUncertaintyNotes)).toBe(true);
  });
});

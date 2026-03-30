import { describe, it, expect } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import { generateClaudeMd, generateReportMd } from '../../src/generators/index.js';
import { fixturePath } from '../helpers.js';

const INFERENCE_MARKERS = /\b(appears|likely|inferred|synthesi[sz]ed|plausible|may)\b/i;

describe('trust semantics quality', () => {
  it('keeps observed facts free from inferential wording', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.trust.observedFacts.length).toBeGreaterThan(0);
    for (const entry of result.trust.observedFacts) {
      expect(entry.statement).not.toMatch(INFERENCE_MARKERS);
    }
  });

  it('keeps inferred conclusions explicitly interpretive', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.trust.inferredConclusions.length).toBeGreaterThan(0);
    expect(
      result.trust.inferredConclusions.some(entry => INFERENCE_MARKERS.test(entry.statement))
    ).toBe(true);
  });

  it('tracks maintainer confirmations as low-confidence blocking items', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.trust.maintainerConfirmations.length).toBeGreaterThan(0);
    for (const entry of result.trust.maintainerConfirmations) {
      expect(entry.confidence).toBe('low');
    }
  });

  it('renders CI branch/default-branch distinction in both report and CLAUDE outputs', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);
    const report = generateReportMd(result);

    expect(claude).toContain('do not define the repository default branch');
    expect(report).toContain('validation triggers, not proof of the repository default branch');
  });

  it('keeps repository-understanding observed and synthesized signals separated', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const understanding = result.repositoryUnderstanding;

    expect(understanding).not.toBeNull();
    for (const signal of understanding!.observedSignals) {
      expect(signal).not.toMatch(INFERENCE_MARKERS);
    }
    expect(understanding!.synthesizedSignals.length).toBeGreaterThan(0);
    // Synthesized signals are interpretive by position; they may or may not use inference vocabulary
    // The important contract is that observed signals don't use inference markers
  });
});

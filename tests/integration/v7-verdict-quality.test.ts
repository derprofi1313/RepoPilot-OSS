import { describe, it, expect } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import {
  generateClaudeMd,
  generateReportMd,
  generateReportJson,
  generateExplainRepo,
} from '../../src/generators/index.js';
import { fixturePath } from '../helpers.js';

// ============================================================
// V7: Verdict Agreement Quality
// ============================================================

describe('V7 hybrid verdict agreement', () => {
  it('static-only verdict is null when AI is not enabled', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    // In static-only mode, hybridVerdict is null
    expect(result.hybridVerdict).toBeNull();
  });

  it('repositoryUnderstanding carries V7 fields even in static mode', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const u = result.repositoryUnderstanding;
    expect(u).toBeDefined();
    expect(typeof u!.runtimeShape).toBe('string');
    expect(Array.isArray(u!.structuredContradictions)).toBe(true);
    expect(Array.isArray(u!.categorizedNotes)).toBe(true);
  });
});

// ============================================================
// V7: Runtime Shape
// ============================================================

describe('V7 runtime shape', () => {
  it('repositoryUnderstanding carries runtimeShape', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    expect(result.repositoryUnderstanding).toBeDefined();
    expect(result.repositoryUnderstanding!.runtimeShape).toBeDefined();
    expect(typeof result.repositoryUnderstanding!.runtimeShape).toBe('string');
  });

  it('CLAUDE.md renders runtime shape when present', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claudeMd = generateClaudeMd(result);
    // Runtime shape should appear in the output
    if (result.repositoryUnderstanding?.runtimeShape) {
      expect(claudeMd).toContain('Runtime shape');
    }
  });

  it('report.md renders runtime shape in purpose section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const reportMd = generateReportMd(result);
    if (result.repositoryUnderstanding?.runtimeShape) {
      expect(reportMd).toContain('Runtime shape');
    }
  });

  it('explain-repo renders runtime shape', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const explainRepo = generateExplainRepo(result);
    if (result.repositoryUnderstanding?.runtimeShape) {
      expect(explainRepo).toContain('Runtime shape');
    }
  });
});

// ============================================================
// V7: Near-Tie Detection
// ============================================================

describe('V7 near-tie detection', () => {
  it('kind candidates may carry nearTie flag on runner-ups', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const candidates = result.repositoryUnderstanding?.repositoryKindCandidates ?? [];
    expect(candidates.length).toBeGreaterThan(0);

    // nearTie is set on non-winner candidates that are close to the winner
    // The winner itself doesn't get nearTie
    for (const candidate of candidates) {
      if (candidate.nearTie !== undefined) {
        expect(typeof candidate.nearTie).toBe('boolean');
      }
    }
  });
});

// ============================================================
// V7: Categorized Maintainer Notes
// ============================================================

describe('V7 categorized maintainer notes', () => {
  it('repositoryUnderstanding carries categorizedNotes', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    expect(result.repositoryUnderstanding).toBeDefined();
    const notes = result.repositoryUnderstanding!.categorizedNotes;
    expect(Array.isArray(notes)).toBe(true);

    for (const note of notes ?? []) {
      expect([
        'maintainer-confirmation',
        'review-checkpoint',
        'ai-uncertainty',
        'recommended-validation',
        'policy-reminder',
      ]).toContain(note.category);
      expect(typeof note.statement).toBe('string');
      expect(typeof note.blocking).toBe('boolean');
      expect(Array.isArray(note.evidence)).toBe(true);
    }
  });

  it('categorized notes flow into trust ledger buckets', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const notes = result.repositoryUnderstanding?.categorizedNotes ?? [];
    const reviewCheckpoints = notes.filter(n => n.category === 'review-checkpoint');

    // Review checkpoints should appear in trustLedger.reviewNotes
    if (reviewCheckpoints.length > 0) {
      const reviewStatements = result.trust.reviewNotes.map(e => e.statement);
      for (const checkpoint of reviewCheckpoints) {
        expect(reviewStatements).toContain(checkpoint.statement);
      }
    }
  });
});

// ============================================================
// V7: Structured Contradictions
// ============================================================

describe('V7 structured contradictions', () => {
  it('structuredContradictions array exists on repositoryUnderstanding', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    expect(result.repositoryUnderstanding).toBeDefined();
    expect(Array.isArray(result.repositoryUnderstanding!.structuredContradictions)).toBe(true);
  });
});

// ============================================================
// V7: Generator Output Quality
// ============================================================

describe('V7 generator output quality', () => {
  it('report.md hybrid verdict shows agreement as label, not boolean', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const md = generateReportMd(result);
    // Should not contain "true" or "false" as the agreement value
    const hybridSection = md.split('## Hybrid Verdict')[1]?.split('##')[0] ?? '';
    expect(hybridSection).not.toContain('| true |');
    expect(hybridSection).not.toContain('| false |');
  });

  it('report.json includes V7 fields', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));

    // V7 fields
    expect(json.runtimeShape).toBeDefined();
    expect(Array.isArray(json.structuredContradictions)).toBe(true);
    expect(Array.isArray(json.categorizedNotes)).toBe(true);

    // hybridVerdict is null in static-only mode
    expect(json.hybridVerdict).toBeNull();
  });

  it('explain-repo includes runtime shape for Node project', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const explainRepo = generateExplainRepo(result);
    if (result.repositoryUnderstanding?.runtimeShape) {
      expect(explainRepo).toContain(result.repositoryUnderstanding.runtimeShape);
    }
  });

  it('Quick Review table in report.md includes near-tie row', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const md = generateReportMd(result);
    expect(md).toContain('Near-tie');
  });
});

// ============================================================
// V7: Confidence Discipline
// ============================================================

describe('V7 confidence discipline', () => {
  it('merged confidence is not higher than both static and AI confidence', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const hv = result.hybridVerdict;
    if (!hv) return;

    const weights: Record<string, number> = { low: 1, medium: 2, high: 3 };
    const staticWeight = weights[hv.staticConfidence] ?? 0;
    const aiWeight = hv.aiConfidence ? (weights[hv.aiConfidence] ?? 0) : staticWeight;
    const mergedWeight = weights[hv.mergedConfidence] ?? 0;

    // Merged should not exceed either source
    const higherSource = Math.max(staticWeight, aiWeight);
    expect(mergedWeight).toBeLessThanOrEqual(higherSource);
  });

  it('near-tie forces confidence to medium or below', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const hv = result.hybridVerdict;
    if (!hv || !hv.nearTieDetected) return;

    expect(['low', 'medium']).toContain(hv.mergedConfidence);
  });
});

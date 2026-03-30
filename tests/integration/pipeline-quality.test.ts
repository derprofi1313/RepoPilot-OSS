import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import {
  buildRepositoryInventory,
  validateCoverageConsistency,
} from '../../src/ai/repository-inventory.js';
import {
  collectGenuineContradictions,
  collectAmbiguityIssues,
  collectInternalIssues,
  collectStructuredContradictions,
  createTypedContradiction,
} from '../../src/output-normalization.js';
import {
  generateReportMd,
  generateReportJson,
  generateClaudeMd,
  generateExplainRepo,
} from '../../src/generators/index.js';
import { synthesizeTrustLedger } from '../../src/analyzers/index.js';
import { fixturePath, fixtureContext, createMockContext } from '../helpers.js';
import type {
  AnalysisResult,
  ContradictionType,
  RepositoryFileKind,
  RepositoryKind,
  StructuredContradiction,
} from '../../src/types.js';

// ============================================================
// 1. Coverage / Read-Trace / Evidence Consistency
// ============================================================

describe('coverage consistency', () => {
  it('all coverage metrics reconcile for sample-node-project', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const issues = validateCoverageConsistency(result.repositoryInventory);
    expect(issues).toEqual([]);
  });

  it('all coverage metrics reconcile for sample-python-project', async () => {
    const result = await analyze(fixturePath('sample-python-project'));
    const issues = validateCoverageConsistency(result.repositoryInventory);
    expect(issues).toEqual([]);
  });

  it('all coverage metrics reconcile for sample-minimal', async () => {
    const result = await analyze(fixturePath('sample-minimal'));
    const issues = validateCoverageConsistency(result.repositoryInventory);
    expect(issues).toEqual([]);
  });

  it('filesSelectedForDeepReading equals sum of full + partial + summary', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const cs = result.repositoryInventory.coverageSummary;
    expect(cs.filesSelectedForDeepReading).toBe(
      cs.filesFullyRead + cs.filesPartiallyRead + cs.filesSummarized,
    );
  });

  it('readTrace has one entry per classified file', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const inv = result.repositoryInventory;
    expect(inv.readTrace.length).toBe(inv.classifiedFiles.length);
  });

  it('readTrace readModes match classified file readModes', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const traceMap = new Map(result.repositoryInventory.readTrace.map(t => [t.path, t.readMode]));
    for (const file of result.repositoryInventory.classifiedFiles) {
      expect(traceMap.get(file.path)).toBe(file.readMode);
    }
  });

  it('chunksPrepared matches preparedChunks array length', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const cs = result.repositoryInventory.coverageSummary;
    expect(cs.chunksPrepared).toBe(result.repositoryInventory.preparedChunks.length);
  });

  it('every prepared chunk references an existing classified file', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const filePaths = new Set(result.repositoryInventory.classifiedFiles.map(f => f.path));
    for (const chunk of result.repositoryInventory.preparedChunks) {
      expect(filePaths.has(chunk.filePath)).toBe(true);
    }
  });

  it('readPlan items do not contain skip-mode entries', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    for (const item of result.repositoryInventory.readPlan.items) {
      expect(item.readMode).not.toBe('skip');
    }
  });

  it('filesDeliveredToAI is 0 before AI delivery marking', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    // Without AI config, delivery should not be marked
    expect(result.repositoryInventory.coverageSummary.filesDeliveredToAI).toBe(0);
    expect(result.repositoryInventory.coverageSummary.chunksDeliveredToAI).toBe(0);
  });
});

// ============================================================
// 2. Small-Repo Full-Read Behavior
// ============================================================

describe('small-repo full-read behavior', () => {
  it('small repos have fullReadFeasible=true', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    expect(result.repositoryInventory.coverageSummary.fullReadFeasible).toBe(true);
    expect(result.repositoryInventory.repositoryScale).toBe('small');
  });

  it('no meaningful file is skipped when fullReadFeasible is true', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const cs = result.repositoryInventory.coverageSummary;
    if (cs.fullReadFeasible) {
      const meaningfulSkipped = result.repositoryInventory.classifiedFiles.filter(
        f => f.relevant && f.text && f.readMode === 'skip',
      );
      expect(meaningfulSkipped).toEqual([]);
    }
  });

  it('claims of full read match actual coverage for small repos', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const cs = result.repositoryInventory.coverageSummary;
    if (cs.fullReadFeasible) {
      // All meaningful files should be selected for reading
      expect(cs.filesSelectedForDeepReading).toBe(cs.meaningfulFiles);
    }
  });

  it('evidence pack includes all meaningful files for small repos', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    if (result.repositoryInventory.coverageSummary.fullReadFeasible && result.evidencePack) {
      const meaningfulPaths = new Set(
        result.repositoryInventory.classifiedFiles
          .filter(f => f.relevant && f.text)
          .map(f => f.path),
      );
      const evidencePaths = new Set(result.evidencePack.entries.map(e => e.path));
      // At minimum, high-importance files should all be in the evidence pack
      const highImportance = result.repositoryInventory.classifiedFiles.filter(
        f => f.relevant && f.text && f.importanceScore >= 55,
      );
      for (const file of highImportance) {
        expect(evidencePaths.has(file.path)).toBe(true);
      }
    }
  });
});

// ============================================================
// 3. File Classification Quality
// ============================================================

describe('file classification quality', () => {
  it('classifies vitest.config.ts as configuration, not unknown', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const file = result.repositoryInventory.classifiedFiles.find(f => f.path === 'vitest.config.ts');
    expect(file).toBeDefined();
    expect(file!.kind).toBe('configuration');
    expect(file!.role).toBe('configuration');
  });

  it('classifies eslint.config.js as configuration, not unknown', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const file = result.repositoryInventory.classifiedFiles.find(f => f.path === 'eslint.config.js');
    expect(file).toBeDefined();
    expect(file!.kind).toBe('configuration');
  });

  it('classifies tsconfig.json as configuration, not unknown', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const file = result.repositoryInventory.classifiedFiles.find(f => f.path === 'tsconfig.json');
    expect(file).toBeDefined();
    expect(file!.kind).toBe('configuration');
  });

  it('no obvious config files are classified as unknown', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const unknowns = result.repositoryInventory.classifiedFiles.filter(f => f.kind === 'unknown');
    const obviousConfigPatterns = [
      /vitest\.config/i, /jest\.config/i, /eslint/i, /prettier/i, /tsconfig/i,
      /webpack\.config/i, /babel\.config/i, /rollup\.config/i,
      /\.editorconfig/i, /\.gitignore/i, /\.env/i,
    ];
    for (const unknown of unknowns) {
      for (const pattern of obviousConfigPatterns) {
        expect(pattern.test(unknown.path)).toBe(false);
      }
    }
  });

  it('every classified file has a classificationReason', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    for (const file of result.repositoryInventory.classifiedFiles) {
      expect(file.classificationReason).toBeTruthy();
      expect(file.classificationReason.length).toBeGreaterThan(5);
    }
  });

  it('classifies common config files correctly via mock context', async () => {
    const configFiles: Array<[string, RepositoryFileKind]> = [
      ['vitest.config.ts', 'configuration'],
      ['jest.config.js', 'configuration'],
      ['eslint.config.mjs', 'configuration'],
      ['.eslintrc.json', 'configuration'],
      ['.prettierrc', 'configuration'],
      ['tsconfig.json', 'configuration'],
      ['tsconfig.build.json', 'configuration'],
      ['webpack.config.js', 'configuration'],
      ['babel.config.js', 'configuration'],
      ['postcss.config.js', 'configuration'],
      ['tailwind.config.ts', 'configuration'],
      ['docker-compose.yml', 'configuration'],
      ['.gitignore', 'configuration'],
      ['.editorconfig', 'configuration'],
      ['.nvmrc', 'configuration'],
      ['Makefile', 'configuration'],
      ['.changeset/config.json', 'configuration'],
      ['turbo.json', 'configuration'],
      ['biome.json', 'configuration'],
      ['.husky/pre-commit', 'configuration'],
      ['renovate.json', 'configuration'],
      ['netlify.toml', 'configuration'],
      ['vercel.json', 'configuration'],
    ];

    const files: Record<string, string> = {};
    for (const [name] of configFiles) {
      files[name] = '// config';
    }
    files['src/index.ts'] = 'export default {}';
    files['package.json'] = '{"name": "test"}';

    const ctx = createMockContext(files);
    const inventory = await buildRepositoryInventory(ctx);

    for (const [name, expectedKind] of configFiles) {
      const file = inventory.classifiedFiles.find(f => f.path === name);
      expect(file, `${name} should be in inventory`).toBeDefined();
      expect(file!.kind, `${name} should be ${expectedKind}, got ${file!.kind}`).toBe(expectedKind);
    }
  });

  it('classification summary does not have a dominant unknown bucket', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const summary = result.repositoryInventory.classificationSummary;
    const unknownCount = summary.find(s => s.role === 'unknown')?.count ?? 0;
    const totalCount = summary.reduce((sum, s) => sum + s.count, 0);
    // Unknown should be less than 20% of total files
    expect(unknownCount / totalCount).toBeLessThan(0.2);
  });
});

// ============================================================
// 4. Contradiction Type Normalization
// ============================================================

describe('contradiction type normalization', () => {
  it('near-ties are not treated as contradictions', () => {
    const nearTie = createTypedContradiction({
      type: 'near-tie',
      dimension: 'repository-kind',
      staticClaim: 'tooling',
      aiClaim: 'library',
      finalClaim: 'tooling',
      evidence: [],
      severity: 'medium',
      maintainerReviewRequired: true,
      confidenceMustBeReduced: true,
      resolutionNote: 'Near-tie between candidates',
      blocksTrust: false,
    });

    expect(nearTie.type).toBe('near-tie');
    expect(nearTie.blocksTrust).toBe(false);

    // When filtered, near-ties should appear in ambiguity, not genuine contradictions
    const mockResult = {
      hybridVerdict: { structuredContradictions: [nearTie] },
      repositoryUnderstanding: { structuredContradictions: [] },
    } as any;

    expect(collectGenuineContradictions(mockResult)).toEqual([]);
    expect(collectAmbiguityIssues(mockResult)).toEqual([nearTie]);
  });

  it('model overreach is not treated as a contradiction', () => {
    const overreach = createTypedContradiction({
      type: 'model-overreach',
      dimension: 'confidence-level',
      staticClaim: 'low',
      aiClaim: 'high',
      finalClaim: 'medium',
      evidence: [],
      severity: 'medium',
      maintainerReviewRequired: false,
      confidenceMustBeReduced: true,
      resolutionNote: null,
    });

    expect(overreach.type).toBe('model-overreach');

    const mockResult = {
      hybridVerdict: { structuredContradictions: [overreach] },
      repositoryUnderstanding: { structuredContradictions: [] },
    } as any;

    expect(collectGenuineContradictions(mockResult)).toEqual([]);
  });

  it('genuine static-vs-AI contradiction is properly categorized', () => {
    const genuine = createTypedContradiction({
      type: 'static-vs-ai-contradiction',
      dimension: 'repository-kind',
      staticClaim: 'library',
      aiClaim: 'service',
      finalClaim: 'service',
      evidence: ['package.json'],
      severity: 'high',
      maintainerReviewRequired: true,
      confidenceMustBeReduced: true,
      resolutionNote: null,
    });

    expect(genuine.type).toBe('static-vs-ai-contradiction');
    expect(genuine.blocksTrust).toBe(true);

    const mockResult = {
      hybridVerdict: { structuredContradictions: [genuine] },
      repositoryUnderstanding: { structuredContradictions: [] },
    } as any;

    expect(collectGenuineContradictions(mockResult)).toEqual([genuine]);
    expect(collectAmbiguityIssues(mockResult)).toEqual([]);
  });

  it('trust-adjustment has low severity and does not block trust', () => {
    const adjustment = createTypedContradiction({
      type: 'trust-adjustment',
      dimension: 'confidence-level',
      staticClaim: 'high',
      aiClaim: 'low',
      finalClaim: 'Static preferred.',
      evidence: [],
      severity: 'low',
      maintainerReviewRequired: false,
      confidenceMustBeReduced: false,
      resolutionNote: null,
    });

    expect(adjustment.blocksTrust).toBe(false);
  });

  it('all contradiction types have humanSummary', () => {
    const types: ContradictionType[] = [
      'static-vs-ai-contradiction',
      'near-tie',
      'classification-quality-issue',
      'evidence-insufficiency',
      'trust-adjustment',
      'renderer-data-inconsistency',
      'model-overreach',
      'internal-analysis-inconsistency',
    ];
    for (const type of types) {
      const c = createTypedContradiction({
        type,
        dimension: 'test',
        staticClaim: 'a',
        aiClaim: 'b',
        finalClaim: 'c',
        evidence: [],
        severity: 'low',
        maintainerReviewRequired: false,
        confidenceMustBeReduced: false,
        resolutionNote: null,
      });
      expect(c.humanSummary).toBeTruthy();
      expect(c.humanSummary.length).toBeGreaterThan(10);
    }
  });
});

// ============================================================
// 5. Renderer Consistency with Structured Analysis
// ============================================================

describe('renderer consistency', () => {
  it('report.md references coverage metrics from inventory, not invented numbers', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);
    const cs = result.repositoryInventory.coverageSummary;

    expect(report).toContain(`Files fully read | ${cs.filesFullyRead}`);
    expect(report).toContain(`Files partially read | ${cs.filesPartiallyRead}`);
    expect(report).toContain(`Files summarized | ${cs.filesSummarized}`);
    expect(report).toContain(`Chunks prepared | ${cs.chunksPrepared}`);
  });

  it('report.json coverage matches inventory coverage', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));

    expect(json.fileCoverageSummary.filesFullyRead).toBe(
      result.repositoryInventory.coverageSummary.filesFullyRead,
    );
    expect(json.fileCoverageSummary.filesPartiallyRead).toBe(
      result.repositoryInventory.coverageSummary.filesPartiallyRead,
    );
    expect(json.fileCoverageSummary.filesSummarized).toBe(
      result.repositoryInventory.coverageSummary.filesSummarized,
    );
    expect(json.fileCoverageSummary.chunksPrepared).toBe(
      result.repositoryInventory.coverageSummary.chunksPrepared,
    );
  });

  it('no ghost evidence: all evidence references trace back to real files', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    if (!result.repositoryUnderstanding) return;

    const allFilePaths = new Set(result.repositoryInventory.classifiedFiles.map(f => f.path));
    for (const ref of result.repositoryUnderstanding.evidenceReferences) {
      if (ref.source === 'direct-file-read' || ref.source === 'chunk-read' || ref.source === 'inventory-metadata') {
        expect(allFilePaths.has(ref.path), `Evidence reference ${ref.path} is not in inventory`).toBe(true);
      }
    }
  });

  it('CLAUDE.md does not expose internal noise or raw objects', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);

    expect(claude).not.toContain('[object Object]');
    expect(claude).not.toContain('undefined');
    expect(claude).not.toContain('NaN');
    // Should have actual repo content
    expect(claude).toContain(result.repoName);
  });

  it('report.md does not expose internal noise or raw objects', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).not.toContain('[object Object]');
    expect(report).not.toContain('undefined |');
    expect(report).not.toContain('| NaN');
  });
});

// ============================================================
// 6. Repository Kind / Role / Runtime Shape Separation
// ============================================================

describe('repo kind/role/shape separation', () => {
  it('repositoryUnderstanding has distinct kind, role, and runtimeShape', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const u = result.repositoryUnderstanding!;

    expect(u.repositoryKind).toBeTruthy();
    expect(u.repositoryRole).toBeTruthy();
    expect(u.runtimeShape).toBeTruthy();
    // They should not all be the same string
    expect(u.repositoryKind).not.toBe(u.repositoryRole);
  });

  it('kind candidates have scores and reasoning', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const u = result.repositoryUnderstanding!;

    expect(u.repositoryKindCandidates.length).toBeGreaterThan(0);
    for (const candidate of u.repositoryKindCandidates) {
      expect(candidate.kind).toBeTruthy();
      expect(typeof candidate.score).toBe('number');
      expect(candidate.reasoning.length).toBeGreaterThan(0);
    }
  });

  it('winning kind candidate has highest score', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const u = result.repositoryUnderstanding!;
    const sorted = [...u.repositoryKindCandidates].sort((a, b) => b.score - a.score);
    expect(sorted[0].kind).toBe(u.repositoryKind);
  });
});

// ============================================================
// 7. Evidence Pack Consistency
// ============================================================

describe('evidence pack consistency', () => {
  it('evidence pack entries only reference files in the read plan', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    if (!result.evidencePack) return;

    const readPlanPaths = new Set(result.repositoryInventory.readPlan.items.map(i => i.path));
    for (const entry of result.evidencePack.entries) {
      expect(readPlanPaths.has(entry.path), `Evidence entry ${entry.path} not in read plan`).toBe(true);
    }
  });

  it('evidence pack file count matches entries.length', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    if (!result.evidencePack) return;
    expect(result.evidencePack.filesPrepared).toBe(result.evidencePack.entries.length);
  });

  it('evidence pack has proper roles for all entries', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    if (!result.evidencePack) return;
    for (const entry of result.evidencePack.entries) {
      expect(entry.role).toBeTruthy();
      expect(entry.category).toBeTruthy();
    }
  });
});

// ============================================================
// 8. Output Quality for Fixture Repos
// ============================================================

describe('output quality for fixture repos', () => {
  it('sample-node-project produces a coherent analysis', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    // Should have all major sections
    expect(result.repositoryUnderstanding).toBeTruthy();
    expect(result.repositoryInventory).toBeTruthy();
    expect(result.evidencePack).toBeTruthy();
    expect(result.trust).toBeTruthy();

    // Coverage should be strong for a small repo
    const cs = result.repositoryInventory.coverageSummary;
    expect(cs.fullReadFeasible).toBe(true);
    expect(cs.uncoveredHighImportanceFiles).toEqual([]);
  });

  it('sample-minimal produces a valid analysis without errors', async () => {
    const result = await analyze(fixturePath('sample-minimal'));
    expect(result.repositoryInventory).toBeTruthy();
    expect(result.repositoryInventory.coverageSummary.filesInventoried).toBeGreaterThan(0);

    const issues = validateCoverageConsistency(result.repositoryInventory);
    expect(issues).toEqual([]);
  });

  it('all generators produce non-empty output for sample-node-project', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    const report = generateReportMd(result);
    const json = generateReportJson(result);
    const claude = generateClaudeMd(result);
    const brief = generateExplainRepo(result);

    expect(report.length).toBeGreaterThan(100);
    expect(json.length).toBeGreaterThan(100);
    expect(claude.length).toBeGreaterThan(100);
    expect(brief.length).toBeGreaterThan(100);

    // JSON should be valid
    expect(() => JSON.parse(json)).not.toThrow();
  });
});

// ============================================================
// 9. Self-Ingestion Prevention
// ============================================================

describe('self-ingestion prevention', () => {
  it('RepoPilot output files are classified as generated and excluded from evidence', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const outputFiles = ['CLAUDE.md', 'REPO-BRIEF.md', 'report.md', 'report.json'];

    for (const filename of outputFiles) {
      const entry = result.repositoryInventory.classifiedFiles.find(f => f.path === filename);
      if (!entry) continue; // File may not be in tree if scanner excludes it
      expect(entry.kind).toBe('generated');
      expect(entry.role).toBe('generated-low-signal');
      expect(entry.generated).toBe(true);
      expect(entry.relevant).toBe(false);
      expect(entry.includeInEvidence).toBe(false);
    }
  });

  it('.repopilot/ directory files are classified as generated', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const repopilotFiles = result.repositoryInventory.classifiedFiles.filter(
      f => f.path.startsWith('.repopilot/'),
    );

    for (const entry of repopilotFiles) {
      expect(entry.generated).toBe(true);
      expect(entry.relevant).toBe(false);
    }
  });

  it('RepoPilot output files do not appear in evidence pack entries', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const outputFiles = new Set(['claude.md', 'repo-brief.md', 'report.md', 'report.json']);
    const evidenceEntries = result.evidencePack?.entries ?? [];

    for (const entry of evidenceEntries) {
      const baseName = entry.path.split('/').pop()!.toLowerCase();
      expect(outputFiles.has(baseName)).toBe(false);
    }
  });

  it('RepoPilot output files do not appear in read plan items', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const outputFiles = new Set(['claude.md', 'repo-brief.md', 'report.md', 'report.json']);
    const readPlanItems = result.repositoryInventory.readPlan.items;

    for (const item of readPlanItems) {
      const baseName = item.path.split('/').pop()!.toLowerCase();
      expect(outputFiles.has(baseName)).toBe(false);
    }
  });

  it('coverage accounting remains consistent after self-ingestion exclusion', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const issues = validateCoverageConsistency(result.repositoryInventory);
    expect(issues).toEqual([]);
  });
});

// ============================================================
// 10. File Classification — CODEOWNERS and Contributor Workflow
// ============================================================

describe('CODEOWNERS and contributor-workflow classification', () => {
  it('CODEOWNERS is classified as documentation/contributor-workflow', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const entry = result.repositoryInventory.classifiedFiles.find(f => f.path === 'CODEOWNERS');

    expect(entry).toBeDefined();
    expect(entry!.kind).toBe('documentation');
    expect(entry!.role).toBe('contributor-workflow');
  });

  it('CODEOWNERS is not classified as unknown', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const entry = result.repositoryInventory.classifiedFiles.find(f => f.path === 'CODEOWNERS');

    expect(entry).toBeDefined();
    expect(entry!.kind).not.toBe('unknown');
    expect(entry!.role).not.toBe('unknown');
  });
});

// ============================================================
// 11. Near-Tie Ambiguity vs Contradiction Separation
// ============================================================

describe('near-tie ambiguity separation', () => {
  it('near-tie structured contradictions do not appear in trust contradiction entries', async () => {
    const base = await analyze(fixturePath('sample-node-project'));
    const result = structuredClone(base) as AnalysisResult;

    // Simulate a hybrid result with a near-tie but NO kind disagreement
    result.aiAnalysis = {
      enabled: true,
      provider: 'openai',
      model: 'gpt-5.4',
      synthesisSource: 'hybrid',
      synthesisTimestamp: '2025-01-01T00:00:00.000Z',
    };

    if (result.repositoryUnderstanding) {
      result.repositoryUnderstanding.synthesisSource = 'hybrid';
      result.repositoryUnderstanding.aiUncertaintyNotes = [];
      result.repositoryUnderstanding.aiSynthesisNotes = [];
      // Add a near-tie structured contradiction (NOT a genuine static-vs-ai disagreement)
      result.repositoryUnderstanding.structuredContradictions = [
        createTypedContradiction({
          type: 'near-tie',
          dimension: 'repository-kind',
          staticClaim: 'Candidates are near-tied',
          aiClaim: null,
          finalClaim: 'Final kind: tooling (near-tie; confidence reduced)',
          evidence: ['tooling: 0.52', 'library: 0.48'],
          severity: 'medium',
          maintainerReviewRequired: true,
          confidenceMustBeReduced: true,
          resolutionNote: 'Near-tie between candidates; this is ambiguity, not a disagreement.',
          blocksTrust: false,
        }),
      ];
    }

    result.trust = synthesizeTrustLedger(result);

    // Near-tie should NOT appear in trust contradictions
    const hasNearTieInContradictions = result.trust.contradictions.some(
      entry => entry.statement.includes('near-tied') || entry.statement.includes('near-tie'),
    );
    expect(hasNearTieInContradictions).toBe(false);

    // Near-tie SHOULD appear in review notes instead
    const hasNearTieInReviewNotes = result.trust.reviewNotes.some(
      entry => entry.statement.includes('near-tied') || entry.statement.includes('repository-kind'),
    );
    expect(hasNearTieInReviewNotes).toBe(true);
  });

  it('genuine static-vs-ai contradictions still appear in trust contradictions', async () => {
    const base = await analyze(fixturePath('sample-node-project'));
    const result = structuredClone(base) as AnalysisResult;

    result.aiAnalysis = {
      enabled: true,
      provider: 'openai',
      model: 'gpt-5.4',
      synthesisSource: 'hybrid',
      synthesisTimestamp: '2025-01-01T00:00:00.000Z',
    };

    const staticKind = result.repositoryUnderstanding!.repositoryKind;
    const aiKind: RepositoryKind = staticKind === 'tooling' ? 'fixture' : 'tooling';

    if (result.repositoryUnderstanding) {
      result.repositoryUnderstanding.synthesisSource = 'hybrid';
      result.repositoryUnderstanding.aiUncertaintyNotes = [];
      result.repositoryUnderstanding.aiSynthesisNotes = [];
      result.repositoryUnderstanding.structuredContradictions = [
        createTypedContradiction({
          type: 'static-vs-ai-contradiction',
          dimension: 'repository-kind',
          staticClaim: staticKind,
          aiClaim: aiKind,
          finalClaim: aiKind,
          evidence: [],
          severity: 'high',
          maintainerReviewRequired: true,
          confidenceMustBeReduced: true,
          resolutionNote: null,
          blocksTrust: true,
        }),
      ];
    }

    result.trust = synthesizeTrustLedger(result);

    // Genuine contradiction SHOULD appear in trust contradictions
    const hasGenuineContradiction = result.trust.contradictions.some(
      entry => entry.statement.includes('repository-kind'),
    );
    expect(hasGenuineContradiction).toBe(true);
  });

  it('collectGenuineContradictions excludes near-ties', () => {
    const nearTie = createTypedContradiction({
      type: 'near-tie',
      dimension: 'repository-kind',
      staticClaim: 'Candidates are near-tied',
      aiClaim: null,
      finalClaim: 'tooling',
      evidence: [],
      severity: 'medium',
      maintainerReviewRequired: true,
      confidenceMustBeReduced: true,
      resolutionNote: null,
      blocksTrust: false,
    });

    const genuine = createTypedContradiction({
      type: 'static-vs-ai-contradiction',
      dimension: 'repository-kind',
      staticClaim: 'tooling',
      aiClaim: 'library',
      finalClaim: 'library',
      evidence: [],
      severity: 'high',
      maintainerReviewRequired: true,
      confidenceMustBeReduced: true,
      resolutionNote: null,
      blocksTrust: true,
    });

    const mockResult = {
      hybridVerdict: {
        structuredContradictions: [nearTie, genuine],
      },
      repositoryUnderstanding: null,
    } as unknown as AnalysisResult;

    const genuineResults = collectGenuineContradictions(mockResult);
    expect(genuineResults).toHaveLength(1);
    expect(genuineResults[0].type).toBe('static-vs-ai-contradiction');

    const ambiguityResults = collectAmbiguityIssues(mockResult);
    expect(ambiguityResults).toHaveLength(1);
    expect(ambiguityResults[0].type).toBe('near-tie');
  });
});

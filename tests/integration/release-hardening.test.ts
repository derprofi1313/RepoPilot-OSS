import { describe, expect, it } from 'vitest';
import type { AnalysisResult, RepositoryKind } from '../../src/types.js';
import { analyze } from '../../src/pipeline.js';
import { synthesizeTrustLedger } from '../../src/analyzers/index.js';
import { reconcileAIRepositoryUnderstanding } from '../../src/ai/structured-analysis.js';
import {
  generateClaudeMd,
  generateExplainRepo,
  generateReportJson,
  generateReportMd,
} from '../../src/generators/index.js';
import { createKindClassificationContradiction } from '../../src/output-normalization.js';
import { fixturePath } from '../helpers.js';

describe('release hardening regressions', () => {
  it('normalizes kind contradictions across all outputs', async () => {
    const base = await analyze(fixturePath('sample-node-project'));
    const result = createHybridFixtureResult(base);
    const staticKind = base.repositoryUnderstanding!.repositoryKind;
    const aiKind: RepositoryKind = staticKind === 'tooling' ? 'fixture' : 'tooling';
    const expected = createKindClassificationContradiction(staticKind, aiKind);

    result.repositoryUnderstanding!.repositoryKind = aiKind;
    result.repositoryUnderstanding!.contradictions = [
      `Static analysis detected kind '${staticKind}', but AI synthesis suggested '${aiKind}'.`,
      `Static analysis classified repository as "${staticKind}" but AI synthesis suggested "${aiKind}".`,
    ];
    result.hybridVerdict = {
      staticKind,
      aiKind,
      finalKind: aiKind,
      staticPurpose: base.repositoryUnderstanding!.repositoryPurpose,
      staticConfidence: base.repositoryUnderstanding!.architecturalConfidence,
      aiPurpose: null,
      aiConfidence: 'high',
      mergedConfidence: 'medium',
      agreement: 'contradiction',
      contradictions: [`Static analysis classified repository as "${staticKind}" but AI synthesis suggested "${aiKind}".`],
      structuredContradictions: [{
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
        humanSummary: `Static analysis says "${staticKind}" but AI says "${aiKind}" for repository-kind.`,
      }],
      trustAdjustments: ['Kind classification confidence lowered due to static/AI disagreement. Maintainer review recommended.'],
      verdictReasoning: 'AI synthesis and static analysis disagree on the repository kind, so maintainer review is required.',
      dimensions: [],
      nearTieDetected: false,
      nearTieNote: null,
      runtimeShape: null,
    };
    result.trust = synthesizeTrustLedger(result);

    const report = generateReportMd(result);
    const brief = generateExplainRepo(result);
    const claude = generateClaudeMd(result);
    const json = JSON.parse(generateReportJson(result));

    // Normalized contradiction string should appear in text outputs
    expect(countOccurrences(report, expected)).toBe(1);
    expect(countOccurrences(brief, expected)).toBe(1);
    expect(countOccurrences(claude, expected)).toBe(1);
    // JSON contradictions include both normalized text and structured contradiction summaries
    expect(json.contradictions).toContainEqual(expected);
    expect(json.hybridVerdict.contradictions).toEqual([expected]);
  });

  it('keeps maintainer confirmations, review notes, and AI uncertainty notes separate', async () => {
    const base = await analyze(fixturePath('sample-node-project'));
    const result = createHybridFixtureResult(base);

    result.unknowns = [
      {
        area: 'Default branch',
        question: 'Confirm the default branch before editing release automation.',
        suggestion: 'No direct branch metadata was captured.',
      },
    ];
    result.repositoryUnderstanding!.architecturalConfidence = 'medium';
    result.repositoryUnderstanding!.uncertaintyNotes = [
      'Architecture summary is partially inferred from limited module coverage.',
    ];
    result.repositoryUnderstanding!.maintainerReviewQuestions = [
      'Review the generated architecture summary before broad edits.',
    ];
    result.repositoryUnderstanding!.aiUncertaintyNotes = [
      'AI evidence pack omitted src/config.ts; verify the configuration interpretation against the repository.',
    ];
    result.trust = synthesizeTrustLedger(result);

    expect(result.trust.maintainerConfirmations.some(entry => entry.statement.includes('Default branch'))).toBe(true);
    expect(result.trust.reviewNotes.some(entry => entry.statement.includes('Architecture summary is partially inferred'))).toBe(true);
    expect(result.trust.reviewNotes.some(entry => entry.statement.includes('Review the generated architecture summary'))).toBe(true);
    expect(result.trust.aiUncertaintyNotes.some(entry => entry.statement.includes('AI evidence pack omitted src/config.ts'))).toBe(true);
    expect(result.trust.maintainerConfirmations.some(entry => entry.statement.includes('AI evidence pack omitted'))).toBe(false);

    const report = generateReportMd(result);
    const brief = generateExplainRepo(result);
    const claude = generateClaudeMd(result);
    const json = JSON.parse(generateReportJson(result));

    expect(report).toContain('### Maintainer Confirmations');
    expect(report).toContain('### General Review Notes');
    expect(report).toContain('### AI Uncertainty Notes');
    expect(brief).toContain('## Maintainer Confirmations');
    expect(brief).toContain('## General Review Notes');
    expect(brief).toContain('## AI Uncertainty Notes');
    expect(claude).toContain('### Maintainer Confirmations');
    expect(claude).toContain('### General Review Notes');
    expect(claude).toContain('### AI Uncertainty Notes');
    expect(claude).not.toContain('AI synthesis note:');
    expect(json.maintainerConfirmations).toContain('Default branch: Confirm the default branch before editing release automation.');
    expect(json.reviewNotes).toContain('Review the generated architecture summary before broad edits.');
    expect(json.aiUncertaintyNotes).toContain('AI evidence pack omitted src/config.ts; verify the configuration interpretation against the repository.');
  });

  it('labels evidence references as evidence-pack files, scanned files, or derived signals', async () => {
    const base = await analyze(fixturePath('sample-node-project'));
    const result = createHybridFixtureResult(base);
    const inventoryOnlyPath = base.repositoryInventory.classifiedFiles.find(
      file => !base.evidencePack!.entries.some(entry => entry.path === file.path),
    )?.path;

    expect(base.evidencePack!.entries.some(entry => entry.path === 'README.md')).toBe(true);
    expect(inventoryOnlyPath).toBeDefined();

    result.repositoryUnderstanding!.evidence = [
      'README.md',
      inventoryOnlyPath!,
      'Repository topology synthesis',
    ];
    result.trust = synthesizeTrustLedger(result);

    const report = generateReportMd(result);
    const brief = generateExplainRepo(result);
    const json = JSON.parse(generateReportJson(result));

    expect(report).toContain('`README.md` (direct file read)');
    expect(report).toContain(`\`${inventoryOnlyPath!}\` (inventory metadata)`);
    expect(report).toContain('`Repository topology synthesis` (derived signal)');
    expect(brief).toContain('`README.md` (direct file read)');
    expect(json.evidenceReferences).toEqual([
      { path: 'README.md', source: 'direct-file-read' },
      { path: inventoryOnlyPath!, source: 'inventory-metadata' },
      { path: 'Repository topology synthesis', source: 'derived-signal' },
    ]);
  });

  it('renders agent edit strategies as structured sections instead of inline parser residue', async () => {
    const base = await analyze(fixturePath('sample-node-project'));
    const result = createHybridFixtureResult(base);

    result.repositoryUnderstanding!.agentEditStrategies = [
      {
        taskType: 'Configuration changes',
        guidance: ['Keep configuration, scripts, and documentation aligned.'],
        readFirst: ['README.md', 'package.json'],
        validationCommands: ['npm test'],
        escalationTriggers: ['A credential flow changes.'],
      },
    ];
    result.trust = synthesizeTrustLedger(result);

    const report = generateReportMd(result);
    const brief = generateExplainRepo(result);
    const claude = generateClaudeMd(result);

    for (const output of [report, brief, claude]) {
      expect(output).toContain('Read first:\n- `README.md`');
      expect(output).toContain('Validation:\n- `npm test`');
      expect(output).toContain('Escalate when:\n- A credential flow changes.');
      expect(output).not.toContain('- Validate: `npm test`');
      expect(output).not.toContain('Read first: `README.md`, `package.json`');
    }
  });

  it('resolves chunk identifiers into chunk-read evidence with line ranges', async () => {
    const base = await analyze(fixturePath('sample-node-project'));
    const result = createHybridFixtureResult(base);
    const chunk = base.repositoryInventory.preparedChunks[0];

    expect(chunk).toBeDefined();

    result.repositoryUnderstanding!.evidence = [chunk.id];
    result.trust = synthesizeTrustLedger(result);

    const json = JSON.parse(generateReportJson(result));

    expect(json.evidenceReferences).toEqual([
      {
        path: chunk.filePath,
        source: 'chunk-read',
        chunkId: chunk.id,
        note: `lines ${chunk.startLine}-${chunk.endLine}`,
      },
    ]);
  });

  it('merges mitigation guidance instead of picking text by length alone', async () => {
    const base = await analyze(fixturePath('sample-node-project'));
    const staticUnderstanding = base.repositoryUnderstanding!;
    const staticImpact = staticUnderstanding.changeImpactMap[0];

    const merged = reconcileAIRepositoryUnderstanding(
      staticUnderstanding,
      {
        passOutputs: {
          identity: {
            repositoryPurpose: staticUnderstanding.repositoryPurpose,
            repositoryRole: staticUnderstanding.repositoryRole,
            repositoryKind: staticUnderstanding.repositoryKind,
            repositoryKindCandidates: staticUnderstanding.repositoryKindCandidates,
            whyThisRepoLikelyExists: staticUnderstanding.whyThisRepoLikelyExists,
            evidencePaths: [],
            maintainerConfirmations: [],
            aiUncertaintyNotes: [],
            reviewNotes: [],
            confidence: staticUnderstanding.architecturalConfidence,
          },
          structure: {
            codebaseExplanation: staticUnderstanding.codebaseExplanation,
            majorFunctionalAreas: staticUnderstanding.majorFunctionalAreas,
            likelyEntrypoints: staticUnderstanding.likelyEntrypoints,
            centralModules: staticUnderstanding.centralModules,
            importantSupportingModules: staticUnderstanding.importantSupportingModules,
            architecturalObservations: [],
            keyInsights: [],
            evidencePaths: [],
            confidence: staticUnderstanding.architecturalConfidence,
          },
          riskWorkflow: {
            riskAreas: [],
            changeImpactMap: [{
              ...staticImpact,
              mitigation: 'Add smoke coverage for the entrypoint before merging.',
            }],
            agentEditStrategies: [],
            maintainerConfirmations: [],
            reviewNotes: [],
            evidencePaths: [],
            confidence: staticUnderstanding.architecturalConfidence,
          },
          review: {
            contradictions: [],
            aiUncertaintyNotes: [],
            reviewNotes: [],
            maintainerConfirmations: [],
            evidenceCoverageNotes: [],
            confidence: staticUnderstanding.architecturalConfidence,
          },
        },
        finalAnalysis: {
          repositoryPurpose: staticUnderstanding.repositoryPurpose,
          repositoryRole: staticUnderstanding.repositoryRole,
          repositoryKind: staticUnderstanding.repositoryKind,
          repositoryKindCandidates: staticUnderstanding.repositoryKindCandidates,
          whyThisRepoLikelyExists: staticUnderstanding.whyThisRepoLikelyExists,
          codebaseExplanation: staticUnderstanding.codebaseExplanation,
          majorFunctionalAreas: staticUnderstanding.majorFunctionalAreas,
          likelyEntrypoints: staticUnderstanding.likelyEntrypoints,
          centralModules: staticUnderstanding.centralModules,
          importantSupportingModules: staticUnderstanding.importantSupportingModules,
          riskAreas: [],
          changeImpactMap: [{
            ...staticImpact,
            mitigation: 'Add smoke coverage for the entrypoint before merging.',
          }],
          agentEditStrategies: staticUnderstanding.agentEditStrategies,
          maintainerConfirmations: [],
          aiUncertaintyNotes: [],
          reviewNotes: [],
          contradictions: [],
          evidenceByConclusion: [],
          sectionConfidence: staticUnderstanding.sectionConfidence,
        },
        rawResponses: {},
      },
      base.repositoryInventory,
      base.evidencePack,
    );

    const mergedImpact = merged.changeImpactMap.find(item => item.area === staticImpact.area);

    expect(mergedImpact).toBeDefined();
    expect(mergedImpact!.mitigation).toContain(staticImpact.mitigation);
    expect(mergedImpact!.mitigation).toContain('Add smoke coverage for the entrypoint before merging.');
  });
});

function createHybridFixtureResult(base: AnalysisResult): AnalysisResult {
  const result = structuredClone(base) as AnalysisResult;
  result.aiAnalysis = {
    enabled: true,
    provider: 'openai',
    model: 'gpt-5.4',
    synthesisSource: 'hybrid',
    synthesisTimestamp: '2025-01-01T00:00:00.000Z',
  };

  if (!result.repositoryUnderstanding) {
    throw new Error('Expected repositoryUnderstanding to be present for fixture result.');
  }

  result.repositoryUnderstanding.synthesisSource = 'hybrid';
  result.repositoryUnderstanding.aiUncertaintyNotes = [];
  result.repositoryUnderstanding.aiSynthesisNotes = [];
  return result;
}

function countOccurrences(text: string, needle: string): number {
  return text.match(new RegExp(escapeRegExp(needle), 'g'))?.length ?? 0;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
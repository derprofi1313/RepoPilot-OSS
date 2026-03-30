import type { AnalysisResult, RepositoryFileChunk, RepositoryInventory, RepositoryUnderstanding } from '../types.js';
import {
  collectGenuineContradictions,
  collectAmbiguityIssues,
  collectNormalizedContradictions,
  collectStructuredContradictions,
  createEvidenceReferences,
  normalizeContradiction,
  uniqueStrings,
} from '../output-normalization.js';

/**
 * Generates a structured JSON report for programmatic consumption.
 * This is useful for downstream tools, dashboards, CI integrations,
 * and regression testing.
 */
export function generateReportJson(result: AnalysisResult): string {
  const understanding = result.repositoryUnderstanding;
  const contradictions = collectNormalizedContradictions(result);
  const evidenceReferences = createEvidenceReferences(
    understanding?.evidence ?? result.projectPurpose?.evidence ?? [],
    result.repositoryInventory,
    result.evidencePack,
  );
  const maintainerConfirmations = uniqueStrings(result.trust.maintainerConfirmations.map(entry => entry.statement));
  const aiUncertaintyNotes = uniqueStrings(result.trust.aiUncertaintyNotes.map(entry => entry.statement));
  const reviewNotes = uniqueStrings(result.trust.reviewNotes.map(entry => entry.statement));

  const payload = {
    schemaVersion: '1.0.0',
    repoName: result.repoName,
    analyzedAt: result.analyzedAt,
    version: result.version,
    analysisMode: {
      aiAssisted: result.aiAnalysis.enabled,
      provider: result.aiAnalysis.provider,
      model: result.aiAnalysis.model,
      synthesisSource: result.aiAnalysis.synthesisSource,
      synthesisTimestamp: result.aiAnalysis.synthesisTimestamp,
    },
    description: result.description,
    fileCount: result.fileCount,
    directoryCount: result.directoryCount,
    languages: result.languages,
    packageManagers: result.packageManagers,
    buildSystems: result.buildSystems,
    testSystems: result.testSystems,
    linting: result.linting,
    ci: result.ci,
    defaultBranch: result.defaultBranch,
    safeCommands: result.safeCommands,
    workflow: result.workflow,
    cautionAreas: result.cautionAreas,
    unknowns: result.unknowns,
    projectPurpose: result.projectPurpose,
    repositoryInventory: serializeRepositoryInventory(result.repositoryInventory),
    repositoryUnderstanding: understanding ? serializeRepositoryUnderstanding(understanding, result) : null,
    hybridVerdict: result.hybridVerdict
      ? {
          ...result.hybridVerdict,
          contradictions: result.hybridVerdict.contradictions.map(normalizeContradiction),
          structuredContradictions: result.hybridVerdict.structuredContradictions ?? [],
          dimensions: result.hybridVerdict.dimensions ?? [],
          nearTieDetected: result.hybridVerdict.nearTieDetected ?? false,
          nearTieNote: result.hybridVerdict.nearTieNote ?? null,
          runtimeShape: result.hybridVerdict.runtimeShape ?? null,
        }
      : null,
    evidencePack: result.evidencePack
      ? {
          entryCount: result.evidencePack.entries.length,
          totalTokenEstimate: result.evidencePack.totalTokenEstimate,
          curatedAt: result.evidencePack.curatedAt,
          selectionStrategy: result.evidencePack.selectionStrategy,
          filesPrepared: result.evidencePack.filesPrepared,
          chunksPrepared: result.evidencePack.chunksPrepared,
          repositoryScale: result.evidencePack.repositoryScale ?? result.repositoryInventory.repositoryScale,
          entries: result.evidencePack.entries.map(entry => ({
            path: entry.path,
            category: entry.category,
            reason: entry.reason,
            lineCount: entry.lineCount,
            truncated: entry.truncated,
            role: entry.role,
            importanceScore: entry.importanceScore,
            readMode: entry.readMode,
            includedInPasses: entry.includedInPasses,
            chunkRefs: entry.chunkRefs,
          })),
        }
      : null,
    trust: {
      ...result.trust,
      contradictions: result.trust.contradictions.map(entry => ({
        ...entry,
        statement: normalizeContradiction(entry.statement),
      })),
    },
    summary: {
      repositoryPurpose: understanding?.repositoryPurpose ?? result.projectPurpose?.summary ?? null,
      repositoryRole: understanding?.repositoryRole ?? null,
      repositoryKind: understanding?.repositoryKind ?? null,
      architecturalConfidence: understanding?.architecturalConfidence ?? result.projectPurpose?.confidence ?? null,
      synthesisSource: understanding?.synthesisSource ?? 'static',
    },
    repositoryPurpose: understanding?.repositoryPurpose ?? result.projectPurpose?.summary ?? null,
    repositoryRole: understanding?.repositoryRole ?? null,
    repositoryKind: understanding?.repositoryKind ?? null,
    whyThisRepoLikelyExists: understanding?.whyThisRepoLikelyExists ?? null,
    runtimeShape: understanding?.runtimeShape ?? null,
    repositoryKindCandidates: understanding?.repositoryKindCandidates ?? [],
    changeImpactMap: understanding?.changeImpactMap ?? [],
    agentEditStrategies: understanding?.agentEditStrategies ?? [],
    riskAreas: understanding?.riskAreas ?? [],
    contradictions,
    maintainerConfirmations,
    aiUncertaintyNotes,
    reviewNotes,
    codebaseExplanation: understanding?.codebaseExplanation ?? null,
    majorFunctionalAreas: understanding?.majorFunctionalAreas ?? [],
    likelyEntrypoints: understanding?.likelyEntrypoints ?? [],
    centralModules: understanding?.centralModules ?? [],
    importantSupportingModules: understanding?.importantSupportingModules ?? [],
    architecturalConfidence: understanding?.architecturalConfidence ?? result.projectPurpose?.confidence ?? null,
    evidenceReferences,
    evidenceByConclusion: understanding?.evidenceByConclusion ?? [],
    observedSignals: understanding?.observedSignals ?? result.projectPurpose?.observedSignals ?? [],
    synthesizedSignals: understanding?.synthesizedSignals ?? result.projectPurpose?.inferredSignals ?? [],
    synthesisSource: understanding?.synthesisSource ?? 'static',
    sectionConfidence: understanding?.sectionConfidence ?? null,
    sectionSourceModes: understanding?.sectionSourceModes ?? null,
    fileCoverageSummary: understanding?.fileCoverageSummary ?? result.repositoryInventory.coverageSummary,
    aiAssistedAnalysisEnabled: result.aiAnalysis.enabled,
    aiProvider: result.aiAnalysis.provider,
    aiModel: result.aiAnalysis.model,
    aiSynthesisTimestamp: result.aiAnalysis.synthesisTimestamp,
    aiKeyInsights: understanding?.aiKeyInsights ?? [],
    aiArchitecturalObservations: understanding?.aiArchitecturalObservations ?? [],
    aiRiskAreas: understanding?.aiRiskAreas ?? [],
    structuredContradictions: collectStructuredContradictions({ hybridVerdict: result.hybridVerdict, repositoryUnderstanding: result.repositoryUnderstanding }),
    genuineContradictions: collectGenuineContradictions({ hybridVerdict: result.hybridVerdict, repositoryUnderstanding: result.repositoryUnderstanding }),
    ambiguityIssues: collectAmbiguityIssues({ hybridVerdict: result.hybridVerdict, repositoryUnderstanding: result.repositoryUnderstanding }),
    categorizedNotes: understanding?.categorizedNotes ?? [],
  };

  return JSON.stringify(payload, null, 2);
}

function serializeRepositoryUnderstanding(
  understanding: RepositoryUnderstanding,
  result: AnalysisResult,
): Record<string, unknown> {
  return {
    ...understanding,
    contradictions: uniqueStrings((understanding.contradictions ?? []).map(normalizeContradiction)),
    evidenceReferences: createEvidenceReferences(understanding.evidence, result.repositoryInventory, result.evidencePack),
    reviewNotes: uniqueStrings([
      ...(understanding.reviewNotes ?? []),
      ...(understanding.uncertaintyNotes ?? []),
      ...(understanding.maintainerReviewQuestions ?? []),
    ]),
    aiUncertaintyNotes: uniqueStrings(understanding.aiUncertaintyNotes ?? understanding.aiSynthesisNotes ?? []),
    chunksActuallyRead: understanding.chunksActuallyRead.map(stripChunkContent),
  };
}

function serializeRepositoryInventory(inventory: RepositoryInventory): Record<string, unknown> {
  return {
    repositoryScale: inventory.repositoryScale,
    filesInventoried: inventory.filesInventoried,
    meaningfulFiles: inventory.meaningfulFiles,
    totalMeaningfulLines: inventory.totalMeaningfulLines,
    fullReadFeasible: inventory.fullReadFeasible,
    classificationSummary: inventory.classificationSummary,
    coverageSummary: inventory.coverageSummary,
    readPlan: inventory.readPlan,
    readTrace: inventory.readTrace,
    topClassifiedFiles: [...inventory.classifiedFiles]
      .sort((left, right) => right.importanceScore - left.importanceScore)
      .slice(0, 40),
    preparedChunks: inventory.preparedChunks.map(stripChunkContent),
  };
}

function stripChunkContent(chunk: RepositoryFileChunk): Omit<RepositoryFileChunk, 'content'> {
  const { content: _content, ...metadata } = chunk;
  return metadata;
}

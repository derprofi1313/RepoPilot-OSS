import type {
  ChangeImpact,
  CautionArea,
  Confidence,
  EvidencePack,
  RepositoryInventory,
  RepositoryUnderstanding,
  RiskAreaSummary,
  StructuredConclusionEvidence,
  StructuredContradiction,
  WorkflowGuidance,
} from '../types.js';
import type { AIRepositoryAnalysisResult } from './types.js';
import {
  createEvidenceReferences,
  createTypedContradiction,
  dedupeRepositoryKindCandidates,
  normalizeContradiction,
  uniqueStrings,
} from '../output-normalization.js';

interface StaticAnalysisContext {
  cautionAreas: CautionArea[];
  workflow: WorkflowGuidance;
  repositoryInventory: RepositoryInventory;
  evidencePack: EvidencePack | null;
}

export function buildStructuredRepositoryUnderstanding(
  base: RepositoryUnderstanding,
  context: StaticAnalysisContext,
): RepositoryUnderstanding {
  const evidence = uniqueStrings(base.evidence);
  const evidenceReferences = createEvidenceReferences(evidence, context.repositoryInventory, context.evidencePack);
  const whyThisRepoLikelyExists = deriveWhyThisRepoLikelyExists(base);
  const importantSupportingModules = deriveSupportingModules(base, context.repositoryInventory);
  const riskAreas = buildStaticRiskAreas(base, context.cautionAreas, context.repositoryInventory, context.evidencePack);
  const reviewConfidence: Confidence = base.uncertaintyNotes.length > 0 || base.reviewNotes.length > 0 ? 'medium' : 'high';
  const sectionConfidence = {
    repositoryIdentity: base.architecturalConfidence,
    codebaseStructure: base.architecturalConfidence,
    editRiskWorkflow: deriveWorkflowConfidence(base.changeImpactMap.length, riskAreas.length, context.workflow),
    review: reviewConfidence,
    finalSynthesis: base.architecturalConfidence,
  };

  return {
    ...base,
    repositoryKindCandidates: dedupeRepositoryKindCandidates(base.repositoryKindCandidates),
    whyThisRepoLikelyExists,
    riskAreas,
    importantSupportingModules,
    evidence,
    evidenceReferences,
    structuredContradictions: base.structuredContradictions ?? [],
    categorizedNotes: base.categorizedNotes ?? [],
    maintainerConfirmations: uniqueStrings(base.maintainerConfirmations),
    reviewNotes: uniqueStrings([...base.reviewNotes, ...base.maintainerReviewQuestions]),
    evidenceByConclusion: buildStaticConclusionEvidence(
      base,
      whyThisRepoLikelyExists,
      riskAreas,
      context.repositoryInventory,
      context.evidencePack,
    ),
    sectionConfidence,
    sectionSourceModes: {
      repositoryIdentity: 'static',
      codebaseStructure: 'static',
      editRiskWorkflow: 'static',
      review: 'static',
      finalSynthesis: 'static',
    },
    fileCoverageSummary: context.repositoryInventory.coverageSummary,
    filesActuallyRead: context.repositoryInventory.readTrace,
    chunksActuallyRead: context.repositoryInventory.preparedChunks,
    aiKeyInsights: base.aiKeyInsights ?? [],
    aiArchitecturalObservations: base.aiArchitecturalObservations ?? [],
    aiRiskAreas: base.aiRiskAreas ?? [],
    aiUncertaintyNotes: base.aiUncertaintyNotes ?? [],
    aiSynthesisNotes: base.aiSynthesisNotes ?? [],
  };
}

export function reconcileAIRepositoryUnderstanding(
  staticUnderstanding: RepositoryUnderstanding,
  aiAnalysis: AIRepositoryAnalysisResult,
  repositoryInventory: RepositoryInventory,
  evidencePack: EvidencePack | null,
): RepositoryUnderstanding {
  const final = aiAnalysis.finalAnalysis;
  const evidence = uniqueStrings([
    ...staticUnderstanding.evidence,
    ...aiAnalysis.passOutputs.identity.evidencePaths,
    ...aiAnalysis.passOutputs.structure.evidencePaths,
    ...aiAnalysis.passOutputs.riskWorkflow.evidencePaths,
    ...final.evidenceByConclusion.flatMap(item => item.evidencePaths),
  ]);
  const contradictions = uniqueStrings([
    ...staticUnderstanding.contradictions,
    ...aiAnalysis.passOutputs.review.contradictions,
    ...final.contradictions,
  ]).map(normalizeContradiction);

  const repositoryKind = final.repositoryKind ?? staticUnderstanding.repositoryKind;
  const repositoryRole = final.repositoryRole || staticUnderstanding.repositoryRole;
  const repositoryPurpose = final.repositoryPurpose || staticUnderstanding.repositoryPurpose;
  const whyThisRepoLikelyExists = final.whyThisRepoLikelyExists || staticUnderstanding.whyThisRepoLikelyExists;
  const runtimeShape = staticUnderstanding.runtimeShape;
  const centralModules = uniqueStrings([...staticUnderstanding.centralModules, ...final.centralModules]);
  const importantSupportingModules = uniqueStrings([
    ...staticUnderstanding.importantSupportingModules,
    ...final.importantSupportingModules,
  ]);
  const likelyEntrypoints = uniqueStrings([...staticUnderstanding.likelyEntrypoints, ...final.likelyEntrypoints]);
  const majorFunctionalAreas = uniqueStrings([...staticUnderstanding.majorFunctionalAreas, ...final.majorFunctionalAreas]);
  const riskAreas = mergeRiskAreas(staticUnderstanding.riskAreas, final.riskAreas, repositoryInventory, evidencePack);
  const evidenceReferences = createEvidenceReferences(evidence, repositoryInventory, evidencePack);
  const maintainerConfirmations = uniqueStrings([
    ...staticUnderstanding.maintainerConfirmations,
    ...aiAnalysis.passOutputs.identity.maintainerConfirmations,
    ...aiAnalysis.passOutputs.riskWorkflow.maintainerConfirmations,
    ...aiAnalysis.passOutputs.review.maintainerConfirmations,
    ...final.maintainerConfirmations,
  ]);
  const reviewNotes = uniqueStrings([
    ...staticUnderstanding.reviewNotes,
    ...aiAnalysis.passOutputs.identity.reviewNotes,
    ...aiAnalysis.passOutputs.riskWorkflow.reviewNotes,
    ...aiAnalysis.passOutputs.review.reviewNotes,
    ...final.reviewNotes,
  ]);

  return {
    ...staticUnderstanding,
    repositoryPurpose,
    repositoryRole,
    repositoryKind,
    repositoryKindCandidates: dedupeRepositoryKindCandidates([
      ...staticUnderstanding.repositoryKindCandidates,
      ...final.repositoryKindCandidates,
    ]),
    runtimeShape,
    whyThisRepoLikelyExists,
    codebaseExplanation: final.codebaseExplanation || staticUnderstanding.codebaseExplanation,
    majorFunctionalAreas,
    likelyEntrypoints,
    centralModules,
    importantSupportingModules,
    riskAreas,
    changeImpactMap: mergeChangeImpactMap(staticUnderstanding.changeImpactMap, final.changeImpactMap),
    agentEditStrategies: mergeAgentStrategies(staticUnderstanding.agentEditStrategies, final.agentEditStrategies),
    contradictions,
    structuredContradictions: buildReconciliationContradictions(staticUnderstanding, final),
    categorizedNotes: staticUnderstanding.categorizedNotes ?? [],
    maintainerConfirmations,
    reviewNotes,
    evidence,
    evidenceReferences,
    evidenceByConclusion: mergeConclusionEvidence(
      staticUnderstanding.evidenceByConclusion,
      final.evidenceByConclusion,
      repositoryInventory,
      evidencePack,
    ),
    uncertaintyNotes: uniqueStrings([
      ...staticUnderstanding.uncertaintyNotes,
      ...aiAnalysis.passOutputs.review.evidenceCoverageNotes,
    ]),
    synthesizedSignals: uniqueStrings([
      ...staticUnderstanding.synthesizedSignals,
      'AI multi-pass repository analysis supplemented the static repository understanding.',
    ]),
    synthesisSource: 'hybrid',
    architecturalConfidence: contradictions.length > 0
      ? 'low'
      : lowerConfidence(staticUnderstanding.architecturalConfidence, final.sectionConfidence.finalSynthesis),
    sectionConfidence: final.sectionConfidence,
    sectionSourceModes: {
      repositoryIdentity: 'hybrid-reconciled',
      codebaseStructure: 'hybrid-reconciled',
      editRiskWorkflow: 'hybrid-reconciled',
      review: 'hybrid-reconciled',
      finalSynthesis: 'hybrid-reconciled',
    },
    fileCoverageSummary: repositoryInventory.coverageSummary,
    filesActuallyRead: repositoryInventory.readTrace,
    chunksActuallyRead: repositoryInventory.preparedChunks,
    aiKeyInsights: uniqueStrings(aiAnalysis.passOutputs.structure.keyInsights),
    aiArchitecturalObservations: uniqueStrings(aiAnalysis.passOutputs.structure.architecturalObservations),
    aiRiskAreas: uniqueStrings(final.riskAreas.map(area => `${area.area}: ${area.whyRisky}`)),
    aiUncertaintyNotes: uniqueStrings([
      ...staticUnderstanding.aiUncertaintyNotes ?? [],
      ...aiAnalysis.passOutputs.identity.aiUncertaintyNotes,
      ...aiAnalysis.passOutputs.review.aiUncertaintyNotes,
      ...final.aiUncertaintyNotes,
    ]),
    aiSynthesisNotes: uniqueStrings([
      ...staticUnderstanding.aiSynthesisNotes ?? [],
      ...aiAnalysis.passOutputs.review.evidenceCoverageNotes,
    ]),
  };
}

function deriveWhyThisRepoLikelyExists(understanding: RepositoryUnderstanding): string {
  if (understanding.repositoryKind === 'fixture' || understanding.repositoryKind === 'test-harness' || understanding.repositoryKind === 'example') {
    return 'The repository exists to exercise realistic repository signals for tooling, testing, or onboarding rather than to ship a standalone runtime surface.';
  }

  return `The repository likely exists because it serves the role: ${understanding.repositoryRole}`;
}

function deriveSupportingModules(
  understanding: RepositoryUnderstanding,
  inventory: RepositoryInventory,
): string[] {
  const central = new Set(understanding.centralModules.map(normalizePath));
  return inventory.classifiedFiles
    .filter(file => !central.has(normalizePath(file.path)))
    .filter(file => file.readMode !== 'skip')
    .filter(file => file.role === 'shared-utility' || file.role === 'runtime-support' || file.role === 'tests' || file.role === 'configuration')
    .sort((left, right) => right.importanceScore - left.importanceScore)
    .slice(0, 8)
    .map(file => file.path);
}

function buildStaticRiskAreas(
  understanding: RepositoryUnderstanding,
  cautionAreas: CautionArea[],
  inventory: RepositoryInventory,
  evidencePack: EvidencePack | null,
): RiskAreaSummary[] {
  const areas: RiskAreaSummary[] = [];

  for (const cautionArea of cautionAreas) {
    areas.push({
      area: cautionArea.path,
      whyRisky: cautionArea.reason,
      confidence: cautionArea.confidence,
      sourceMode: 'static',
      evidence: createEvidenceReferences([cautionArea.path], inventory, evidencePack),
    });
  }

  for (const impact of understanding.changeImpactMap) {
    const evidencePaths = uniqueStrings([
      ...impact.relevantTests,
      ...understanding.centralModules.slice(0, 2),
    ]);
    areas.push({
      area: impact.area,
      whyRisky: `${impact.riskLevel} risk changes can affect ${impact.affectedComponents.join(', ')}. ${impact.mitigation}`,
      confidence: impact.riskLevel === 'high' ? 'high' : 'medium',
      sourceMode: 'static',
      evidence: createEvidenceReferences(evidencePaths, inventory, evidencePack),
    });
  }

  return dedupeRiskAreas(areas);
}

function buildStaticConclusionEvidence(
  understanding: RepositoryUnderstanding,
  whyThisRepoLikelyExists: string,
  riskAreas: RiskAreaSummary[],
  inventory: RepositoryInventory,
  evidencePack: EvidencePack | null,
): StructuredConclusionEvidence[] {
  const conclusions: StructuredConclusionEvidence[] = [
    {
      conclusionId: 'repository-purpose',
      summary: understanding.repositoryPurpose,
      confidence: understanding.architecturalConfidence,
      sourceMode: 'static',
      evidence: createEvidenceReferences(understanding.evidence, inventory, evidencePack),
      uncertainty: [...understanding.uncertaintyNotes],
    },
    {
      conclusionId: 'repository-kind',
      summary: `${understanding.repositoryKind}: ${understanding.repositoryRole}`,
      confidence: understanding.architecturalConfidence,
      sourceMode: 'static',
      evidence: createEvidenceReferences(understanding.evidence.slice(0, 6), inventory, evidencePack),
      uncertainty: [],
    },
    {
      conclusionId: 'why-this-repo-exists',
      summary: whyThisRepoLikelyExists,
      confidence: understanding.architecturalConfidence,
      sourceMode: 'static',
      evidence: createEvidenceReferences(understanding.evidence.slice(0, 6), inventory, evidencePack),
      uncertainty: [...understanding.uncertaintyNotes],
    },
    {
      conclusionId: 'codebase-explanation',
      summary: understanding.codebaseExplanation,
      confidence: understanding.architecturalConfidence,
      sourceMode: 'static',
      evidence: createEvidenceReferences(
        uniqueStrings([...understanding.likelyEntrypoints, ...understanding.centralModules, ...understanding.evidence.slice(0, 4)]),
        inventory,
        evidencePack,
      ),
      uncertainty: [...understanding.uncertaintyNotes],
    },
    {
      conclusionId: 'edit-risk-workflow',
      summary: riskAreas.slice(0, 4).map(area => `${area.area}: ${area.whyRisky}`).join(' '),
      confidence: deriveWorkflowConfidence(understanding.changeImpactMap.length, riskAreas.length, { validationSteps: [], readFirst: [], prExpectations: [], changeApproach: [] }),
      sourceMode: 'static',
      evidence: uniqueEvidenceReferences(riskAreas.flatMap(area => area.evidence)),
      uncertainty: [],
    },
  ];

  return conclusions.filter(item => item.summary.trim().length > 0);
}

function mergeRiskAreas(
  staticRiskAreas: RiskAreaSummary[],
  aiRiskAreas: Array<{ area: string; whyRisky: string; evidencePaths: string[]; confidence: Confidence }>,
  inventory: RepositoryInventory,
  evidencePack: EvidencePack | null,
): RiskAreaSummary[] {
  const merged = [...staticRiskAreas];
  for (const riskArea of aiRiskAreas) {
    merged.push({
      area: riskArea.area,
      whyRisky: riskArea.whyRisky,
      confidence: riskArea.confidence,
      sourceMode: 'hybrid-reconciled',
      evidence: createEvidenceReferences(riskArea.evidencePaths, inventory, evidencePack),
    });
  }
  return dedupeRiskAreas(merged);
}

function mergeChangeImpactMap(staticMap: ChangeImpact[], aiMap: ChangeImpact[]): ChangeImpact[] {
  const byArea = new Map<string, ChangeImpact>();
  for (const entry of [...staticMap, ...aiMap]) {
    const key = entry.area.toLowerCase().trim();
    const existing = byArea.get(key);
    if (!existing) {
      byArea.set(key, entry);
      continue;
    }
    byArea.set(key, {
      ...existing,
      riskLevel: riskLevelWeight(entry.riskLevel) > riskLevelWeight(existing.riskLevel) ? entry.riskLevel : existing.riskLevel,
      affectedComponents: uniqueStrings([...existing.affectedComponents, ...entry.affectedComponents]),
      relevantTests: uniqueStrings([...existing.relevantTests, ...entry.relevantTests]),
      validationCommands: uniqueStrings([...existing.validationCommands, ...entry.validationCommands]),
      mitigation: mergeNarrativeText(existing.mitigation, entry.mitigation),
      maintainerReviewAdvised: existing.maintainerReviewAdvised || entry.maintainerReviewAdvised,
    });
  }
  return [...byArea.values()];
}

function mergeAgentStrategies(
  staticStrategies: RepositoryUnderstanding['agentEditStrategies'],
  aiStrategies: RepositoryUnderstanding['agentEditStrategies'],
): RepositoryUnderstanding['agentEditStrategies'] {
  const byTask = new Map<string, RepositoryUnderstanding['agentEditStrategies'][number]>();
  for (const strategy of [...staticStrategies, ...aiStrategies]) {
    const key = strategy.taskType.toLowerCase().trim();
    const existing = byTask.get(key);
    if (!existing) {
      byTask.set(key, strategy);
      continue;
    }

    byTask.set(key, {
      taskType: existing.taskType,
      guidance: uniqueStrings([...existing.guidance, ...strategy.guidance]),
      readFirst: uniqueStrings([...existing.readFirst, ...strategy.readFirst]),
      validationCommands: uniqueStrings([...existing.validationCommands, ...strategy.validationCommands]),
      escalationTriggers: uniqueStrings([...existing.escalationTriggers, ...strategy.escalationTriggers]),
    });
  }
  return [...byTask.values()];
}

function mergeConclusionEvidence(
  staticEvidence: StructuredConclusionEvidence[],
  aiEvidence: Array<{ conclusionId: string; summary: string; confidence: Confidence; evidencePaths: string[]; uncertainty: string[] }>,
  inventory: RepositoryInventory,
  evidencePack: EvidencePack | null,
): StructuredConclusionEvidence[] {
  const byId = new Map<string, StructuredConclusionEvidence>();

  for (const item of staticEvidence) {
    byId.set(item.conclusionId, item);
  }

  for (const item of aiEvidence) {
    const converted: StructuredConclusionEvidence = {
      conclusionId: item.conclusionId,
      summary: item.summary,
      confidence: item.confidence,
      sourceMode: 'hybrid-reconciled',
      evidence: createEvidenceReferences(item.evidencePaths, inventory, evidencePack),
      uncertainty: item.uncertainty,
    };
    const existing = byId.get(item.conclusionId);
    if (!existing) {
      byId.set(item.conclusionId, converted);
      continue;
    }

    byId.set(item.conclusionId, {
      conclusionId: existing.conclusionId,
      summary: preferNonEmptyText(converted.summary, existing.summary),
      confidence: lowerConfidence(existing.confidence, converted.confidence),
      sourceMode: 'hybrid-reconciled',
      evidence: uniqueEvidenceReferences([...existing.evidence, ...converted.evidence]),
      uncertainty: uniqueStrings([...existing.uncertainty, ...converted.uncertainty]),
    });
  }

  return [...byId.values()];
}

function dedupeRiskAreas(areas: RiskAreaSummary[]): RiskAreaSummary[] {
  const byArea = new Map<string, RiskAreaSummary>();
  for (const area of areas) {
    const key = area.area.toLowerCase().trim();
    const existing = byArea.get(key);
    if (!existing) {
      byArea.set(key, area);
      continue;
    }

    byArea.set(key, {
      area: existing.area,
      whyRisky: existing.whyRisky.length >= area.whyRisky.length ? existing.whyRisky : area.whyRisky,
      confidence: lowerConfidence(existing.confidence, area.confidence),
      sourceMode: existing.sourceMode === area.sourceMode ? existing.sourceMode : 'hybrid-reconciled',
      evidence: uniqueEvidenceReferences([...existing.evidence, ...area.evidence]),
    });
  }
  return [...byArea.values()];
}

function uniqueEvidenceReferences(references: RepositoryUnderstanding['evidenceReferences']): RepositoryUnderstanding['evidenceReferences'] {
  const seen = new Set<string>();
  const output = [] as RepositoryUnderstanding['evidenceReferences'];
  for (const reference of references) {
    const key = `${reference.path}::${reference.chunkId ?? ''}::${reference.source}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(reference);
  }
  return output;
}

function deriveWorkflowConfidence(changeImpactCount: number, riskAreaCount: number, workflow: WorkflowGuidance): Confidence {
  const score = workflow.validationSteps.length + changeImpactCount + riskAreaCount;
  if (score >= 8) return 'high';
  if (score >= 3) return 'medium';
  return 'low';
}

function riskLevelWeight(level: ChangeImpact['riskLevel']): number {
  switch (level) {
    case 'high': return 3;
    case 'medium': return 2;
    case 'low': return 1;
  }
}

function lowerConfidence(left: Confidence, right: Confidence): Confidence {
  const weight = { low: 1, medium: 2, high: 3 };
  return weight[left] <= weight[right] ? left : right;
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase();
}

function preferNonEmptyText(preferred: string, fallback: string): string {
  return preferred.trim().length > 0 ? preferred : fallback;
}

function mergeNarrativeText(left: string, right: string): string {
  const first = left.trim();
  const second = right.trim();

  if (!first) return second;
  if (!second) return first;

  const normalizedFirst = first.toLowerCase();
  const normalizedSecond = second.toLowerCase();
  if (normalizedFirst === normalizedSecond) return first;
  if (normalizedFirst.includes(normalizedSecond)) return first;
  if (normalizedSecond.includes(normalizedFirst)) return second;

  return `${first} ${second}`;
}

function buildReconciliationContradictions(
  staticUnderstanding: RepositoryUnderstanding,
  final: { repositoryKind: string | null; repositoryRole: string | null; repositoryPurpose: string | null },
): StructuredContradiction[] {
  const existing = [...(staticUnderstanding.structuredContradictions ?? [])];

  // Add kind-level contradiction if static and AI disagree
  if (final.repositoryKind && final.repositoryKind !== staticUnderstanding.repositoryKind) {
    existing.push(createTypedContradiction({
      type: 'static-vs-ai-contradiction',
      dimension: 'repository-kind',
      staticClaim: staticUnderstanding.repositoryKind,
      aiClaim: final.repositoryKind,
      finalClaim: final.repositoryKind,
      evidence: staticUnderstanding.evidence.slice(0, 4),
      severity: 'high',
      maintainerReviewRequired: true,
      confidenceMustBeReduced: true,
      resolutionNote: null,
    }));
  }

  return existing;
}
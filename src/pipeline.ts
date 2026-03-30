import * as path from 'node:path';
import { scanRepository, createAnalyzerContext } from './scanner.js';
import {
  analyzeLanguages,
  analyzePackageManagers,
  analyzeBuildSystems,
  analyzeTestSystems,
  analyzeLinting,
  analyzeCI,
  analyzeDocs,
  analyzeGit,
  analyzeStructure,
  analyzeReleases,
  analyzeContributing,
  analyzeDescription,
  synthesizeRepositoryUnderstanding,
  toProjectPurpose,
  analyzeCommands,
  analyzeUnknowns,
  synthesizeTrustLedger,
} from './analyzers/index.js';
import { discoverPackageJsonScriptsAsync, discoverMakefileTargetsAsync, synthesizeWorkflow, deduplicateCommands } from './analyzers/commands.js';
import {
  buildAIReadArtifactsFromInventory,
  buildEvidencePackFromInventory,
  buildRepositoryInventory,
  markRepositoryInventoryAIDelivery,
} from './ai/repository-inventory.js';
import {
  buildStructuredRepositoryUnderstanding,
  reconcileAIRepositoryUnderstanding,
} from './ai/structured-analysis.js';
import type { AnalysisResult, HybridVerdict, HybridVerdictDimension, RepositoryUnderstanding, StructuredContradiction, SynthesisSource, VerdictAgreement } from './types.js';
import type { AIProviderConfig, AIRepositoryAnalysisRequest, AIRepositoryAnalysisResult } from './ai/types.js';
import {
  createConfidenceContradiction,
  createKindClassificationContradiction,
  createTypedContradiction,
  uniqueStrings,
} from './output-normalization.js';

const VERSION = '1.0.0';

export interface PipelineOptions {
  onProgress?: (step: string) => void;
  aiConfig?: AIProviderConfig;
}

/**
 * The main analysis pipeline. Scans a repository, runs all analyzers,
 * and produces a unified AnalysisResult.
 *
 * When aiConfig is provided, AI-assisted synthesis augments the static
 * analysis. The trust model ensures AI output is always labeled separately.
 */
export async function analyze(repoPath: string, options: PipelineOptions = {}): Promise<AnalysisResult> {
  const absPath = path.resolve(repoPath);
  const repoName = path.basename(absPath);
  const progress = options.onProgress ?? (() => {});

  // Step 1: Scan file tree
  progress('Scanning file tree');
  const { fileTree, fileCount, directoryCount } = await scanRepository(absPath);

  // Step 2: Create context
  const ctx = createAnalyzerContext(absPath, fileTree);

  // Step 2b: Inventory the repository for staged reading and evidence traceability
  progress('Building repository inventory');
  let repositoryInventory = await buildRepositoryInventory(ctx);

  // Step 3: Run analyzers
  progress('Analyzing languages');
  const { languages, primaryLanguage } = analyzeLanguages(ctx);

  progress('Detecting package managers');
  const packageManagers = await analyzePackageManagers(ctx);

  progress('Detecting build systems');
  const buildSystems = await analyzeBuildSystems(ctx);

  progress('Detecting test frameworks');
  const testSystems = await analyzeTestSystems(ctx);

  progress('Detecting linting tools');
  const linting = await analyzeLinting(ctx);

  progress('Detecting CI/CD');
  const ci = await analyzeCI(ctx);

  progress('Scanning documentation');
  const docs = analyzeDocs(ctx);

  progress('Analyzing git');
  const git = analyzeGit(absPath);

  progress('Analyzing structure');
  const { directoryRoles, importantFiles, cautionAreas } = analyzeStructure(ctx);

  progress('Detecting release process');
  const release = await analyzeReleases(ctx);

  progress('Analyzing contribution setup');
  const contributing = await analyzeContributing(ctx);

  progress('Extracting project description');
  const description = await analyzeDescription(ctx);

  progress('Synthesizing repository understanding');
  let repositoryUnderstanding = await synthesizeRepositoryUnderstanding(ctx, {
    repoName,
    description,
    docs,
    hasCi: ci.length > 0,
    languages,
    primaryLanguage,
    packageManagers,
    buildSystems,
    testSystems,
    linting,
    directoryRoles,
    cautionAreas,
    ci,
  });

  progress('Synthesizing commands');
  let safeCommands = analyzeCommands(ctx, buildSystems, testSystems, linting);

  // Discover additional commands from package.json and Makefile
  const additionalPkgCmds = await discoverPackageJsonScriptsAsync(ctx, safeCommands);
  const additionalMakeCmds = await discoverMakefileTargetsAsync(ctx, safeCommands);
  safeCommands = deduplicateCommands([...safeCommands, ...additionalPkgCmds, ...additionalMakeCmds]);

  // Step 4: Synthesize workflow guidance
  progress('Synthesizing workflow guidance');
  const workflow = synthesizeWorkflow(
    ctx, safeCommands, testSystems, linting, buildSystems,
    contributing, cautionAreas, docs, directoryRoles, importantFiles,
  );

  // Step 5: Build inventory-backed evidence and structured static understanding
  progress('Preparing evidence artifacts');
  const evidencePack = buildEvidencePackFromInventory(repositoryInventory);
  if (repositoryUnderstanding) {
    repositoryUnderstanding = buildStructuredRepositoryUnderstanding(repositoryUnderstanding, {
      cautionAreas,
      workflow,
      repositoryInventory,
      evidencePack,
    });
  }

  // Step 6: AI-assisted staged repository analysis (optional)
  let aiRepositoryAnalysis: AIRepositoryAnalysisResult | null = null;
  const aiEnabled = !!options.aiConfig;
  let synthesisSource: SynthesisSource = repositoryUnderstanding?.synthesisSource ?? 'static';
  let hybridVerdict: HybridVerdict | null = null;

  if (aiEnabled && options.aiConfig && repositoryUnderstanding) {
    progress('Running staged AI repository analysis');
    try {
      const { requestAIRepositoryAnalysis } = await import('./ai/provider.js');
      const readArtifacts = buildAIReadArtifactsFromInventory(repositoryInventory);
      const aiAwareInventory = markRepositoryInventoryAIDelivery(
        repositoryInventory,
        readArtifacts.map(artifact => artifact.path),
        readArtifacts.flatMap(artifact => artifact.chunks.map(chunk => chunk.id)),
      );

      // Capture static conclusions before AI merge for hybrid verdict
      const staticKind = repositoryUnderstanding.repositoryKind;
      const staticPurpose = repositoryUnderstanding.repositoryPurpose;
      const staticConfidence = repositoryUnderstanding.architecturalConfidence;

      aiRepositoryAnalysis = await requestAIRepositoryAnalysis(options.aiConfig, {
        repositoryName: repoName,
        fileTree,
        staticSignals: buildAIStaticSignals(
          description?.value ?? null,
          languages.map(language => language.name),
          primaryLanguage?.name ?? null,
          packageManagers.map(pm => pm.name),
          buildSystems.map(bs => bs.name),
          testSystems.map(ts => ts.framework),
          linting.map(tool => tool.tool),
          ci.map(entry => entry.platform),
          directoryRoles.map(role => ({ path: role.path, role: role.role })),
          repositoryUnderstanding,
          aiAwareInventory,
          evidencePack,
        ),
        repositoryInventory: aiAwareInventory,
        readArtifacts,
      });

      repositoryInventory = aiAwareInventory;
      repositoryUnderstanding = reconcileAIRepositoryUnderstanding(
        repositoryUnderstanding,
        aiRepositoryAnalysis,
        repositoryInventory,
        evidencePack,
      );
      synthesisSource = repositoryUnderstanding.synthesisSource;

      // Build hybrid verdict
      hybridVerdict = buildHybridVerdict(
        staticKind, staticPurpose, staticConfidence,
        aiRepositoryAnalysis.finalAnalysis.repositoryKind,
        aiRepositoryAnalysis.finalAnalysis.repositoryPurpose,
        aiRepositoryAnalysis.finalAnalysis.sectionConfidence.finalSynthesis,
        repositoryUnderstanding,
      );
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown AI error';
      progress(`AI repository analysis failed: ${errorMessage}. Continuing with structured static analysis.`);
      if (repositoryUnderstanding) {
        const failureNote = `AI staged repository analysis was requested but failed: ${errorMessage}. Results remain grounded in static analysis plus the repository inventory.`;
        repositoryUnderstanding.aiSynthesisNotes = uniqueStrings([...(repositoryUnderstanding.aiSynthesisNotes ?? []), failureNote]);
        repositoryUnderstanding.aiUncertaintyNotes = uniqueStrings([...(repositoryUnderstanding.aiUncertaintyNotes ?? []), failureNote]);
      }
    }
  }

  const projectPurpose = toProjectPurpose(repositoryUnderstanding);

  // Step 7: Build partial result for unknowns analysis
  const partialResult: Partial<AnalysisResult> = {
    description,
    languages,
    testSystems,
    buildSystems,
    ci,
    linting,
    release,
    contributing,
    defaultBranch: git.defaultBranch,
  };

  progress('Identifying unknowns');
  const unknowns = analyzeUnknowns(partialResult);

  // Step 8: Assemble final result
  const baseResult: Omit<AnalysisResult, 'trust'> = {
    repoPath: absPath,
    repoName,
    analyzedAt: new Date().toISOString().split('T')[0],
    version: VERSION,
    description,
    languages,
    primaryLanguage,
    packageManagers,
    buildSystems,
    testSystems,
    linting,
    ci,
    docs,
    release,
    contributing,
    directoryRoles,
    importantFiles,
    safeCommands,
    cautionAreas,
    hasGit: git.hasGit,
    defaultBranch: git.defaultBranch,
    recentCommitCount: git.recentCommitCount,
    workflow,
    projectPurpose,
    repositoryUnderstanding,
    repositoryInventory,
    evidencePack,
    hybridVerdict,
    aiAnalysis: {
      enabled: aiEnabled,
      provider: options.aiConfig?.provider ?? null,
      model: options.aiConfig?.model ?? null,
      synthesisSource,
      synthesisTimestamp: aiRepositoryAnalysis ? new Date().toISOString() : null,
    },
    unknowns,
    fileTree,
    fileCount,
    directoryCount,
  };

  const trust = synthesizeTrustLedger(baseResult);
  return { ...baseResult, trust };
}

function buildAIStaticSignals(
  description: string | null,
  languages: string[],
  primaryLanguage: string | null,
  packageManagers: string[],
  buildSystems: string[],
  testFrameworks: string[],
  lintingTools: string[],
  ciPlatforms: string[],
  directoryRoles: Array<{ path: string; role: string }>,
  understanding: RepositoryUnderstanding,
  repositoryInventory: AnalysisResult['repositoryInventory'],
  evidencePack: AnalysisResult['evidencePack'],
): AIRepositoryAnalysisRequest['staticSignals'] {
  return {
    description,
    readmeExcerpt: extractReadmeExcerpt(evidencePack),
    languages,
    primaryLanguage,
    packageManagers,
    buildSystems,
    testFrameworks,
    lintingTools,
    ciPlatforms,
    directoryRoles,
    entrypoints: understanding.likelyEntrypoints,
    functionalAreas: understanding.functionalAreas.map(area => ({
      name: area.name,
      role: area.role,
      centrality: area.centrality,
    })),
    repositoryKind: understanding.repositoryKind,
    repositoryRole: understanding.repositoryRole,
    staticPurposeSummary: understanding.repositoryPurpose,
    staticCodebaseExplanation: understanding.codebaseExplanation,
    evidencePack: (evidencePack?.entries ?? []).map(entry => ({ path: entry.path, content: entry.content })),
    repositoryScale: repositoryInventory.repositoryScale,
    classificationSummary: repositoryInventory.classificationSummary.map(item => ({ role: item.role, count: item.count })),
    fileCoverageSummary: {
      meaningfulFiles: repositoryInventory.coverageSummary.meaningfulFiles,
      totalMeaningfulLines: repositoryInventory.coverageSummary.totalMeaningfulLines,
      filesSelectedForDeepReading: repositoryInventory.coverageSummary.filesSelectedForDeepReading,
      filesFullyRead: repositoryInventory.coverageSummary.filesFullyRead,
      filesPartiallyRead: repositoryInventory.coverageSummary.filesPartiallyRead,
      filesSummarized: repositoryInventory.coverageSummary.filesSummarized,
      fullReadFeasible: repositoryInventory.coverageSummary.fullReadFeasible,
      strategySummary: repositoryInventory.coverageSummary.strategySummary,
    },
    importantFiles: repositoryInventory.classifiedFiles
      .filter(file => file.includeInEvidence)
      .sort((left, right) => right.importanceScore - left.importanceScore)
      .slice(0, 20)
      .map(file => ({
        path: file.path,
        role: file.role,
        importanceScore: file.importanceScore,
        readMode: file.readMode,
        inclusionReason: file.inclusionReason,
      })),
  };
}

function extractReadmeExcerpt(evidencePack: AnalysisResult['evidencePack']): string | null {
  const readmeEntry = (evidencePack?.entries ?? []).find(entry => entry.category === 'docs' || /^README(\.|$)/i.test(entry.path));
  if (!readmeEntry) return null;

  const excerpt = readmeEntry.content
    .split('\n')
    .slice(0, 12)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  return excerpt.length > 400 ? `${excerpt.slice(0, 397)}...` : excerpt;
}

function isValidKind(kind: string): boolean {
  return ['product', 'service', 'library', 'cli', 'fixture', 'example', 'test-harness', 'tooling', 'starter-template', 'docs-reference', 'demo-app', 'internal-tool', 'unknown'].includes(kind);
}

/**
 * Build a hybrid verdict comparing static and AI conclusions.
 * V7: Multi-dimensional comparison with structured contradictions,
 * near-tie detection, agreement gradation, and runtime shape awareness.
 */
function buildHybridVerdict(
  staticKind: string,
  staticPurpose: string,
  staticConfidence: 'high' | 'medium' | 'low',
  aiKind: string | null,
  aiPurpose: string | null,
  aiConfidence: 'high' | 'medium' | 'low',
  merged: RepositoryUnderstanding,
): HybridVerdict {
  const contradictions: string[] = [];
  const structuredContradictions: StructuredContradiction[] = [];
  const trustAdjustments: string[] = [];
  const dimensions: HybridVerdictDimension[] = [];

  const effectiveAiKind = aiKind && isValidKind(aiKind) ? aiKind : null;

  // ── Kind dimension ──
  const kindAgreement = determineAgreement(staticKind, effectiveAiKind);
  dimensions.push({
    dimension: 'repository-kind',
    staticConclusion: staticKind,
    aiConclusion: effectiveAiKind,
    finalConclusion: merged.repositoryKind,
    staticConfidence,
    aiConfidence: effectiveAiKind ? aiConfidence : null,
    mergedConfidence: contradictions.length > 0 ? 'low' : lowerOfConfidences(staticConfidence, aiConfidence),
    agreement: kindAgreement,
    escalationRequired: kindAgreement === 'contradiction' || kindAgreement === 'maintainer-review-required',
    reasoning: `Kind: static=${staticKind}, AI=${effectiveAiKind ?? 'n/a'}, agreement=${kindAgreement}.`,
  });

  if (effectiveAiKind && effectiveAiKind !== staticKind) {
    const kindContradiction = createKindClassificationContradiction(staticKind, effectiveAiKind);
    contradictions.push(kindContradiction);

    // Determine whether this is a true contradiction or a partial-agreement
    const similar = areSimilarKinds(staticKind, effectiveAiKind);
    const kindSeverity = similar ? 'medium' as const : 'high' as const;
    structuredContradictions.push(createTypedContradiction({
      type: 'static-vs-ai-contradiction',
      dimension: 'repository-kind',
      staticClaim: staticKind,
      aiClaim: effectiveAiKind,
      finalClaim: merged.repositoryKind,
      evidence: merged.evidence.slice(0, 4),
      severity: kindSeverity,
      maintainerReviewRequired: true,
      confidenceMustBeReduced: true,
      resolutionNote: similar
        ? `${staticKind} and ${effectiveAiKind} are related categories; final classification may be acceptable but should be verified.`
        : null,
    }));

    trustAdjustments.push(
      'Kind classification confidence lowered due to static/AI disagreement. Maintainer review recommended.'
    );
  }

  // ── Purpose dimension ──
  const purposeAgreement = effectiveAiKind ? (aiPurpose ? 'partial-agreement' as const : 'agreement' as const) : 'agreement' as const;
  dimensions.push({
    dimension: 'repository-purpose',
    staticConclusion: staticPurpose,
    aiConclusion: aiPurpose ?? null,
    finalConclusion: merged.repositoryPurpose,
    staticConfidence,
    aiConfidence: aiPurpose ? aiConfidence : null,
    mergedConfidence: lowerOfConfidences(staticConfidence, aiConfidence),
    agreement: purposeAgreement,
    escalationRequired: false,
    reasoning: 'Purpose descriptions naturally vary in phrasing; agreement is assessed at the conceptual level.',
  });

  // ── Confidence dimension ──
  if (aiConfidence === 'high' && staticConfidence === 'low') {
    contradictions.push(createConfidenceContradiction());
    structuredContradictions.push(createTypedContradiction({
      type: 'model-overreach',
      dimension: 'confidence-level',
      staticClaim: `static confidence: ${staticConfidence}`,
      aiClaim: `AI confidence: ${aiConfidence}`,
      finalClaim: 'Confidence downgraded to medium due to weak static foundation.',
      evidence: [],
      severity: 'medium',
      maintainerReviewRequired: false,
      confidenceMustBeReduced: true,
      resolutionNote: 'AI confidence downgraded to medium due to weak static evidence foundation.',
    }));
    trustAdjustments.push('AI confidence downgraded to medium due to weak static evidence foundation.');
  }

  if (aiConfidence === 'low' && staticConfidence === 'high') {
    structuredContradictions.push(createTypedContradiction({
      type: 'trust-adjustment',
      dimension: 'confidence-level',
      staticClaim: `static confidence: ${staticConfidence}`,
      aiClaim: `AI confidence: ${aiConfidence}`,
      finalClaim: 'Static analysis is more reliable for this repository.',
      evidence: [],
      severity: 'low',
      maintainerReviewRequired: false,
      confidenceMustBeReduced: false,
      resolutionNote: 'AI expressed low confidence; static analysis is preferred.',
    }));
    trustAdjustments.push('AI expressed low confidence; static analysis is more reliable for this repository.');
  }

  // ── Near-tie detection ──
  // Near-ties are NOT contradictions — they are ambiguity signals
  const nearTieDetected = merged.repositoryKindCandidates.some(c => c.nearTie === true);
  const nearTieNote = nearTieDetected
    ? `Near-tie detected among kind candidates. The top candidate does not dominate clearly. Treat the final kind classification with reduced confidence.`
    : null;

  if (nearTieDetected && !structuredContradictions.some(c => c.type === 'near-tie')) {
    structuredContradictions.push(createTypedContradiction({
      type: 'near-tie',
      dimension: 'repository-kind',
      staticClaim: `Candidates are near-tied`,
      aiClaim: effectiveAiKind ? `AI suggested ${effectiveAiKind}` : null,
      finalClaim: `Final kind: ${merged.repositoryKind} (near-tie; confidence reduced)`,
      evidence: merged.repositoryKindCandidates.slice(0, 3).map(c => `${c.kind}: ${c.score.toFixed(2)}`),
      severity: 'medium',
      maintainerReviewRequired: true,
      confidenceMustBeReduced: true,
      resolutionNote: 'Near-tie between candidates; this is ambiguity, not a disagreement.',
      blocksTrust: false,
    }));
  }

  // ── Determine merged confidence ──
  // Genuine contradictions force low confidence; near-ties and trust-adjustments only reduce to medium
  let mergedConfidence: 'high' | 'medium' | 'low';
  const genuineContradictions = structuredContradictions.filter(c => c.type === 'static-vs-ai-contradiction');
  if (genuineContradictions.some(c => c.severity === 'critical' || c.severity === 'high')) {
    mergedConfidence = 'low';
  } else if (genuineContradictions.some(c => c.confidenceMustBeReduced)) {
    mergedConfidence = 'low';
  } else if (nearTieDetected || structuredContradictions.some(c => c.type === 'model-overreach')) {
    mergedConfidence = 'medium';
  } else if (staticConfidence === 'high' && aiConfidence === 'high') {
    mergedConfidence = 'high';
  } else if (staticConfidence === 'high' || aiConfidence === 'high') {
    mergedConfidence = 'medium';
  } else {
    mergedConfidence = staticConfidence;
  }

  // ── Overall agreement ──
  const overallAgreement = determineOverallAgreement(dimensions, structuredContradictions, nearTieDetected);

  const verdictReasoning = buildVerdictReasoning(overallAgreement, structuredContradictions, merged, staticKind, mergedConfidence, nearTieDetected);

  return {
    finalKind: merged.repositoryKind,
    finalPurpose: merged.repositoryPurpose,
    staticKind: staticKind as any,
    staticPurpose,
    staticConfidence,
    aiKind: effectiveAiKind as any,
    aiPurpose: aiPurpose || null,
    aiConfidence,
    agreement: overallAgreement,
    contradictions,
    structuredContradictions,
    trustAdjustments,
    verdictReasoning,
    mergedConfidence,
    dimensions,
    nearTieDetected,
    nearTieNote,
    runtimeShape: merged.runtimeShape,
  };
}

function determineAgreement(staticValue: string, aiValue: string | null): VerdictAgreement {
  if (!aiValue) return 'agreement';
  if (aiValue === staticValue) return 'agreement';
  if (areSimilarKinds(staticValue, aiValue)) return 'partial-agreement';
  return 'contradiction';
}

function areSimilarKinds(a: string, b: string): boolean {
  const groups = [
    ['fixture', 'test-harness', 'example'],
    ['service', 'product'],
    ['cli', 'tooling', 'internal-tool'],
    ['library', 'tooling'],
  ];
  return groups.some(group => group.includes(a) && group.includes(b));
}

function determineOverallAgreement(
  dimensions: HybridVerdictDimension[],
  contradictions: StructuredContradiction[],
  nearTieDetected: boolean,
): VerdictAgreement {
  // Only genuine static-vs-AI contradictions should produce a 'contradiction' verdict
  const genuineContradictions = contradictions.filter(c => c.type === 'static-vs-ai-contradiction');
  if (genuineContradictions.some(c => c.severity === 'critical' || c.severity === 'high')) return 'contradiction';
  if (genuineContradictions.some(c => c.severity === 'medium')) return 'ambiguous';

  // Near-ties and model overreach produce ambiguity, not contradiction
  if (nearTieDetected) return 'ambiguous';
  if (contradictions.some(c => c.type === 'model-overreach' && c.severity === 'medium')) return 'ambiguous';

  if (dimensions.every(d => d.agreement === 'agreement')) return 'agreement';
  if (dimensions.some(d => d.agreement === 'contradiction')) return 'contradiction';
  if (dimensions.some(d => d.agreement === 'partial-agreement')) return 'partial-agreement';
  return 'agreement';
}

function buildVerdictReasoning(
  agreement: VerdictAgreement,
  contradictions: StructuredContradiction[],
  merged: RepositoryUnderstanding,
  _staticKind: string,
  mergedConfidence: string,
  nearTieDetected: boolean,
): string {
  const parts: string[] = [];

  switch (agreement) {
    case 'agreement':
      parts.push(`Static and AI analysis agree. Final classification "${merged.repositoryKind}" has ${mergedConfidence} confidence.`);
      break;
    case 'partial-agreement':
      parts.push(`Static and AI analysis partially agree (related categories). Final classification "${merged.repositoryKind}" uses ${mergedConfidence} confidence.`);
      break;
    case 'ambiguous':
      parts.push(`Classification is ambiguous. Final kind "${merged.repositoryKind}" chosen with ${mergedConfidence} confidence. Maintainer review recommended.`);
      break;
    case 'contradiction':
      parts.push(`Static and AI analysis disagree on ${contradictions.length} point(s). Final verdict uses ${merged.repositoryKind} with lowered confidence. Maintainer should review contradictions.`);
      break;
    case 'unresolved':
      parts.push(`Classification result is unresolved. Evidence is insufficient for a strong verdict.`);
      break;
    case 'maintainer-review-required':
      parts.push(`Classification requires explicit maintainer review before automation can proceed.`);
      break;
  }

  if (nearTieDetected) {
    parts.push('Near-tie detected among top candidates; the winning kind does not clearly dominate.');
  }

  if (merged.runtimeShape && merged.runtimeShape !== 'minimal or unresolved') {
    const purposeKinds = ['fixture', 'test-harness', 'example', 'demo-app', 'starter-template'];
    if (purposeKinds.includes(merged.repositoryKind)) {
      parts.push(`Runtime shape is ${merged.runtimeShape}, but explicit purpose signals place the repository kind as "${merged.repositoryKind}".`);
    }
  }

  return parts.join(' ');
}

function lowerOfConfidences(a: 'high' | 'medium' | 'low', b: 'high' | 'medium' | 'low'): 'high' | 'medium' | 'low' {
  const w = { low: 1, medium: 2, high: 3 };
  return w[a] <= w[b] ? a : b;
}

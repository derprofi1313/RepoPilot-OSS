/**
 * AI provider client for RepoPilot.
 *
 * Implements a unified interface for sending synthesis prompts
 * to supported LLM providers. This module:
 * - Never logs or writes API keys
 * - Times out gracefully
 * - Returns structured synthesis results
 * - Handles provider-specific API formats
 * - Builds evidence-pack-aware prompts that ground claims in file contents
 */

import type {
  AIIdentityPassResult,
  AIReadArtifact,
  AIRepositoryAnalysisRequest,
  AIRepositoryAnalysisResult,
  AIReviewPassResult,
  AIRiskWorkflowPassResult,
  AIStructurePassResult,
  AIProviderConfig,
  AISynthesisRequest,
  AISynthesisResult,
  AIProviderName,
  AIFinalStructuredAnalysis,
} from './types.js';
import { AI_PROVIDERS } from './types.js';

const TIMEOUT_MS = 90_000;

/**
 * Send a synthesis request to the configured AI provider.
 * Returns a structured synthesis result or throws on failure.
 */
export async function requestAISynthesis(
  config: AIProviderConfig,
  request: AISynthesisRequest,
): Promise<AISynthesisResult> {
  const prompt = buildSynthesisPrompt(request);
  const providerInfo = AI_PROVIDERS[config.provider];
  const model = config.model ?? providerInfo.defaultModel;
  const baseUrl = config.baseUrl ?? providerInfo.baseUrl;

  const rawResponse = await callProvider(config.provider, baseUrl, config.apiKey, model, prompt);
  return parseSynthesisResponse(rawResponse);
}

/**
 * Validate that we can reach the provider and the API key works.
 * Returns true if a simple request succeeds, false otherwise.
 */
export async function validateConnection(config: AIProviderConfig): Promise<{ valid: boolean; error?: string }> {
  try {
    const providerInfo = AI_PROVIDERS[config.provider];
    const model = config.model ?? providerInfo.defaultModel;
    const baseUrl = config.baseUrl ?? providerInfo.baseUrl;

    const response = await callProvider(
      config.provider,
      baseUrl,
      config.apiKey,
      model,
      'Respond with exactly: OK',
    );

    if (response && response.length > 0) {
      return { valid: true };
    }

    return { valid: false, error: 'Empty response from provider' };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const withoutConfiguredKey = config.apiKey
      ? message.replaceAll(config.apiKey, '***')
      : message;
    return { valid: false, error: sanitizeError(withoutConfiguredKey) };
  }
}

export async function requestAIRepositoryAnalysis(
  config: AIProviderConfig,
  request: AIRepositoryAnalysisRequest,
): Promise<AIRepositoryAnalysisResult> {
  const rawResponses: Partial<Record<
    'repository-identity' | 'codebase-structure' | 'edit-risk-workflow' | 'review-contradiction' | 'final-synthesis',
    string
  >> = {};

  const identityArtifacts = selectArtifactsForPass(request.readArtifacts, 'repository-identity');
  const identityRaw = await requestJsonPrompt(config, buildIdentityPassPrompt(request, identityArtifacts));
  rawResponses['repository-identity'] = identityRaw;
  const identity = parseIdentityPass(identityRaw);

  const structureArtifacts = selectArtifactsForPass(request.readArtifacts, 'codebase-structure');
  const structureRaw = await requestJsonPrompt(
    config,
    buildStructurePassPrompt(request, identity, structureArtifacts),
  );
  rawResponses['codebase-structure'] = structureRaw;
  const structure = parseStructurePass(structureRaw);

  const riskArtifacts = selectArtifactsForPass(request.readArtifacts, 'edit-risk-workflow');
  const riskRaw = await requestJsonPrompt(
    config,
    buildRiskWorkflowPassPrompt(request, identity, structure, riskArtifacts),
  );
  rawResponses['edit-risk-workflow'] = riskRaw;
  const riskWorkflow = parseRiskWorkflowPass(riskRaw);

  const reviewArtifacts = selectArtifactsForPass(request.readArtifacts, 'review-contradiction');
  const reviewRaw = await requestJsonPrompt(
    config,
    buildReviewPassPrompt(request, identity, structure, riskWorkflow, reviewArtifacts),
  );
  rawResponses['review-contradiction'] = reviewRaw;
  const review = parseReviewPass(reviewRaw);

  const finalRaw = await requestJsonPrompt(
    config,
    buildFinalSynthesisPrompt(request, identity, structure, riskWorkflow, review),
  );
  rawResponses['final-synthesis'] = finalRaw;
  const finalAnalysis = parseFinalSynthesis(finalRaw, identity, structure, riskWorkflow, review);

  return {
    passOutputs: {
      identity,
      structure,
      riskWorkflow,
      review,
    },
    finalAnalysis,
    rawResponses,
  };
}

async function requestJsonPrompt(config: AIProviderConfig, prompt: string): Promise<string> {
  const providerInfo = AI_PROVIDERS[config.provider];
  const model = config.model ?? providerInfo.defaultModel;
  const baseUrl = config.baseUrl ?? providerInfo.baseUrl;
  return callProvider(config.provider, baseUrl, config.apiKey, model, prompt);
}

function selectArtifactsForPass(
  artifacts: AIReadArtifact[],
  pass: 'repository-identity' | 'codebase-structure' | 'edit-risk-workflow' | 'review-contradiction',
): AIReadArtifact[] {
  return artifacts
    .filter(artifact => artifact.passes.includes(pass))
    .sort((left, right) => right.importanceScore - left.importanceScore);
}

function buildIdentityPassPrompt(request: AIRepositoryAnalysisRequest, artifacts: AIReadArtifact[]): string {
  return [
    'You are the repository identity analysis pass for RepoPilot OSS.',
    'Study the repository inventory, file coverage, and supplied file contents to determine what this repository really is and why it exists.',
    '',
    renderRepositoryContext(request),
    '',
    'PASS GOAL:',
    '- Determine repositoryPurpose, repositoryRole, repositoryKind, repositoryKindCandidates, and whyThisRepoLikelyExists.',
    '- Distinguish direct file evidence from inference. If evidence is thin, say so in aiUncertaintyNotes.',
    '- If this looks like a fixture, example, or test-harness, say that explicitly.',
    '- Do not explain code structure in depth here; reserve that for later passes.',
    '',
    renderArtifactBlock('IDENTITY READ SET', artifacts),
    '',
    'Return ONLY JSON with this schema:',
    '{',
    '  "repositoryPurpose": string,',
    '  "repositoryRole": string,',
    '  "repositoryKind": string | null,',
    '  "repositoryKindCandidates": [{ "kind": string, "score": number, "reasoning": string[] }],',
    '  "whyThisRepoLikelyExists": string,',
    '  "evidencePaths": string[],',
    '  "maintainerConfirmations": string[],',
    '  "aiUncertaintyNotes": string[],',
    '  "reviewNotes": string[],',
    '  "confidence": "high" | "medium" | "low"',
    '}',
  ].join('\n');
}

function buildStructurePassPrompt(
  request: AIRepositoryAnalysisRequest,
  identity: AIIdentityPassResult,
  artifacts: AIReadArtifact[],
): string {
  return [
    'You are the codebase-structure analysis pass for RepoPilot OSS.',
    'Use actual code and config contents to explain how the repository works. This pass must be code-aware and evidence-grounded.',
    '',
    renderRepositoryContext(request),
    '',
    'IDENTITY PASS OUTPUT:',
    JSON.stringify(identity, null, 2),
    '',
    renderArtifactBlock('STRUCTURE READ SET', artifacts),
    '',
    'PASS GOAL:',
    '- Produce a code-aware explanation of major modules, entrypoints, central modules, and important supporting modules.',
    '- Base your reasoning on actual code and chunk contents, not just filenames.',
    '- If important modules appear unread or only partially covered, mention that through confidence and evidencePaths.',
    '',
    'Return ONLY JSON with this schema:',
    '{',
    '  "codebaseExplanation": string,',
    '  "majorFunctionalAreas": string[],',
    '  "likelyEntrypoints": string[],',
    '  "centralModules": string[],',
    '  "importantSupportingModules": string[],',
    '  "architecturalObservations": string[],',
    '  "keyInsights": string[],',
    '  "evidencePaths": string[],',
    '  "confidence": "high" | "medium" | "low"',
    '}',
  ].join('\n');
}

function buildRiskWorkflowPassPrompt(
  request: AIRepositoryAnalysisRequest,
  identity: AIIdentityPassResult,
  structure: AIStructurePassResult,
  artifacts: AIReadArtifact[],
): string {
  return [
    'You are the edit-risk and workflow analysis pass for RepoPilot OSS.',
    'Use real file contents to identify risky edit areas, change impact, validation expectations, and agent edit strategies.',
    '',
    renderRepositoryContext(request),
    '',
    'IDENTITY PASS OUTPUT:',
    JSON.stringify(identity, null, 2),
    '',
    'STRUCTURE PASS OUTPUT:',
    JSON.stringify(structure, null, 2),
    '',
    renderArtifactBlock('RISK AND WORKFLOW READ SET', artifacts),
    '',
    'PASS GOAL:',
    '- Identify riskAreas with file-backed evidence.',
    '- Produce changeImpactMap objects with relevant tests and validation commands when you can support them from evidence.',
    '- Produce agentEditStrategies that tell an engineer what to read first, what to validate, and when to escalate.',
    '- Produce maintainerConfirmations only for genuinely unresolved or high-impact issues.',
    '',
    'Return ONLY JSON with this schema:',
    '{',
    '  "riskAreas": [{ "area": string, "whyRisky": string, "evidencePaths": string[], "confidence": "high" | "medium" | "low" }],',
    '  "changeImpactMap": [{ "area": string, "riskLevel": "low" | "medium" | "high", "affectedComponents": string[], "relevantTests": string[], "validationCommands": string[], "mitigation": string, "maintainerReviewAdvised": boolean }],',
    '  "agentEditStrategies": [{ "taskType": string, "guidance": string[], "readFirst": string[], "validationCommands": string[], "escalationTriggers": string[] }],',
    '  "maintainerConfirmations": string[],',
    '  "reviewNotes": string[],',
    '  "evidencePaths": string[],',
    '  "confidence": "high" | "medium" | "low"',
    '}',
  ].join('\n');
}

function buildReviewPassPrompt(
  request: AIRepositoryAnalysisRequest,
  identity: AIIdentityPassResult,
  structure: AIStructurePassResult,
  riskWorkflow: AIRiskWorkflowPassResult,
  artifacts: AIReadArtifact[],
): string {
  return [
    'You are the review and contradiction analysis pass for RepoPilot OSS.',
    'Challenge overconfident conclusions. Compare static signals with the prior AI pass outputs and with actual file coverage.',
    '',
    renderRepositoryContext(request),
    '',
    'IDENTITY PASS OUTPUT:',
    JSON.stringify(identity, null, 2),
    '',
    'STRUCTURE PASS OUTPUT:',
    JSON.stringify(structure, null, 2),
    '',
    'RISK PASS OUTPUT:',
    JSON.stringify(riskWorkflow, null, 2),
    '',
    renderArtifactBlock('REVIEW READ SET', artifacts),
    '',
    'PASS GOAL:',
    '- Identify contradictions between static signals and AI conclusions.',
    '- Identify when file coverage is too thin for a confident claim.',
    '- Separate aiUncertaintyNotes, reviewNotes, and maintainerConfirmations cleanly.',
    '- Do not restate the whole repository summary. Focus on contradictions, uncertainty, and review discipline.',
    '',
    'Return ONLY JSON with this schema:',
    '{',
    '  "contradictions": string[],',
    '  "aiUncertaintyNotes": string[],',
    '  "reviewNotes": string[],',
    '  "maintainerConfirmations": string[],',
    '  "evidenceCoverageNotes": string[],',
    '  "confidence": "high" | "medium" | "low"',
    '}',
  ].join('\n');
}

function buildFinalSynthesisPrompt(
  request: AIRepositoryAnalysisRequest,
  identity: AIIdentityPassResult,
  structure: AIStructurePassResult,
  riskWorkflow: AIRiskWorkflowPassResult,
  review: AIReviewPassResult,
): string {
  return [
    'You are the final structured synthesis pass for RepoPilot OSS.',
    'You must reconcile the prior pass outputs into a single disciplined structured analysis object.',
    'Do not invent new substantive claims that are unsupported by the prior pass outputs or the static signals.',
    '',
    renderRepositoryContext(request),
    '',
    'IDENTITY PASS OUTPUT:',
    JSON.stringify(identity, null, 2),
    '',
    'STRUCTURE PASS OUTPUT:',
    JSON.stringify(structure, null, 2),
    '',
    'RISK PASS OUTPUT:',
    JSON.stringify(riskWorkflow, null, 2),
    '',
    'REVIEW PASS OUTPUT:',
    JSON.stringify(review, null, 2),
    '',
    'PASS GOAL:',
    '- Emit the final structured analysis object only.',
    '- Carry forward contradictions instead of hiding them.',
    '- Keep maintainerConfirmations, aiUncertaintyNotes, and reviewNotes distinct.',
    '- Populate evidenceByConclusion with evidence paths that support each major conclusion.',
    '- Populate sectionConfidence for repositoryIdentity, codebaseStructure, editRiskWorkflow, review, and finalSynthesis.',
    '',
    'Return ONLY JSON with this schema:',
    '{',
    '  "repositoryPurpose": string,',
    '  "repositoryRole": string,',
    '  "repositoryKind": string | null,',
    '  "repositoryKindCandidates": [{ "kind": string, "score": number, "reasoning": string[] }],',
    '  "whyThisRepoLikelyExists": string,',
    '  "codebaseExplanation": string,',
    '  "majorFunctionalAreas": string[],',
    '  "likelyEntrypoints": string[],',
    '  "centralModules": string[],',
    '  "importantSupportingModules": string[],',
    '  "riskAreas": [{ "area": string, "whyRisky": string, "evidencePaths": string[], "confidence": "high" | "medium" | "low" }],',
    '  "changeImpactMap": [{ "area": string, "riskLevel": "low" | "medium" | "high", "affectedComponents": string[], "relevantTests": string[], "validationCommands": string[], "mitigation": string, "maintainerReviewAdvised": boolean }],',
    '  "agentEditStrategies": [{ "taskType": string, "guidance": string[], "readFirst": string[], "validationCommands": string[], "escalationTriggers": string[] }],',
    '  "maintainerConfirmations": string[],',
    '  "aiUncertaintyNotes": string[],',
    '  "reviewNotes": string[],',
    '  "contradictions": string[],',
    '  "evidenceByConclusion": [{ "conclusionId": string, "summary": string, "confidence": "high" | "medium" | "low", "evidencePaths": string[], "uncertainty": string[] }],',
    '  "sectionConfidence": { "repositoryIdentity": "high" | "medium" | "low", "codebaseStructure": "high" | "medium" | "low", "editRiskWorkflow": "high" | "medium" | "low", "review": "high" | "medium" | "low", "finalSynthesis": "high" | "medium" | "low" }',
    '}',
  ].join('\n');
}

function renderRepositoryContext(request: AIRepositoryAnalysisRequest): string {
  return [
    `REPOSITORY: ${request.repositoryName}`,
    `REPOSITORY SCALE: ${request.staticSignals.repositoryScale}`,
    '',
    'STATIC SIGNALS:',
    `- Description: ${request.staticSignals.description ?? 'Not available'}`,
    `- README excerpt: ${request.staticSignals.readmeExcerpt ?? 'Not available'}`,
    `- Primary language: ${request.staticSignals.primaryLanguage ?? 'Unknown'}`,
    `- Languages: ${request.staticSignals.languages.join(', ') || 'None detected'}`,
    `- Package managers: ${request.staticSignals.packageManagers.join(', ') || 'None detected'}`,
    `- Build systems: ${request.staticSignals.buildSystems.join(', ') || 'None detected'}`,
    `- Test frameworks: ${request.staticSignals.testFrameworks.join(', ') || 'None detected'}`,
    `- Linting tools: ${request.staticSignals.lintingTools.join(', ') || 'None detected'}`,
    `- CI platforms: ${request.staticSignals.ciPlatforms.join(', ') || 'None detected'}`,
    `- Static repository kind: ${request.staticSignals.repositoryKind}`,
    `- Static repository role: ${request.staticSignals.repositoryRole}`,
    '',
    'CLASSIFICATION SUMMARY:',
    request.staticSignals.classificationSummary.map(item => `- ${item.role}: ${item.count}`).join('\n') || '- None',
    '',
    'FILE COVERAGE SUMMARY:',
    JSON.stringify(request.staticSignals.fileCoverageSummary, null, 2),
    '',
    'TOP IMPORTANT FILES:',
    request.staticSignals.importantFiles
      .map(file => `- ${file.path} [${file.role}, importance ${file.importanceScore}, ${file.readMode}] - ${file.inclusionReason}`)
      .join('\n') || '- None',
    '',
    'FILE TREE SAMPLE:',
    request.fileTree.slice(0, 160).join('\n'),
  ].join('\n');
}

function renderArtifactBlock(title: string, artifacts: AIReadArtifact[]): string {
  const lines = [title + ':'];
  if (artifacts.length === 0) {
    lines.push('No artifacts were selected for this pass.');
    return lines.join('\n');
  }

  for (const artifact of artifacts) {
    lines.push(`FILE: ${artifact.path}`);
    lines.push(`ROLE: ${artifact.role}`);
    lines.push(`READ MODE: ${artifact.readMode}`);
    lines.push(`IMPORTANCE: ${artifact.importanceScore}`);
    lines.push(`WHY INCLUDED: ${artifact.inclusionReason}`);
    for (const chunk of artifact.chunks) {
      lines.push(`-- CHUNK ${chunk.id} [${chunk.startLine}-${chunk.endLine}] (${chunk.reason}) --`);
      lines.push(chunk.content);
    }
    lines.push('');
  }

  return lines.join('\n');
}

function parseIdentityPass(raw: string): AIIdentityPassResult {
  const parsed = parseJsonObject(raw);
  return {
    repositoryPurpose: asString(parsed.repositoryPurpose, ''),
    repositoryRole: asString(parsed.repositoryRole, ''),
    repositoryKind: asRepositoryKindOrNull(parsed.repositoryKind),
    repositoryKindCandidates: asRepositoryKindCandidateArray(parsed.repositoryKindCandidates),
    whyThisRepoLikelyExists: asString(parsed.whyThisRepoLikelyExists, ''),
    evidencePaths: asStringArray(parsed.evidencePaths),
    maintainerConfirmations: asStringArray(parsed.maintainerConfirmations),
    aiUncertaintyNotes: asStringArray(parsed.aiUncertaintyNotes),
    reviewNotes: asStringArray(parsed.reviewNotes),
    confidence: asConfidence(parsed.confidence),
  };
}

function parseStructurePass(raw: string): AIStructurePassResult {
  const parsed = parseJsonObject(raw);
  return {
    codebaseExplanation: asString(parsed.codebaseExplanation, ''),
    majorFunctionalAreas: asStringArray(parsed.majorFunctionalAreas),
    likelyEntrypoints: asStringArray(parsed.likelyEntrypoints),
    centralModules: asStringArray(parsed.centralModules),
    importantSupportingModules: asStringArray(parsed.importantSupportingModules),
    architecturalObservations: asStringArray(parsed.architecturalObservations),
    keyInsights: asStringArray(parsed.keyInsights),
    evidencePaths: asStringArray(parsed.evidencePaths),
    confidence: asConfidence(parsed.confidence),
  };
}

function parseRiskWorkflowPass(raw: string): AIRiskWorkflowPassResult {
  const parsed = parseJsonObject(raw);
  return {
    riskAreas: asRiskAreaArray(parsed.riskAreas),
    changeImpactMap: asDetailedChangeImpactArray(parsed.changeImpactMap),
    agentEditStrategies: asDetailedAgentStrategyArray(parsed.agentEditStrategies),
    maintainerConfirmations: asStringArray(parsed.maintainerConfirmations),
    reviewNotes: asStringArray(parsed.reviewNotes),
    evidencePaths: asStringArray(parsed.evidencePaths),
    confidence: asConfidence(parsed.confidence),
  };
}

function parseReviewPass(raw: string): AIReviewPassResult {
  const parsed = parseJsonObject(raw);
  return {
    contradictions: asStringArray(parsed.contradictions),
    aiUncertaintyNotes: asStringArray(parsed.aiUncertaintyNotes),
    reviewNotes: asStringArray(parsed.reviewNotes),
    maintainerConfirmations: asStringArray(parsed.maintainerConfirmations),
    evidenceCoverageNotes: asStringArray(parsed.evidenceCoverageNotes),
    confidence: asConfidence(parsed.confidence),
  };
}

function parseFinalSynthesis(
  raw: string,
  identity: AIIdentityPassResult,
  structure: AIStructurePassResult,
  riskWorkflow: AIRiskWorkflowPassResult,
  review: AIReviewPassResult,
): AIFinalStructuredAnalysis {
  const parsed = parseJsonObject(raw);
  return {
    repositoryPurpose: asString(parsed.repositoryPurpose, identity.repositoryPurpose),
    repositoryRole: asString(parsed.repositoryRole, identity.repositoryRole),
    repositoryKind: asRepositoryKindOrNull(parsed.repositoryKind) ?? identity.repositoryKind,
    repositoryKindCandidates: asRepositoryKindCandidateArray(parsed.repositoryKindCandidates).length > 0
      ? asRepositoryKindCandidateArray(parsed.repositoryKindCandidates)
      : identity.repositoryKindCandidates,
    whyThisRepoLikelyExists: asString(parsed.whyThisRepoLikelyExists, identity.whyThisRepoLikelyExists),
    codebaseExplanation: asString(parsed.codebaseExplanation, structure.codebaseExplanation),
    majorFunctionalAreas: asStringArray(parsed.majorFunctionalAreas).length > 0
      ? asStringArray(parsed.majorFunctionalAreas)
      : structure.majorFunctionalAreas,
    likelyEntrypoints: asStringArray(parsed.likelyEntrypoints).length > 0
      ? asStringArray(parsed.likelyEntrypoints)
      : structure.likelyEntrypoints,
    centralModules: asStringArray(parsed.centralModules).length > 0
      ? asStringArray(parsed.centralModules)
      : structure.centralModules,
    importantSupportingModules: asStringArray(parsed.importantSupportingModules).length > 0
      ? asStringArray(parsed.importantSupportingModules)
      : structure.importantSupportingModules,
    riskAreas: asRiskAreaArray(parsed.riskAreas).length > 0
      ? asRiskAreaArray(parsed.riskAreas)
      : riskWorkflow.riskAreas,
    changeImpactMap: asDetailedChangeImpactArray(parsed.changeImpactMap).length > 0
      ? asDetailedChangeImpactArray(parsed.changeImpactMap)
      : riskWorkflow.changeImpactMap,
    agentEditStrategies: asDetailedAgentStrategyArray(parsed.agentEditStrategies).length > 0
      ? asDetailedAgentStrategyArray(parsed.agentEditStrategies)
      : riskWorkflow.agentEditStrategies,
    maintainerConfirmations: uniqueMergedStrings(
      asStringArray(parsed.maintainerConfirmations),
      identity.maintainerConfirmations,
      riskWorkflow.maintainerConfirmations,
      review.maintainerConfirmations,
    ),
    aiUncertaintyNotes: uniqueMergedStrings(
      asStringArray(parsed.aiUncertaintyNotes),
      identity.aiUncertaintyNotes,
      review.aiUncertaintyNotes,
    ),
    reviewNotes: uniqueMergedStrings(
      asStringArray(parsed.reviewNotes),
      identity.reviewNotes,
      riskWorkflow.reviewNotes,
      review.reviewNotes,
    ),
    contradictions: uniqueMergedStrings(asStringArray(parsed.contradictions), review.contradictions),
    evidenceByConclusion: asConclusionEvidenceArray(parsed.evidenceByConclusion),
    sectionConfidence: asSectionConfidence(parsed.sectionConfidence),
  };
}

function parseJsonObject(raw: string): Record<string, unknown> {
  const jsonMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/) ?? [null, raw];
  const jsonStr = jsonMatch[1]?.trim() ?? raw.trim();
  try {
    return JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function buildSynthesisPrompt(request: AISynthesisRequest): string {
  const signals = request.staticSignals;
  const pack = signals.evidencePack ?? [];

  // Categorize evidence pack entries by directory/role for structured referencing
  const evidenceByCategory = categorizeEvidence(pack);

  const evidencePackSection = pack.length > 0
    ? buildEvidencePackSection(pack, evidenceByCategory)
    : '\nEVIDENCE PACK: No file contents provided. Base your analysis only on the signals and file tree above.\n';

  return `You are an expert repository analyst performing deep synthesis for a coding agent manual generator. You receive static analysis signals AND actual file contents from a repository scanner. Your job is to produce a rigorous, evidence-grounded analysis that an AI coding agent can use to work safely in this repository.

REPOSITORY: ${request.repositoryName}

═══════════════════════════════════════════════════════════
SECTION 1: STATIC ANALYSIS SIGNALS (deterministic scanner output)
═══════════════════════════════════════════════════════════

- Description: ${signals.description ?? 'Not available'}
- README excerpt: ${signals.readmeExcerpt ?? 'Not available'}
- Primary language: ${signals.primaryLanguage ?? 'Unknown'}
- Languages: ${signals.languages.join(', ') || 'None detected'}
- Package managers: ${signals.packageManagers.join(', ') || 'None detected'}
- Build systems: ${signals.buildSystems.join(', ') || 'None detected'}
- Test frameworks: ${signals.testFrameworks.join(', ') || 'None detected'}
- Linting tools: ${signals.lintingTools.join(', ') || 'None detected'}
- CI platforms: ${signals.ciPlatforms.join(', ') || 'None detected'}
- Repository kind (static): ${signals.repositoryKind}
- Repository role (static): ${signals.repositoryRole}

DETECTED ENTRYPOINTS:
${signals.entrypoints.join(', ') || 'None detected'}

FUNCTIONAL AREAS:
${signals.functionalAreas.map(a => `- ${a.name} (${a.centrality}): ${a.role}`).join('\n') || 'None detected'}

DIRECTORY ROLES:
${signals.directoryRoles.map(d => `- ${d.path}: ${d.role}`).join('\n') || 'None detected'}

STATIC PURPOSE SUMMARY:
${signals.staticPurposeSummary}

STATIC CODEBASE EXPLANATION:
${signals.staticCodebaseExplanation}

═══════════════════════════════════════════════════════════
SECTION 2: FILE TREE (up to 120 representative paths)
═══════════════════════════════════════════════════════════

${request.fileTree.slice(0, 120).join('\n')}

═══════════════════════════════════════════════════════════
SECTION 3: EVIDENCE PACK (actual file contents from the repository)
═══════════════════════════════════════════════════════════
${evidencePackSection}

═══════════════════════════════════════════════════════════
INSTRUCTIONS
═══════════════════════════════════════════════════════════

CRITICAL RULES:
1. You are analyzing the SCANNED repository, not the tool that scanned it. If this repository is a fixture, example, or test target for another tool, say that clearly.
2. Do NOT confuse the scanned repository with the analyzer or scanner tool.
3. Ground ALL claims in specific evidence pack files. Cite file paths when making architectural or behavioral claims (e.g., "Based on src/index.ts, the entrypoint exports...").
4. Do NOT produce marketing language. Write like a thoughtful engineer performing a code review.
5. Distinguish between what is directly observed in file contents vs. what is your interpretation.
6. If the repository appears to be a fixture/demo/example/test-target, classify it appropriately.

EVIDENCE-GROUNDING REQUIREMENTS:
- When describing purpose, cite the specific files (README, package.json, main entrypoints) that support your claim.
- When describing architecture, reference actual imports, exports, and control flow visible in the evidence pack.
- When identifying risk areas, point to the specific code patterns or files that create the risk.
- If the evidence pack is missing key files needed for a confident claim, say so explicitly in synthesisNotes.

CONTRADICTION DETECTION:
- Compare your reading of the evidence pack against the static analysis signals in Section 1.
- If you find contradictions (e.g., static says "library" but evidence shows a CLI entrypoint, or static says "no tests" but you see test files), report them explicitly in synthesisNotes.
- If the static repositoryKind appears wrong based on evidence, provide the correct kind with high-confidence scoring in candidateKinds and explain the contradiction.

Respond with a JSON object matching this exact schema:
{
  "enhancedPurpose": "Multi-sentence, evidence-grounded explanation of what this repository does and why it exists. Cite specific evidence pack files that support each claim. Be concrete about inputs, outputs, and intended users.",

  "enhancedCodebaseExplanation": "Compact architecture briefing for a coding agent: entrypoints and their roles, control flow between modules, what is central vs. supporting, data flow patterns, and risk areas. Reference specific files and directories from the evidence pack. Include which files an agent should read first to understand the system.",

  "enhancedRepositoryKind": "One of: product, service, library, cli, fixture, example, test-harness, tooling, monorepo, framework, plugin, unknown. Or null to keep the static classification. Must match the highest-scored candidate in candidateKinds.",

  "enhancedRepositoryRole": "A one-sentence description of the repository's role grounded in evidence, or null to keep the static version.",

  "keyInsights": [
    "Each insight must cite at least one evidence pack file that supports it. Format: 'Insight text (evidence: path/to/file)'"
  ],

  "architecturalObservations": [
    "Observations about code structure, patterns, conventions, or design decisions visible in the evidence pack. Each must reference specific files."
  ],

  "riskAreas": [
    "Areas where edits carry higher risk, with the specific files involved and why they are risky."
  ],

  "changeImpactMap": [
    {
      "area": "Name of the functional area or module",
      "riskLevel": "low | medium | high",
      "affectedComponents": ["List of files/modules affected by changes in this area"],
      "mitigation": "Specific validation steps: which tests to run, which commands to execute, which files to review. Reference actual test files and validation commands from the evidence pack."
    }
  ],

  "agentEditStrategies": [
    {
      "taskType": "Type of edit task (e.g., 'add-new-analyzer', 'modify-output-format', 'update-dependency', 'fix-bug-in-core')",
      "guidance": [
        "Step-by-step guidance. First entry should be 'readFirst: [list of files to read before editing]'",
        "Include 'validationCommands: [commands to run after the edit]' based on evidence pack (package.json scripts, CI config, etc.)",
        "Include 'escalationTriggers: [conditions that should cause the agent to stop and ask the maintainer]'"
      ]
    }
  ],

  "candidateKinds": [
    {
      "kind": "The candidate repository kind",
      "score": 0.0,
      "reasoning": [
        "Evidence FOR this classification (cite files)",
        "Evidence AGAINST this classification (cite files) — if none, say 'No contradicting evidence found'",
        "If rejected, explain why another kind scored higher"
      ]
    }
  ],

  "maintainerReviewQuestions": [
    "Questions for the maintainer about ambiguities the evidence pack could not resolve. Be specific about what file or signal created the ambiguity."
  ],

  "confidenceAssessment": "high | medium | low — your confidence in this synthesis, based on evidence pack coverage",

  "synthesisNotes": [
    "Notes about: (1) contradictions found vs. static analysis, (2) evidence gaps where key files were missing from the pack, (3) areas where confidence is low and why, (4) any assumptions made due to incomplete evidence"
  ]
}

Respond ONLY with the JSON object, no other text.`;
}

/**
 * Categorize evidence pack entries by their directory prefix for structured referencing.
 */
function categorizeEvidence(pack: Array<{ path: string; content: string }>): Map<string, string[]> {
  const categories = new Map<string, string[]>();
  for (const entry of pack) {
    const topDir = entry.path.includes('/') ? entry.path.split('/')[0] : '(root)';
    const existing = categories.get(topDir) ?? [];
    existing.push(entry.path);
    categories.set(topDir, existing);
  }
  return categories;
}

/**
 * Build a structured evidence pack section that groups files by category
 * and includes their contents with clear delimiters.
 */
function buildEvidencePackSection(
  pack: Array<{ path: string; content: string }>,
  categories: Map<string, string[]>,
): string {
  const categoryIndex = Array.from(categories.entries())
    .map(([dir, paths]) => `  ${dir}/: ${paths.join(', ')}`)
    .join('\n');

  const fileContents = pack
    .map(e => `──── ${e.path} ────\n${e.content}`)
    .join('\n\n');

  return `
Evidence pack contains ${pack.length} file(s) grouped by directory:
${categoryIndex}

Use these file contents to ground your analysis. Cite paths when making claims.

${fileContents}`;
}

async function callProvider(
  provider: AIProviderName,
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
): Promise<string> {
  switch (provider) {
    case 'openai':
    case 'openrouter':
      return callOpenAICompatible(baseUrl, apiKey, model, prompt, provider);
    case 'anthropic':
      return callAnthropic(baseUrl, apiKey, model, prompt);
    case 'google':
      return callGoogle(baseUrl, apiKey, model, prompt);
  }
}

async function callOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
  provider: AIProviderName,
): Promise<string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };

  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/repopilot/repopilot-oss';
    headers['X-Title'] = 'RepoPilot OSS';
  }

  const body = JSON.stringify({
    model,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.3,
    max_tokens: 8192,
  });

  const response = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => 'No error body');
    throw new Error(`${provider} API error (${response.status}): ${sanitizeError(errorText)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  return data.choices?.[0]?.message?.content ?? '';
}

async function callAnthropic(
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
): Promise<string> {
  const body = JSON.stringify({
    model,
    max_tokens: 8192,
    messages: [{ role: 'user', content: prompt }],
  });

  const response = await fetchWithTimeout(`${baseUrl}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => 'No error body');
    throw new Error(`Anthropic API error (${response.status}): ${sanitizeError(errorText)}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };

  return data.content?.[0]?.text ?? '';
}

async function callGoogle(
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
): Promise<string> {
  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.3, maxOutputTokens: 8192 },
  });

  const url = `${baseUrl}/models/${model}:generateContent`;

  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => 'No error body');
    throw new Error(`Google API error (${response.status}): ${sanitizeError(errorText)}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
}

async function fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('AI provider request timed out after 90 seconds');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

function parseSynthesisResponse(raw: string): AISynthesisResult {
  // Try to extract JSON from the response (provider might wrap it in markdown code blocks)
  const jsonMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/) ?? [null, raw];
  const jsonStr = jsonMatch[1]?.trim() ?? raw.trim();

  try {
    const parsed = JSON.parse(jsonStr) as Record<string, unknown>;

    return {
      enhancedPurpose: asString(parsed.enhancedPurpose, ''),
      enhancedCodebaseExplanation: asString(parsed.enhancedCodebaseExplanation, ''),
      enhancedRepositoryKind: asStringOrNull(parsed.enhancedRepositoryKind),
      enhancedRepositoryRole: asStringOrNull(parsed.enhancedRepositoryRole),
      keyInsights: asStringArray(parsed.keyInsights),
      architecturalObservations: asStringArray(parsed.architecturalObservations),
      riskAreas: asStringArray(parsed.riskAreas),
      changeImpactMap: asChangeImpactArray(parsed.changeImpactMap),
      agentEditStrategies: asAgentEditStrategyArray(parsed.agentEditStrategies),
      candidateKinds: asCandidateKindArray(parsed.candidateKinds),
      maintainerReviewQuestions: asStringArray(parsed.maintainerReviewQuestions),
      confidenceAssessment: asConfidence(parsed.confidenceAssessment),
      synthesisNotes: asStringArray(parsed.synthesisNotes),
      rawResponse: raw,
    };
  } catch {
    // Graceful degradation: return the raw text as an enhanced purpose
    return {
      enhancedPurpose: raw.slice(0, 600),
      enhancedCodebaseExplanation: '',
      enhancedRepositoryKind: null,
      enhancedRepositoryRole: null,
      keyInsights: [],
      architecturalObservations: [],
      riskAreas: [],
      changeImpactMap: [],
      agentEditStrategies: [],
      candidateKinds: [],
      maintainerReviewQuestions: [],
      confidenceAssessment: 'low',
      synthesisNotes: ['AI response could not be parsed as structured JSON. Falling back to raw text extraction.'],
      rawResponse: raw,
    };
  }
}

function asChangeImpactArray(value: unknown): AISynthesisResult['changeImpactMap'] {
  if (!Array.isArray(value)) return [];
  return value.map(item => ({
    area: asString(item?.area, ''),
    riskLevel: asRiskLevel(item?.riskLevel),
    affectedComponents: asStringArray(item?.affectedComponents),
    mitigation: asString(item?.mitigation, '')
  }));
}

function asDetailedChangeImpactArray(value: unknown): AIFinalStructuredAnalysis['changeImpactMap'] {
  if (!Array.isArray(value)) return [];
  return value.map(item => ({
    area: asString(item?.area, ''),
    riskLevel: asRiskLevel(item?.riskLevel),
    affectedComponents: asStringArray(item?.affectedComponents),
    relevantTests: asStringArray(item?.relevantTests),
    validationCommands: asStringArray(item?.validationCommands),
    mitigation: asString(item?.mitigation, ''),
    maintainerReviewAdvised: typeof item?.maintainerReviewAdvised === 'boolean'
      ? item.maintainerReviewAdvised
      : asRiskLevel(item?.riskLevel) === 'high',
  }));
}

function asRiskLevel(value: unknown): 'low' | 'medium' | 'high' {
  if (value === 'high' || value === 'medium' || value === 'low') return value;
  return 'medium';
}

function asAgentEditStrategyArray(value: unknown): AISynthesisResult['agentEditStrategies'] {
  if (!Array.isArray(value)) return [];
  return value.map(item => ({
    taskType: asString(item?.taskType, ''),
    guidance: asStringArray(item?.guidance)
  }));
}

function asDetailedAgentStrategyArray(value: unknown): AIFinalStructuredAnalysis['agentEditStrategies'] {
  if (!Array.isArray(value)) return [];
  return value.map(item => ({
    taskType: asString(item?.taskType, ''),
    guidance: asStringArray(item?.guidance),
    readFirst: asStringArray(item?.readFirst),
    validationCommands: asStringArray(item?.validationCommands),
    escalationTriggers: asStringArray(item?.escalationTriggers),
  }));
}

function asCandidateKindArray(value: unknown): AISynthesisResult['candidateKinds'] {
  if (!Array.isArray(value)) return [];
  return value.map(item => ({
    kind: asString(item?.kind, 'unknown'),
    score: typeof item?.score === 'number' ? item.score : 0,
    reasoning: asStringArray(item?.reasoning)
  }));
}

function asRepositoryKindCandidateArray(value: unknown): AIIdentityPassResult['repositoryKindCandidates'] {
  return asCandidateKindArray(value).map(item => ({
    kind: asRepositoryKindOrNull(item.kind) ?? 'unknown',
    score: item.score,
    reasoning: item.reasoning,
  }));
}

function asRepositoryKindOrNull(value: unknown): AIIdentityPassResult['repositoryKind'] {
  const kind = asStringOrNull(value);
  if (!kind) return null;
  if (['product', 'service', 'library', 'cli', 'fixture', 'example', 'test-harness', 'tooling', 'starter-template', 'docs-reference', 'demo-app', 'internal-tool', 'unknown'].includes(kind)) {
    return kind as AIIdentityPassResult['repositoryKind'];
  }
  return null;
}

function asRiskAreaArray(value: unknown): AIFinalStructuredAnalysis['riskAreas'] {
  if (!Array.isArray(value)) return [];
  return value.map(item => ({
    area: asString(item?.area, ''),
    whyRisky: asString(item?.whyRisky, ''),
    evidencePaths: asStringArray(item?.evidencePaths),
    confidence: asConfidence(item?.confidence),
  }));
}

function asConclusionEvidenceArray(value: unknown): AIFinalStructuredAnalysis['evidenceByConclusion'] {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => ({
      conclusionId: asString(item?.conclusionId, ''),
      summary: asString(item?.summary, ''),
      confidence: asConfidence(item?.confidence),
      evidencePaths: asStringArray(item?.evidencePaths),
      uncertainty: asStringArray(item?.uncertainty),
    }))
    .filter(item => item.conclusionId.length > 0 || item.summary.length > 0);
}

function asSectionConfidence(value: unknown): AIFinalStructuredAnalysis['sectionConfidence'] {
  const objectValue = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    repositoryIdentity: asConfidence(objectValue.repositoryIdentity),
    codebaseStructure: asConfidence(objectValue.codebaseStructure),
    editRiskWorkflow: asConfidence(objectValue.editRiskWorkflow),
    review: asConfidence(objectValue.review),
    finalSynthesis: asConfidence(objectValue.finalSynthesis),
  };
}

function uniqueMergedStrings(...collections: string[][]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const collection of collections) {
    for (const item of collection) {
      const normalized = item.trim();
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      output.push(normalized);
    }
  }
  return output;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function asConfidence(value: unknown): 'high' | 'medium' | 'low' {
  if (value === 'high' || value === 'medium' || value === 'low') return value;
  return 'medium';
}

/**
 * Ensure error messages don't contain API keys or sensitive data.
 */
function sanitizeError(error: string): string {
  return error
    .replace(/sk-[a-zA-Z0-9_-]{20,}/g, 'sk-***')
    .replace(/key[=:]\s*[a-zA-Z0-9_-]{20,}/gi, 'key=***')
    .replace(/Bearer\s+[a-zA-Z0-9_-]{20,}/gi, 'Bearer ***')
    .replace(/x-api-key[=:]\s*[a-zA-Z0-9_-]{20,}/gi, 'x-api-key=***')
    .replace(/AIza[a-zA-Z0-9_-]{30,}/g, 'AIza***')
    .slice(0, 500);
}

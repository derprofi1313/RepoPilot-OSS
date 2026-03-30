import type {
  AnalysisResult,
  ContradictionType,
  EvidencePack,
  EvidenceReference,
  EvidenceReferenceSource,
  RepositoryFileChunk,
  RepositoryInventory,
  RepositoryKindCandidate,
  StructuredContradiction,
  ContradictionSeverity,
} from './types.js';

export function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];

  for (const value of values) {
    const normalized = value.replace(/\s+/g, ' ').trim();
    if (!normalized) continue;

    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(normalized);
  }

  return output;
}

export function createKindClassificationContradiction(staticKind: string, aiKind: string): string {
  return `Kind classification conflict: static analysis says "${staticKind}", AI synthesis says "${aiKind}".`;
}

export function createConfidenceContradiction(): string {
  return 'Confidence conflict: AI reported high confidence while static analysis was low confidence.';
}

export function normalizeContradiction(text: string): string {
  const trimmed = text.replace(/\s+/g, ' ').trim();

  const kindConflict = trimmed.match(
    /static analysis (?:detected kind ['"]?([^'".,]+)['"]?, but ai synthesis suggested ['"]?([^'".,]+)['"]?|classified repository as ['"]([^'".,]+)['"] but ai synthesis suggested ['"]([^'".,]+)['"])/i,
  );
  if (kindConflict) {
    const staticKind = kindConflict[1] ?? kindConflict[3];
    const aiKind = kindConflict[2] ?? kindConflict[4];
    if (staticKind && aiKind) {
      return createKindClassificationContradiction(staticKind, aiKind);
    }
  }

  if (/ai reports high confidence but static analysis had low confidence/i.test(trimmed)) {
    return createConfidenceContradiction();
  }

  if (/[.!?]$/.test(trimmed)) return trimmed;
  return `${trimmed}.`;
}

export function collectNormalizedContradictions(
  result: Pick<AnalysisResult, 'hybridVerdict' | 'repositoryUnderstanding' | 'trust'>,
): string[] {
  const seen = new Set<string>();
  const contradictions: string[] = [];

  function add(text: string): void {
    const normalized = normalizeContradiction(text);
    const key = normalized.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    contradictions.push(normalized);
  }

  for (const contradiction of result.hybridVerdict?.contradictions ?? []) {
    add(contradiction);
  }

  for (const contradiction of result.repositoryUnderstanding?.contradictions ?? []) {
    add(contradiction);
  }

  for (const entry of result.trust.contradictions ?? []) {
    add(entry.statement);
  }

  return contradictions;
}

/**
 * Collect all structured contradictions from the analysis result.
 * Returns typed contradiction objects with normalized type, severity, and resolution metadata.
 */
export function collectStructuredContradictions(
  result: Pick<AnalysisResult, 'hybridVerdict' | 'repositoryUnderstanding'>,
): StructuredContradiction[] {
  const seen = new Set<string>();
  const contradictions: StructuredContradiction[] = [];

  function add(c: StructuredContradiction): void {
    const key = `${c.type}::${c.dimension}::${c.staticClaim}::${c.aiClaim}`.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    contradictions.push(c);
  }

  for (const c of result.hybridVerdict?.structuredContradictions ?? []) {
    add(c);
  }

  for (const c of result.repositoryUnderstanding?.structuredContradictions ?? []) {
    add(c);
  }

  return contradictions;
}

/**
 * Filter structured contradictions to only those that represent genuine disagreements.
 * Near-ties, trust adjustments, and internal issues are excluded.
 */
export function collectGenuineContradictions(
  result: Pick<AnalysisResult, 'hybridVerdict' | 'repositoryUnderstanding'>,
): StructuredContradiction[] {
  return collectStructuredContradictions(result).filter(
    c => c.type === 'static-vs-ai-contradiction',
  );
}

/**
 * Filter structured contradictions to ambiguity-class issues (near-ties, evidence insufficiency).
 */
export function collectAmbiguityIssues(
  result: Pick<AnalysisResult, 'hybridVerdict' | 'repositoryUnderstanding'>,
): StructuredContradiction[] {
  return collectStructuredContradictions(result).filter(
    c => c.type === 'near-tie' || c.type === 'evidence-insufficiency',
  );
}

/**
 * Filter structured contradictions to internal quality issues.
 */
export function collectInternalIssues(
  result: Pick<AnalysisResult, 'hybridVerdict' | 'repositoryUnderstanding'>,
): StructuredContradiction[] {
  return collectStructuredContradictions(result).filter(
    c => c.type === 'classification-quality-issue' ||
         c.type === 'renderer-data-inconsistency' ||
         c.type === 'internal-analysis-inconsistency',
  );
}

/**
 * Create a properly typed structured contradiction.
 */
export function createTypedContradiction(params: {
  type: ContradictionType;
  dimension: string;
  staticClaim: string | null;
  aiClaim: string | null;
  finalClaim: string;
  evidence: string[];
  severity: ContradictionSeverity;
  maintainerReviewRequired: boolean;
  confidenceMustBeReduced: boolean;
  resolutionNote: string | null;
  blocksTrust?: boolean;
  humanSummary?: string;
}): StructuredContradiction {
  return {
    type: params.type,
    dimension: params.dimension,
    staticClaim: params.staticClaim,
    aiClaim: params.aiClaim,
    finalClaim: params.finalClaim,
    evidence: params.evidence,
    severity: params.severity,
    maintainerReviewRequired: params.maintainerReviewRequired,
    confidenceMustBeReduced: params.confidenceMustBeReduced,
    resolutionNote: params.resolutionNote,
    blocksTrust: params.blocksTrust ?? (params.severity === 'critical' || params.severity === 'high'),
    humanSummary: params.humanSummary ?? buildDefaultHumanSummary(params.type, params.dimension, params.staticClaim, params.aiClaim),
  };
}

function buildDefaultHumanSummary(
  type: ContradictionType,
  dimension: string,
  staticClaim: string | null,
  aiClaim: string | null,
): string {
  switch (type) {
    case 'static-vs-ai-contradiction':
      return `Static analysis says "${staticClaim ?? 'unknown'}" but AI says "${aiClaim ?? 'unknown'}" for ${dimension}.`;
    case 'near-tie':
      return `Near-tie detected for ${dimension}: top candidates are too close to distinguish confidently.`;
    case 'classification-quality-issue':
      return `Internal classification issue in ${dimension}: the assigned classification may not be accurate.`;
    case 'evidence-insufficiency':
      return `Insufficient evidence to strongly support the conclusion for ${dimension}.`;
    case 'trust-adjustment':
      return `Trust level was adjusted for ${dimension} due to reconciliation rules.`;
    case 'renderer-data-inconsistency':
      return `Rendered output may not match structured analysis for ${dimension}.`;
    case 'model-overreach':
      return `AI claimed higher confidence than evidence supports for ${dimension}.`;
    case 'internal-analysis-inconsistency':
      return `Internal metrics or counts are inconsistent for ${dimension}.`;
  }
}

/**
 * Determine the highest severity among structured contradictions.
 */
export function highestContradictionSeverity(
  contradictions: StructuredContradiction[],
): ContradictionSeverity | null {
  if (contradictions.length === 0) return null;
  const order: ContradictionSeverity[] = ['critical', 'high', 'medium', 'low'];
  for (const level of order) {
    if (contradictions.some(c => c.severity === level)) return level;
  }
  return 'low';
}

export function dedupeRepositoryKindCandidates(candidates: RepositoryKindCandidate[]): RepositoryKindCandidate[] {
  const byKind = new Map<string, RepositoryKindCandidate>();

  for (const candidate of candidates) {
    const existing = byKind.get(candidate.kind);
    const reasoning = uniqueStrings(candidate.reasoning);

    if (!existing) {
      byKind.set(candidate.kind, {
        ...candidate,
        reasoning,
      });
      continue;
    }

    const mergedReasoning = uniqueStrings([...existing.reasoning, ...reasoning]);
    const next = {
      ...existing,
      reasoning: mergedReasoning,
      rejectionNote: existing.rejectionNote ?? candidate.rejectionNote,
    };

    if (candidate.score > existing.score) {
      byKind.set(candidate.kind, {
        ...candidate,
        reasoning: mergedReasoning,
        rejectionNote: candidate.rejectionNote ?? existing.rejectionNote,
      });
      continue;
    }

    byKind.set(candidate.kind, next);
  }

  return [...byKind.values()].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return left.kind.localeCompare(right.kind);
  });
}

export function createEvidenceReferences(
  paths: string[],
  repositoryInventory: RepositoryInventory | null,
  evidencePack?: EvidencePack | null,
): EvidenceReference[] {
  const packPaths = new Set((evidencePack?.entries ?? []).map(entry => normalizePath(entry.path)));
  const readTraceByPath = new Map((repositoryInventory?.readTrace ?? []).map(trace => [normalizePath(trace.path), trace]));
  const classifiedByPath = new Map((repositoryInventory?.classifiedFiles ?? []).map(file => [normalizePath(file.path), file]));
  const chunkById = new Map((repositoryInventory?.preparedChunks ?? []).map(chunk => [chunk.id, chunk]));
  const chunkByNormalizedId = new Map((repositoryInventory?.preparedChunks ?? []).map(chunk => [normalizePath(chunk.id), chunk]));
  const chunksByPath = new Map<string, RepositoryFileChunk[]>();
  for (const chunk of repositoryInventory?.preparedChunks ?? []) {
    const key = normalizePath(chunk.filePath);
    const existing = chunksByPath.get(key);
    if (existing) {
      existing.push(chunk);
    } else {
      chunksByPath.set(key, [chunk]);
    }
  }
  const seen = new Set<string>();
  const references: EvidenceReference[] = [];

  for (const rawPath of paths) {
    const path = rawPath.trim();
    if (!path) continue;

    const key = path.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const normalizedPath = normalizePath(path);
    const chunk = chunkById.get(path) ?? chunkByNormalizedId.get(normalizedPath);
    if (chunk) {
      references.push({
        path: chunk.filePath,
        source: 'chunk-read',
        chunkId: chunk.id,
        note: `lines ${chunk.startLine}-${chunk.endLine}`,
      });
      continue;
    }

    const source = determineEvidenceSource(path, normalizedPath, readTraceByPath, classifiedByPath, packPaths);
    if (source === 'chunk-read') {
      const fileChunks = chunksByPath.get(normalizedPath) ?? [];
      if (fileChunks.length === 1) {
        const onlyChunk = fileChunks[0];
        references.push({
          path: onlyChunk.filePath,
          source,
          chunkId: onlyChunk.id,
          note: `lines ${onlyChunk.startLine}-${onlyChunk.endLine}`,
        });
        continue;
      }
    }

    references.push({ path, source });
  }

  return references;
}

export function formatEvidenceReference(
  path: string,
  repositoryInventory: RepositoryInventory | null,
  evidencePack?: EvidencePack | null,
): string {
  const [reference] = createEvidenceReferences([path], repositoryInventory, evidencePack);
  if (!reference) return `\`${path}\``;

  switch (reference.source) {
    case 'direct-file-read':
      return `\`${reference.path}\` (direct file read)`;
    case 'chunk-read':
      return `\`${reference.path}\` (${reference.note ?? 'chunk read'})`;
    case 'static-signal':
      return `\`${reference.path}\` (static signal)`;
    case 'inventory-metadata':
      return `\`${reference.path}\` (inventory metadata)`;
    case 'derived-signal':
      return `\`${reference.path}\` (derived signal)`;
  }
}

export function formatEvidenceReferences(
  paths: string[],
  repositoryInventory: RepositoryInventory | null,
  evidencePack: EvidencePack | null,
  separator: string,
): string {
  return createEvidenceReferences(paths, repositoryInventory, evidencePack)
    .map(reference => formatEvidenceReference(reference.chunkId ?? reference.path, repositoryInventory, evidencePack))
    .join(separator);
}

function determineEvidenceSource(
  path: string,
  normalizedPath: string,
  readTraceByPath: Map<string, { readMode: string }>,
  classifiedByPath: Map<string, unknown>,
  packPaths: Set<string>,
): EvidenceReferenceSource {
  const readTrace = readTraceByPath.get(normalizedPath);
  if (readTrace) {
    if (readTrace.readMode === 'full') return 'direct-file-read';
    if (readTrace.readMode === 'partial' || readTrace.readMode === 'summary') return 'chunk-read';
  }

  if (packPaths.has(normalizedPath)) {
    return 'direct-file-read';
  }

  if (classifiedByPath.has(normalizedPath) || looksLikeFilePath(path)) {
    return 'inventory-metadata';
  }

  if (/signal|detected|summary|classification|workflow/i.test(path)) {
    return 'static-signal';
  }

  return 'derived-signal';
}

function looksLikeFilePath(value: string): boolean {
  return /[\\/]/.test(value) || /\.[a-z0-9]+$/i.test(value);
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase();
}
/**
 * Core types for the RepoPilot analysis pipeline.
 *
 * The confidence system is central to RepoPilot's design: every finding
 * carries a confidence level so that generators can distinguish between
 * facts and educated guesses, and surface uncertainty to maintainers.
 *
 * Includes: hybrid verdicts, contradiction detection, evidence-pack-aware
 * synthesis, change impact maps, agent edit strategies, and maintainer
 * review workflows as first-class types.
 */

export type Confidence = 'high' | 'medium' | 'low';

/**
 * How a finding was derived. Used by generators to communicate provenance.
 * - observed: directly detected from a config file or explicit signal
 * - inferred: synthesized from multiple signals or heuristics
 * - recommended: best-practice suggestion not tied to a specific signal
 */
export type EvidenceBasis = 'observed' | 'inferred' | 'recommended';

export interface Finding<T = string> {
  value: T;
  confidence: Confidence;
  source: string; // what file or signal led to this finding
  note?: string;  // optional explanation or caveat
  basis?: EvidenceBasis; // how this finding was derived
}

export interface LanguageInfo {
  name: string;
  percentage: number; // rough share of codebase
  extensions: string[];
  fileCount: number;
}

export interface PackageManagerInfo {
  name: string;
  lockFile?: string;
  configFile: string;
}

export interface BuildSystemInfo {
  name: string;
  configFile: string;
  buildCommands: Finding<string>[];
}

export interface TestSystemInfo {
  framework: string;
  configFile?: string;
  testCommands: Finding<string>[];
  testDirectories: string[];
}

export interface LintingInfo {
  tool: string;
  configFile: string;
  command?: Finding<string>;
}

export interface CIInfo {
  platform: string;
  configFile: string;
  triggerKeys?: string[];
  triggerSummary?: string;
}

export interface DocInfo {
  file: string;
  type: 'readme' | 'contributing' | 'changelog' | 'license' | 'code-of-conduct' | 'security' | 'architecture' | 'api' | 'other';
}

export interface ReleaseInfo {
  strategy: Finding<string>;
  versionFile?: string;
  changelogFile?: string;
}

export interface ContributingInfo {
  hasContributingGuide: boolean;
  hasPrTemplate: boolean;
  hasIssueTemplates: boolean;
  hasCodeOwners: boolean;
  branchStrategy?: Finding<string>;
}

export interface DirectoryRole {
  path: string;
  role: string;
  confidence: Confidence;
  important: boolean; // whether agents should pay special attention
}

export interface SafeCommand {
  command: string;
  purpose: string;
  confidence: Confidence;
  risk: CommandRisk;
  safe: boolean; // true only for read-only validation commands
  writesToWorkspace: boolean;
  changesExternalState: boolean;
  requiresConfirmation: boolean;
  source?: string;
  rationale?: string;
}

export interface CautionArea {
  path: string;
  reason: string;
  confidence: Confidence;
}

export interface UnknownItem {
  area: string;
  question: string;
  suggestion?: string; // what a maintainer might want to clarify
}

/**
 * A step in the recommended validation workflow.
 * Ordered: agents should run these in sequence before submitting changes.
 */
export interface ValidationStep {
  command: string;
  purpose: string;
  required: boolean; // must pass before submitting
  confidence: Confidence;
}

/**
 * Synthesized guidance about how agents and contributors should
 * approach working in this repository.
 */
export interface WorkflowGuidance {
  validationSteps: ValidationStep[];
  readFirst: string[];          // files/paths to read before making changes
  prExpectations: string[];     // inferred expectations for pull requests
  changeApproach: string[];     // guidance on how to approach changes
}

export type CommandRisk = 'read-only' | 'workspace-write' | 'stateful' | 'destructive';

export interface TrustEntry {
  statement: string;
  confidence: Confidence;
  evidence: string[];
}

export interface TrustLedger {
  observedFacts: TrustEntry[];
  inferredConclusions: TrustEntry[];
  behaviorRecommendations: TrustEntry[];
  maintainerConfirmations: TrustEntry[];
  aiUncertaintyNotes: TrustEntry[];
  reviewNotes: TrustEntry[];
  contradictions: TrustEntry[];
}

export interface ProjectPurposeSynthesis {
  summary: string;
  confidence: Confidence;
  observedSignals: string[];
  inferredSignals: string[];
  evidence: string[];
  uncertaintyNote?: string;
}

export type RepositoryKind =
  | 'product'
  | 'service'
  | 'library'
  | 'cli'
  | 'fixture'
  | 'example'
  | 'test-harness'
  | 'tooling'
  | 'starter-template'
  | 'docs-reference'
  | 'demo-app'
  | 'internal-tool'
  | 'unknown';

export interface RepositoryKindCandidate {
  kind: RepositoryKind;
  score: number;
  reasoning: string[];
  rejectionNote?: string; // why this candidate was not selected (for non-winners)
  nearTie?: boolean; // whether this candidate is within near-tie threshold of the winner
}

export interface ChangeImpact {
  area: string;
  riskLevel: 'low' | 'medium' | 'high';
  affectedComponents: string[];
  relevantTests: string[];
  validationCommands: string[];
  mitigation: string;
  maintainerReviewAdvised: boolean;
}

export interface AgentEditStrategy {
  taskType: string;
  guidance: string[];
  readFirst: string[];
  validationCommands: string[];
  escalationTriggers: string[];
}

export type AnalysisPassName =
  | 'repository-identity'
  | 'codebase-structure'
  | 'edit-risk-workflow'
  | 'review-contradiction'
  | 'final-synthesis';

export type RepositoryScale = 'small' | 'medium' | 'large';

export type RepositoryFileKind =
  | 'manifest'
  | 'source-code'
  | 'test'
  | 'documentation'
  | 'configuration'
  | 'ci-workflow'
  | 'migration'
  | 'release-distribution'
  | 'asset'
  | 'generated'
  | 'lockfile'
  | 'script'
  | 'unknown';

export type RepositoryFileRole =
  | 'manifest'
  | 'entrypoint'
  | 'route-server'
  | 'domain-logic'
  | 'service-layer'
  | 'ui-component'
  | 'shared-utility'
  | 'tests'
  | 'migrations'
  | 'configuration'
  | 'ci-workflow'
  | 'release-distribution'
  | 'docs'
  | 'contributor-workflow'
  | 'generated-low-signal'
  | 'likely-irrelevant'
  | 'runtime-support'
  | 'unknown';

export type FileReadMode = 'full' | 'partial' | 'summary' | 'skip';

export type EvidenceReferenceSource =
  | 'direct-file-read'
  | 'chunk-read'
  | 'static-signal'
  | 'inventory-metadata'
  | 'derived-signal';

export interface EvidenceReference {
  path: string;
  source: EvidenceReferenceSource;
  chunkId?: string;
  note?: string;
}

export interface RepositoryFileChunk {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  signalScore: number;
  reason: string;
  includedInPasses: AnalysisPassName[];
  content?: string;
}

export interface RepositoryReadPlanItem {
  path: string;
  readMode: FileReadMode;
  includeInEvidence: boolean;
  passes: AnalysisPassName[];
  reason: string;
  importanceScore: number;
  chunkIds: string[];
}

export interface RepositoryReadPlanStage {
  pass: AnalysisPassName;
  fileCount: number;
  chunkCount: number;
  rationale: string;
}

export interface RepositoryReadPlan {
  repositoryScale: RepositoryScale;
  fullReadFeasible: boolean;
  strategySummary: string;
  stageOrder: AnalysisPassName[];
  stageSummaries: RepositoryReadPlanStage[];
  items: RepositoryReadPlanItem[];
}

export interface RepositoryReadTraceFile {
  path: string;
  readMode: FileReadMode;
  deliveredToAI: boolean;
  deliveredAs: 'full-file' | 'chunk-set' | 'summary' | 'not-delivered';
  passes: AnalysisPassName[];
  chunkIds: string[];
  reason: string;
}

export interface FileCoverageSummary {
  repositoryScale: RepositoryScale;
  filesInventoried: number;
  meaningfulFiles: number;
  totalMeaningfulLines: number;
  filesSelectedForDeepReading: number;
  filesFullyRead: number;
  filesPartiallyRead: number;
  filesSummarized: number;
  filesExcluded: number;
  filesDeliveredToAI: number;
  chunksPrepared: number;
  chunksDeliveredToAI: number;
  fullReadFeasible: boolean;
  strategySummary: string;
  excluded: Array<{ path: string; reason: string }>;
  uncoveredHighImportanceFiles: string[];
}

export interface RepositoryFileInventoryEntry {
  path: string;
  kind: RepositoryFileKind;
  role: RepositoryFileRole;
  importanceScore: number;
  confidence: Confidence;
  inclusionReason: string;
  /** Why the file was classified with this kind/role — for explainability */
  classificationReason: string;
  readMode: FileReadMode;
  includeInEvidence: boolean;
  passes: AnalysisPassName[];
  text: boolean;
  generated: boolean;
  relevant: boolean;
  lineCount: number;
  byteCount: number;
  chunkCount: number;
  excludedReason?: string;
}

export interface RepositoryInventory {
  repositoryScale: RepositoryScale;
  filesInventoried: number;
  meaningfulFiles: number;
  totalMeaningfulLines: number;
  fullReadFeasible: boolean;
  classifiedFiles: RepositoryFileInventoryEntry[];
  classificationSummary: Array<{ role: RepositoryFileRole; count: number }>;
  readPlan: RepositoryReadPlan;
  readTrace: RepositoryReadTraceFile[];
  preparedChunks: RepositoryFileChunk[];
  coverageSummary: FileCoverageSummary;
}

export interface StructuredConclusionEvidence {
  conclusionId: string;
  summary: string;
  confidence: Confidence;
  sourceMode: SynthesisSource | 'hybrid-reconciled';
  evidence: EvidenceReference[];
  uncertainty: string[];
}

export interface RiskAreaSummary {
  area: string;
  whyRisky: string;
  confidence: Confidence;
  sourceMode: SynthesisSource | 'hybrid-reconciled';
  evidence: EvidenceReference[];
}

export interface SectionConfidenceMap {
  repositoryIdentity: Confidence;
  codebaseStructure: Confidence;
  editRiskWorkflow: Confidence;
  review: Confidence;
  finalSynthesis: Confidence;
}

export interface SectionSourceModeMap {
  repositoryIdentity: SynthesisSource | 'hybrid-reconciled';
  codebaseStructure: SynthesisSource | 'hybrid-reconciled';
  editRiskWorkflow: SynthesisSource | 'hybrid-reconciled';
  review: SynthesisSource | 'hybrid-reconciled';
  finalSynthesis: SynthesisSource | 'hybrid-reconciled';
}

export interface FunctionalAreaSummary {
  name: string;
  role: string;
  evidence: string[];
  centrality: 'central' | 'supporting' | 'peripheral';
  confidence: Confidence;
}

export type SynthesisSource = 'static' | 'ai-assisted' | 'hybrid';

// ============================================================
// Evidence Pack
// ============================================================

export interface EvidencePackEntry {
  path: string;
  content: string;
  reason: string;       // why this file was selected
  category: EvidenceCategory;
  truncated: boolean;   // whether content was truncated
  lineCount: number;    // original line count
  role?: RepositoryFileRole;
  importanceScore?: number;
  readMode?: FileReadMode;
  includedInPasses?: AnalysisPassName[];
  chunkRefs?: Array<{ id: string; startLine: number; endLine: number }>;
}

export type EvidenceCategory =
  | 'readme'
  | 'manifest'
  | 'entrypoint'
  | 'config'
  | 'route-server'
  | 'ui-component'
  | 'test'
  | 'migration'
  | 'ci-workflow'
  | 'deploy-script'
  | 'docs'
  | 'code-sample';

export interface EvidencePack {
  entries: EvidencePackEntry[];
  totalTokenEstimate: number;
  curatedAt: string;
  selectionStrategy: string;
  filesPrepared: number;
  chunksPrepared: number;
  repositoryScale?: RepositoryScale;
}

// ============================================================
// Structured Contradiction (normalized types)
// ============================================================

export type ContradictionSeverity = 'low' | 'medium' | 'high' | 'critical';

/**
 * Normalized contradiction/issue types.
 * Each type has distinct semantics — they must not be conflated.
 *
 * - static-vs-ai-contradiction: genuine disagreement between static analysis and AI synthesis
 * - near-tie: top candidates are within close score range; no clear winner
 * - classification-quality-issue: internal file-role or kind classification bug
 * - evidence-insufficiency: not enough evidence to support a conclusion
 * - trust-adjustment: confidence was reduced due to reconciliation rules
 * - renderer-data-inconsistency: rendered output drifted from structured analysis
 * - model-overreach: AI claimed high confidence without adequate evidence basis
 * - internal-analysis-inconsistency: metrics, counts, or coverage claims don't reconcile
 */
export type ContradictionType =
  | 'static-vs-ai-contradiction'
  | 'near-tie'
  | 'classification-quality-issue'
  | 'evidence-insufficiency'
  | 'trust-adjustment'
  | 'renderer-data-inconsistency'
  | 'model-overreach'
  | 'internal-analysis-inconsistency';

export interface StructuredContradiction {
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
  /** Whether this issue blocks trust in the affected dimension */
  blocksTrust: boolean;
  /** Human-facing summary for reports */
  humanSummary: string;
}

// ============================================================
// Hybrid Verdict Dimension
// ============================================================

export type VerdictAgreement =
  | 'agreement'
  | 'partial-agreement'
  | 'ambiguous'
  | 'contradiction'
  | 'unresolved'
  | 'maintainer-review-required';

export interface HybridVerdictDimension {
  dimension: string;
  staticConclusion: string;
  aiConclusion: string | null;
  finalConclusion: string;
  staticConfidence: Confidence;
  aiConfidence: Confidence | null;
  mergedConfidence: Confidence;
  agreement: VerdictAgreement;
  escalationRequired: boolean;
  reasoning: string;
}

// ============================================================
// Hybrid Verdict
// ============================================================

export interface HybridVerdict {
  /** Final merged conclusion about repository kind */
  finalKind: RepositoryKind;
  /** Final merged conclusion about repository purpose */
  finalPurpose: string;
  /** Static-only conclusion */
  staticKind: RepositoryKind;
  staticPurpose: string;
  staticConfidence: Confidence;
  /** AI conclusion (null when static-only mode) */
  aiKind: RepositoryKind | null;
  aiPurpose: string | null;
  aiConfidence: Confidence | null;
  /** Verdict metadata */
  agreement: VerdictAgreement;
  contradictions: string[];
  structuredContradictions: StructuredContradiction[];
  trustAdjustments: string[];
  verdictReasoning: string;
  /** Overall confidence after hybrid reconciliation */
  mergedConfidence: Confidence;
  /** Per-dimension verdict tracking */
  dimensions: HybridVerdictDimension[];
  /** Near-tie detection */
  nearTieDetected: boolean;
  nearTieNote: string | null;
  /** Runtime shape vs kind distinction */
  runtimeShape: string | null;
}

// ============================================================
// Maintainer Note Categories
// ============================================================

export type MaintainerNoteCategory =
  | 'maintainer-confirmation'
  | 'review-checkpoint'
  | 'ai-uncertainty'
  | 'recommended-validation'
  | 'policy-reminder';

export interface CategorizedMaintainerNote {
  category: MaintainerNoteCategory;
  statement: string;
  confidence: Confidence;
  evidence: string[];
  blocking: boolean;
}

// ============================================================
// Repository Understanding (enhanced)
// ============================================================

export interface RepositoryUnderstanding {
  repositoryPurpose: string;
  repositoryRole: string;
  repositoryKind: RepositoryKind;
  repositoryKindCandidates: RepositoryKindCandidate[];
  runtimeShape: string;
  whyThisRepoLikelyExists: string;
  changeImpactMap: ChangeImpact[];
  agentEditStrategies: AgentEditStrategy[];
  riskAreas: RiskAreaSummary[];
  contradictions: string[];
  structuredContradictions: StructuredContradiction[];
  maintainerConfirmations: string[];
  categorizedNotes: CategorizedMaintainerNote[];
  reviewNotes: string[];
  maintainerReviewQuestions: string[];
  codebaseExplanation: string;
  majorFunctionalAreas: string[];
  likelyEntrypoints: string[];
  centralModules: string[];
  importantSupportingModules: string[];
  architecturalConfidence: Confidence;
  evidence: string[];
  evidenceReferences: EvidenceReference[];
  evidenceByConclusion: StructuredConclusionEvidence[];
  uncertaintyNotes: string[];
  observedSignals: string[];
  synthesizedSignals: string[];
  functionalAreas: FunctionalAreaSummary[];
  synthesisSource: SynthesisSource;
  sectionConfidence: SectionConfidenceMap;
  sectionSourceModes: SectionSourceModeMap;
  fileCoverageSummary: FileCoverageSummary;
  filesActuallyRead: RepositoryReadTraceFile[];
  chunksActuallyRead: RepositoryFileChunk[];
  aiKeyInsights?: string[];
  aiArchitecturalObservations?: string[];
  aiRiskAreas?: string[];
  aiUncertaintyNotes?: string[];
  aiSynthesisNotes?: string[];
}

/**
 * The unified analysis result produced by the pipeline.
 * Every generator consumes this to produce its output.
 */
export interface AnalysisResult {
  repoPath: string;
  repoName: string;
  analyzedAt: string;
  version: string;

  // What is this repo?
  description: Finding<string> | null;
  languages: LanguageInfo[];
  primaryLanguage: LanguageInfo | null;

  // How is it managed?
  packageManagers: PackageManagerInfo[];
  buildSystems: BuildSystemInfo[];
  testSystems: TestSystemInfo[];
  linting: LintingInfo[];
  ci: CIInfo[];
  docs: DocInfo[];

  // Release and contribution
  release: ReleaseInfo | null;
  contributing: ContributingInfo;

  // Structural understanding
  directoryRoles: DirectoryRole[];
  importantFiles: Finding<string>[];
  safeCommands: SafeCommand[];
  cautionAreas: CautionArea[];

  // Git context
  defaultBranch: Finding<string> | null;
  hasGit: boolean;
  recentCommitCount?: number;

  // Workflow guidance (synthesized)
  workflow: WorkflowGuidance;
  trust: TrustLedger;
  projectPurpose: ProjectPurposeSynthesis | null;
  repositoryUnderstanding: RepositoryUnderstanding | null;
  repositoryInventory: RepositoryInventory;

  // Evidence pack
  evidencePack: EvidencePack | null;

  // Hybrid verdict
  hybridVerdict: HybridVerdict | null;

  // AI-assisted analysis metadata
  aiAnalysis: {
    enabled: boolean;
    provider: string | null;
    model: string | null;
    synthesisSource: SynthesisSource;
    synthesisTimestamp: string | null;
  };

  // Uncertainty
  unknowns: UnknownItem[];

  // Raw file tree for reference
  fileTree: string[];
  fileCount: number;
  directoryCount: number;
}

export interface AnalyzerContext {
  repoPath: string;
  fileTree: string[];    // relative paths
  fileSet: Set<string>;  // for O(1) lookups
  readFile: (relativePath: string) => Promise<string | null>;
  fileExists: (relativePath: string) => boolean;
  getFilesMatching: (pattern: string) => string[];
}

export interface GeneratorOptions {
  outputDir: string;
  overwrite: boolean;
}

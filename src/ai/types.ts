/**
 * AI provider abstraction types for RepoPilot.
 *
 * These types define the contract between the analysis pipeline
 * and any upstream LLM provider. The abstraction ensures that
 * provider details remain encapsulated and secrets never leak
 * into outputs or logs.
 *
 * Includes: stronger evidence-pack integration, contradiction detection
 * requirements in synthesis schema, and change impact / edit strategy
 * types with richer fields.
 */

import type {
  AgentEditStrategy,
  AnalysisPassName,
  ChangeImpact,
  Confidence,
  RepositoryFileRole,
  RepositoryInventory,
  RepositoryKind,
  RepositoryKindCandidate,
  SectionConfidenceMap,
} from '../types.js';

export type AIProviderName = 'openai' | 'anthropic' | 'google' | 'openrouter';

export interface AIProviderConfig {
  provider: AIProviderName;
  apiKey: string;
  model?: string;
  baseUrl?: string;
}

export interface AIProviderInfo {
  name: AIProviderName;
  label: string;
  defaultModel: string;
  availableModels: string[];
  baseUrl: string;
}

export const AI_PROVIDERS: Record<AIProviderName, AIProviderInfo> = {
  openai: {
    name: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o',
    availableModels: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-3.5-turbo'],
    baseUrl: 'https://api.openai.com/v1',
  },
  anthropic: {
    name: 'anthropic',
    label: 'Anthropic',
    defaultModel: 'claude-sonnet-4-20250514',
    availableModels: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-20241022', 'claude-3-opus-20240229'],
    baseUrl: 'https://api.anthropic.com/v1',
  },
  google: {
    name: 'google',
    label: 'Google Gemini',
    defaultModel: 'gemini-2.0-flash',
    availableModels: ['gemini-2.0-flash', 'gemini-2.0-pro', 'gemini-1.5-pro'],
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
  openrouter: {
    name: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'anthropic/claude-sonnet-4-20250514',
    availableModels: ['anthropic/claude-sonnet-4-20250514', 'openai/gpt-4o', 'google/gemini-2.0-flash-001'],
    baseUrl: 'https://openrouter.ai/api/v1',
  },
};

export interface AISynthesisRequest {
  repositoryName: string;
  fileTree: string[];
  staticSignals: StaticSignals;
}

export interface StaticSignals {
  description: string | null;
  readmeExcerpt: string | null;
  languages: string[];
  primaryLanguage: string | null;
  packageManagers: string[];
  buildSystems: string[];
  testFrameworks: string[];
  lintingTools: string[];
  ciPlatforms: string[];
  directoryRoles: Array<{ path: string; role: string }>;
  entrypoints: string[];
  functionalAreas: Array<{ name: string; role: string; centrality: string }>;
  repositoryKind: string;
  repositoryRole: string;
  staticPurposeSummary: string;
  staticCodebaseExplanation: string;
  evidencePack?: Array<{ path: string; content: string }>;
}

export interface AISynthesisResult {
  enhancedPurpose: string;
  enhancedCodebaseExplanation: string;
  enhancedRepositoryKind: string | null;
  enhancedRepositoryRole: string | null;
  keyInsights: string[];
  architecturalObservations: string[];
  riskAreas: string[];
  changeImpactMap: Array<{ area: string; riskLevel: 'low' | 'medium' | 'high'; affectedComponents: string[]; mitigation: string }>;
  agentEditStrategies: Array<{ taskType: string; guidance: string[] }>;
  candidateKinds: Array<{ kind: string; score: number; reasoning: string[] }>;
  maintainerReviewQuestions: string[];
  confidenceAssessment: 'high' | 'medium' | 'low';
  synthesisNotes: string[];
  rawResponse?: string;
}

export interface AIReadArtifactChunk {
  id: string;
  startLine: number;
  endLine: number;
  reason: string;
  content: string;
}

export interface AIReadArtifact {
  path: string;
  role: RepositoryFileRole;
  readMode: 'full' | 'partial' | 'summary';
  importanceScore: number;
  inclusionReason: string;
  passes: AnalysisPassName[];
  chunks: AIReadArtifactChunk[];
}

export interface AIRepositoryStaticSignals extends StaticSignals {
  repositoryScale: string;
  classificationSummary: Array<{ role: string; count: number }>;
  fileCoverageSummary: {
    meaningfulFiles: number;
    totalMeaningfulLines: number;
    filesSelectedForDeepReading: number;
    filesFullyRead: number;
    filesPartiallyRead: number;
    filesSummarized: number;
    fullReadFeasible: boolean;
    strategySummary: string;
  };
  importantFiles: Array<{
    path: string;
    role: string;
    importanceScore: number;
    readMode: string;
    inclusionReason: string;
  }>;
}

export interface AIRepositoryAnalysisRequest {
  repositoryName: string;
  fileTree: string[];
  staticSignals: AIRepositoryStaticSignals;
  repositoryInventory: RepositoryInventory;
  readArtifacts: AIReadArtifact[];
}

export interface AIIdentityPassResult {
  repositoryPurpose: string;
  repositoryRole: string;
  repositoryKind: RepositoryKind | null;
  repositoryKindCandidates: RepositoryKindCandidate[];
  whyThisRepoLikelyExists: string;
  evidencePaths: string[];
  maintainerConfirmations: string[];
  aiUncertaintyNotes: string[];
  reviewNotes: string[];
  confidence: Confidence;
}

export interface AIStructurePassResult {
  codebaseExplanation: string;
  majorFunctionalAreas: string[];
  likelyEntrypoints: string[];
  centralModules: string[];
  importantSupportingModules: string[];
  architecturalObservations: string[];
  keyInsights: string[];
  evidencePaths: string[];
  confidence: Confidence;
}

export interface AIRiskWorkflowPassResult {
  riskAreas: Array<{
    area: string;
    whyRisky: string;
    evidencePaths: string[];
    confidence: Confidence;
  }>;
  changeImpactMap: ChangeImpact[];
  agentEditStrategies: AgentEditStrategy[];
  maintainerConfirmations: string[];
  reviewNotes: string[];
  evidencePaths: string[];
  confidence: Confidence;
}

export interface AIReviewPassResult {
  contradictions: string[];
  aiUncertaintyNotes: string[];
  reviewNotes: string[];
  maintainerConfirmations: string[];
  evidenceCoverageNotes: string[];
  confidence: Confidence;
}

export interface AIFinalStructuredAnalysis {
  repositoryPurpose: string;
  repositoryRole: string;
  repositoryKind: RepositoryKind | null;
  repositoryKindCandidates: RepositoryKindCandidate[];
  whyThisRepoLikelyExists: string;
  codebaseExplanation: string;
  majorFunctionalAreas: string[];
  likelyEntrypoints: string[];
  centralModules: string[];
  importantSupportingModules: string[];
  riskAreas: Array<{
    area: string;
    whyRisky: string;
    evidencePaths: string[];
    confidence: Confidence;
  }>;
  changeImpactMap: ChangeImpact[];
  agentEditStrategies: AgentEditStrategy[];
  maintainerConfirmations: string[];
  aiUncertaintyNotes: string[];
  reviewNotes: string[];
  contradictions: string[];
  evidenceByConclusion: Array<{
    conclusionId: string;
    summary: string;
    confidence: Confidence;
    evidencePaths: string[];
    uncertainty: string[];
  }>;
  sectionConfidence: SectionConfidenceMap;
}

export interface AIRepositoryAnalysisResult {
  passOutputs: {
    identity: AIIdentityPassResult;
    structure: AIStructurePassResult;
    riskWorkflow: AIRiskWorkflowPassResult;
    review: AIReviewPassResult;
  };
  finalAnalysis: AIFinalStructuredAnalysis;
  rawResponses: Partial<Record<AnalysisPassName, string>>;
}

export interface AIAnalysisMetadata {
  enabled: boolean;
  provider: AIProviderName | null;
  model: string | null;
  synthesisSource: 'static' | 'ai-assisted' | 'hybrid';
  synthesisTimestamp: string | null;
  tokenUsage?: { prompt: number; completion: number };
}

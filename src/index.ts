export { analyze } from './pipeline.js';
export type { AnalysisResult, SynthesisSource } from './types.js';
export type { PipelineOptions } from './pipeline.js';
export { generateClaudeMd, generateReportMd, generateReportJson, getAITargetInfo, getAvailableTargets } from './generators/index.js';
export type { AITarget, AITargetInfo } from './generators/index.js';

// AI module exports
export type { AIProviderConfig, AIProviderName, AISynthesisResult, AIAnalysisMetadata } from './ai/types.js';
export { AI_PROVIDERS } from './ai/types.js';
export {
  loadAIConfig,
  saveAIConfig,
  resetAIConfig,
  hasAIConfig,
  getEffectiveConfig,
  maskApiKey,
  isValidProvider,
  runDiagnostics,
} from './ai/config.js';

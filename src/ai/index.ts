export type {
  AIProviderName,
  AIProviderConfig,
  AIProviderInfo,
  AISynthesisRequest,
  AISynthesisResult,
  AIAnalysisMetadata,
  StaticSignals,
} from './types.js';

export { AI_PROVIDERS } from './types.js';

export {
  loadAIConfig,
  saveAIConfig,
  resetAIConfig,
  hasAIConfig,
  getConfigDir,
  getConfigFilePath,
  maskApiKey,
  isValidProvider,
  runDiagnostics,
  getEffectiveConfig,
} from './config.js';

export {
  requestAISynthesis,
  validateConnection,
} from './provider.js';

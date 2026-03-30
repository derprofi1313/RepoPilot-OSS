import type {
  AnalysisPassName,
  AnalyzerContext,
  Confidence,
  EvidencePack,
  EvidencePackEntry,
  FileCoverageSummary,
  FileReadMode,
  RepositoryFileChunk,
  RepositoryFileInventoryEntry,
  RepositoryFileKind,
  RepositoryFileRole,
  RepositoryInventory,
  RepositoryReadPlan,
  RepositoryReadPlanItem,
  RepositoryReadPlanStage,
  RepositoryReadTraceFile,
  RepositoryScale,
} from '../types.js';
import type { AIReadArtifact } from './types.js';

const PASS_ORDER: AnalysisPassName[] = [
  'repository-identity',
  'codebase-structure',
  'edit-risk-workflow',
  'review-contradiction',
  'final-synthesis',
];

const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.jsonc', '.md', '.mdx', '.txt', '.rst', '.yaml', '.yml',
  '.toml', '.ini', '.cfg', '.conf', '.env', '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd', '.py', '.rs', '.go',
  '.java', '.kt', '.sql', '.rb', '.php', '.cs', '.fs', '.swift', '.dart', '.vue', '.svelte', '.css', '.scss', '.less',
  '.html', '.xml', '.graphql', '.gql', '.proto', '.lock',
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz', '.tar', '.7z', '.woff', '.woff2', '.ttf',
  '.eot', '.mp3', '.mp4', '.mov', '.avi', '.jar', '.class', '.exe', '.dll', '.so', '.dylib', '.bin', '.wasm', '.bmp',
]);

const GENERATED_PATH_PATTERNS = [
  /(^|\/)(dist|build|coverage|target|\.next|\.nuxt|\.output|out|tmp|temp)\//,
  /(^|\/)(node_modules|vendor|third_party)\//,
  /\.min\.[^.]+$/,
  /(^|\/)snapshots?\//,
];

/**
 * RepoPilot-produced output files that must be excluded from semantic analysis
 * to prevent self-ingestion. These files should not appear in evidence packs,
 * should not be delivered to AI, and should not influence kind/purpose/verdicts.
 */
const REPOPILOT_OUTPUT_FILENAMES = new Set([
  'claude.md',
  'repo-brief.md',
  'report.md',
  'report.json',
]);

function isRepoPilotOutput(filePath: string): boolean {
  const baseName = basename(filePath).toLowerCase();
  if (REPOPILOT_OUTPUT_FILENAMES.has(baseName)) return true;
  // Files inside .repopilot/ output directory are generated outputs
  if (/^\.repopilot\//.test(filePath)) return true;
  return false;
}

const LOCKFILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'composer.lock',
  'uv.lock',
]);

const MANIFEST_NAMES = new Set([
  'package.json',
  'Cargo.toml',
  'pyproject.toml',
  'go.mod',
  'composer.json',
  'Gemfile',
  'mix.exs',
  'pubspec.yaml',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
]);

const CHUNK_SIZE = 120;
const CHUNK_OVERLAP = 20;
const PARTIAL_CHUNK_LIMIT = 3;

interface PreparedInventoryFile {
  entry: RepositoryFileInventoryEntry;
  content: string;
  chunks: RepositoryFileChunk[];
}

export async function buildRepositoryInventory(ctx: AnalyzerContext): Promise<RepositoryInventory> {
  const preparedFiles: PreparedInventoryFile[] = [];
  let meaningfulFiles = 0;
  let totalMeaningfulLines = 0;

  for (const filePath of ctx.fileTree) {
    const baseEntry = await prepareInventoryFile(ctx, filePath);
    if (baseEntry.entry.relevant && baseEntry.entry.text) {
      meaningfulFiles += 1;
      totalMeaningfulLines += baseEntry.entry.lineCount;
    }
    preparedFiles.push(baseEntry);
  }

  const repositoryScale = determineRepositoryScale(meaningfulFiles, totalMeaningfulLines);
  const fullReadFeasible = repositoryScale !== 'large';

  const finalizedFiles = preparedFiles.map(file => finalizeReadStrategy(file, repositoryScale, fullReadFeasible));

  const allChunks = finalizedFiles.flatMap(file => file.chunks);
  const readPlan = buildReadPlan(repositoryScale, fullReadFeasible, finalizedFiles, allChunks);
  const readTrace = finalizedFiles.map(file => createReadTrace(file));
  const coverageSummary = buildCoverageSummary(repositoryScale, meaningfulFiles, totalMeaningfulLines, finalizedFiles, allChunks);
  const classificationSummary = summarizeRoles(finalizedFiles.map(file => file.entry));

  return {
    repositoryScale,
    filesInventoried: ctx.fileTree.length,
    meaningfulFiles,
    totalMeaningfulLines,
    fullReadFeasible,
    classifiedFiles: finalizedFiles.map(file => file.entry),
    classificationSummary,
    readPlan,
    readTrace,
    preparedChunks: allChunks,
    coverageSummary,
  };
}

export function markRepositoryInventoryAIDelivery(
  inventory: RepositoryInventory,
  deliveredFiles: string[],
  deliveredChunkIds: string[],
): RepositoryInventory {
  const deliveredFileSet = new Set(deliveredFiles.map(normalizePath));
  const deliveredChunkSet = new Set(deliveredChunkIds);

  const readTrace = inventory.readTrace.map(file => {
    const deliveredToAI =
      deliveredFileSet.has(normalizePath(file.path)) || file.chunkIds.some(chunkId => deliveredChunkSet.has(chunkId));
    const deliveredAs: RepositoryReadTraceFile['deliveredAs'] = deliveredToAI
      ? (file.readMode === 'full' ? 'full-file' : file.chunkIds.length > 0 ? 'chunk-set' : 'summary')
      : 'not-delivered';
    return {
      ...file,
      deliveredToAI,
      deliveredAs,
    };
  });

  const coverageSummary: FileCoverageSummary = {
    ...inventory.coverageSummary,
    filesDeliveredToAI: readTrace.filter(file => file.deliveredToAI).length,
    chunksDeliveredToAI: inventory.preparedChunks.filter(chunk => deliveredChunkSet.has(chunk.id)).length,
  };

  return {
    ...inventory,
    readTrace,
    coverageSummary,
  };
}

export function buildEvidencePackFromInventory(inventory: RepositoryInventory): EvidencePack {
  const entries: EvidencePackEntry[] = [];

  for (const planItem of inventory.readPlan.items) {
    if (!planItem.includeInEvidence || planItem.readMode === 'skip') continue;

    const inventoryEntry = inventory.classifiedFiles.find(file => file.path === planItem.path);
    if (!inventoryEntry) continue;

    const chunks = inventory.preparedChunks.filter(chunk => chunk.filePath === planItem.path && planItem.chunkIds.includes(chunk.id));
    const content = chunks.length === 0
      ? ''
      : chunks.map(chunk => `---- ${chunk.filePath} [lines ${chunk.startLine}-${chunk.endLine}] ----\n${chunk.content ?? ''}`).join('\n\n');

    entries.push({
      path: planItem.path,
      content,
      reason: planItem.reason,
      category: mapRoleToEvidenceCategory(planItem.path, inventoryEntry.role),
      truncated: planItem.readMode !== 'full' || inventoryEntry.chunkCount > 1,
      lineCount: inventoryEntry.lineCount,
      role: inventoryEntry.role,
      importanceScore: inventoryEntry.importanceScore,
      readMode: planItem.readMode,
      includedInPasses: planItem.passes,
      chunkRefs: chunks.map(chunk => ({
        id: chunk.id,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
      })),
    });
  }

  const totalTokenEstimate = Math.round(entries.reduce((sum, entry) => sum + entry.content.length / 4, 0));

  return {
    entries,
    totalTokenEstimate,
    curatedAt: new Date().toISOString(),
    selectionStrategy: inventory.readPlan.strategySummary,
    filesPrepared: entries.length,
    chunksPrepared: entries.reduce((sum, entry) => sum + (entry.chunkRefs?.length ?? 0), 0),
    repositoryScale: inventory.repositoryScale,
  };
}

export function buildAIReadArtifactsFromInventory(inventory: RepositoryInventory): AIReadArtifact[] {
  const fileByPath = new Map(inventory.classifiedFiles.map(file => [file.path, file]));

  return inventory.readPlan.items
    .filter(item => item.includeInEvidence)
    .filter(item => item.readMode !== 'skip')
    .map(item => {
      const file = fileByPath.get(item.path);
      if (!file) return null;

      const chunks = inventory.preparedChunks
        .filter(chunk => chunk.filePath === item.path && item.chunkIds.includes(chunk.id))
        .sort((left, right) => left.startLine - right.startLine)
        .map(chunk => ({
          id: chunk.id,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          reason: chunk.reason,
          content: chunk.content ?? '',
        }));

      if (chunks.length === 0) return null;

      return {
        path: item.path,
        role: file.role,
        readMode: item.readMode as AIReadArtifact['readMode'],
        importanceScore: item.importanceScore,
        inclusionReason: item.reason,
        passes: item.passes,
        chunks,
      } satisfies AIReadArtifact;
    })
    .filter((artifact): artifact is AIReadArtifact => artifact !== null);
}

async function prepareInventoryFile(ctx: AnalyzerContext, filePath: string): Promise<PreparedInventoryFile> {
  const kind = classifyFileKind(filePath);
  const role = classifyFileRole(filePath, kind);
  const binary = isBinaryFile(filePath);
  const generated = GENERATED_PATH_PATTERNS.some(pattern => pattern.test(filePath)) || role === 'generated-low-signal' || isRepoPilotOutput(filePath);
  const text = !binary && isLikelyTextFile(filePath, kind);
  const relevant = text && !generated && role !== 'likely-irrelevant';

  let content = '';
  if (text) {
    content = (await ctx.readFile(filePath)) ?? '';
    if (looksBinaryContent(content)) {
      content = '';
    }
  }

  const lineCount = content.length > 0 ? content.split('\n').length : 0;
  const byteCount = content.length;
  const importance = scoreImportance(filePath, role, lineCount, content);
  const confidence: Confidence = confidenceForRole(role);
  const inclusionReason = describeInclusionReason(filePath, role, kind, importance, relevant);

  return {
    entry: {
      path: filePath,
      kind,
      role,
      importanceScore: importance,
      confidence,
      inclusionReason,
      classificationReason: describeClassificationReason(filePath, kind, role),
      readMode: relevant ? 'summary' : 'skip',
      includeInEvidence: false,
      passes: [],
      text: relevant,
      generated,
      relevant,
      lineCount,
      byteCount,
      chunkCount: 0,
      excludedReason: relevant ? undefined : describeExclusionReason(filePath, kind, role, text, generated),
    },
    content,
    chunks: [],
  };
}

function finalizeReadStrategy(
  file: PreparedInventoryFile,
  repositoryScale: RepositoryScale,
  fullReadFeasible: boolean,
): PreparedInventoryFile {
  if (!file.entry.relevant || !file.entry.text || file.content.length === 0) {
    return file;
  }

  const readMode = decideReadMode(file.entry, repositoryScale, fullReadFeasible);
  const passes = determinePasses(file.entry.role, readMode);
  const includeInEvidence = readMode !== 'skip' && (file.entry.importanceScore >= 55 || file.entry.role !== 'shared-utility');
  const selectedChunks = selectChunksForFile(file.entry, file.content, readMode, passes);

  return {
    entry: {
      ...file.entry,
      readMode,
      includeInEvidence,
      passes,
      chunkCount: selectedChunks.length,
    },
    content: file.content,
    chunks: selectedChunks,
  };
}

function buildReadPlan(
  repositoryScale: RepositoryScale,
  fullReadFeasible: boolean,
  files: PreparedInventoryFile[],
  chunks: RepositoryFileChunk[],
): RepositoryReadPlan {
  const items: RepositoryReadPlanItem[] = files
    .filter(file => file.entry.readMode !== 'skip')
    .sort((left, right) => right.entry.importanceScore - left.entry.importanceScore)
    .map(file => ({
      path: file.entry.path,
      readMode: file.entry.readMode,
      includeInEvidence: file.entry.includeInEvidence,
      passes: file.entry.passes,
      reason: file.entry.inclusionReason,
      importanceScore: file.entry.importanceScore,
      chunkIds: file.chunks.map(chunk => chunk.id),
    }));

  const stageSummaries: RepositoryReadPlanStage[] = PASS_ORDER.map(pass => {
    const passItems = items.filter(item => item.passes.includes(pass));
    const passChunkCount = chunks.filter(chunk => chunk.includedInPasses.includes(pass)).length;
    return {
      pass,
      fileCount: passItems.length,
      chunkCount: passChunkCount,
      rationale: describePassRationale(pass, repositoryScale, fullReadFeasible),
    };
  }).filter(stage => stage.fileCount > 0 || stage.chunkCount > 0);

  return {
    repositoryScale,
    fullReadFeasible,
    strategySummary: buildStrategySummary(repositoryScale, fullReadFeasible, items.length, chunks.length),
    stageOrder: PASS_ORDER,
    stageSummaries,
    items,
  };
}

function createReadTrace(file: PreparedInventoryFile): RepositoryReadTraceFile {
  return {
    path: file.entry.path,
    readMode: file.entry.readMode,
    deliveredToAI: false,
    deliveredAs: 'not-delivered',
    passes: file.entry.passes,
    chunkIds: file.chunks.map(chunk => chunk.id),
    reason: file.entry.inclusionReason,
  };
}

function buildCoverageSummary(
  repositoryScale: RepositoryScale,
  meaningfulFiles: number,
  totalMeaningfulLines: number,
  files: PreparedInventoryFile[],
  chunks: RepositoryFileChunk[],
): FileCoverageSummary {
  // Derive all counts from the single source of truth: file entries + their readMode
  const relevantFiles = files.filter(file => file.entry.relevant && file.entry.text);
  const fullyRead = relevantFiles.filter(file => file.entry.readMode === 'full').length;
  const partiallyRead = relevantFiles.filter(file => file.entry.readMode === 'partial').length;
  const summarized = relevantFiles.filter(file => file.entry.readMode === 'summary').length;
  const skippedRelevant = relevantFiles.filter(file => file.entry.readMode === 'skip');
  const nonRelevant = files.filter(file => !file.entry.relevant || !file.entry.text);

  // Excluded = relevant files that were skipped + all non-relevant files
  const excluded = [
    ...skippedRelevant.map(file => ({
      path: file.entry.path,
      reason: file.entry.excludedReason ?? 'Low importance; excluded by reading strategy.',
    })),
    ...nonRelevant.map(file => ({
      path: file.entry.path,
      reason: file.entry.excludedReason ?? describeExclusionReason(file.entry.path, file.entry.kind, file.entry.role, file.entry.text, file.entry.generated),
    })),
  ];

  const filesSelected = fullyRead + partiallyRead + summarized;
  const fullReadFeasible = repositoryScale !== 'large';

  return {
    repositoryScale,
    filesInventoried: files.length,
    meaningfulFiles,
    totalMeaningfulLines,
    filesSelectedForDeepReading: filesSelected,
    filesFullyRead: fullyRead,
    filesPartiallyRead: partiallyRead,
    filesSummarized: summarized,
    filesExcluded: excluded.length,
    filesDeliveredToAI: 0,
    chunksPrepared: chunks.length,
    chunksDeliveredToAI: 0,
    fullReadFeasible,
    strategySummary: buildStrategySummary(repositoryScale, fullReadFeasible, filesSelected, chunks.length),
    excluded,
    uncoveredHighImportanceFiles: files
      .filter(file => file.entry.importanceScore >= 85 && file.entry.readMode === 'skip')
      .map(file => file.entry.path),
  };
}

/**
 * Validate that coverage metrics are internally consistent.
 * Returns a list of inconsistency descriptions (empty = consistent).
 */
export function validateCoverageConsistency(inventory: RepositoryInventory): string[] {
  const issues: string[] = [];
  const cs = inventory.coverageSummary;

  // 1. filesInventoried must match classifiedFiles count
  if (cs.filesInventoried !== inventory.classifiedFiles.length) {
    issues.push(`filesInventoried (${cs.filesInventoried}) != classifiedFiles.length (${inventory.classifiedFiles.length})`);
  }

  // 2. meaningfulFiles must match relevant+text files
  const actualMeaningful = inventory.classifiedFiles.filter(f => f.relevant && f.text).length;
  if (cs.meaningfulFiles !== actualMeaningful) {
    issues.push(`meaningfulFiles (${cs.meaningfulFiles}) != actual relevant+text count (${actualMeaningful})`);
  }

  // 3. filesSelectedForDeepReading = fullyRead + partiallyRead + summarized
  if (cs.filesSelectedForDeepReading !== cs.filesFullyRead + cs.filesPartiallyRead + cs.filesSummarized) {
    issues.push(`filesSelectedForDeepReading (${cs.filesSelectedForDeepReading}) != full+partial+summary (${cs.filesFullyRead}+${cs.filesPartiallyRead}+${cs.filesSummarized})`);
  }

  // 4. readTrace must have exactly one entry per classified file
  if (inventory.readTrace.length !== inventory.classifiedFiles.length) {
    issues.push(`readTrace.length (${inventory.readTrace.length}) != classifiedFiles.length (${inventory.classifiedFiles.length})`);
  }

  // 5. readTrace readModes must match classifiedFiles readModes
  const traceByPath = new Map(inventory.readTrace.map(t => [t.path, t]));
  for (const file of inventory.classifiedFiles) {
    const trace = traceByPath.get(file.path);
    if (!trace) {
      issues.push(`File ${file.path} in classifiedFiles has no readTrace entry`);
    } else if (trace.readMode !== file.readMode) {
      issues.push(`File ${file.path}: readTrace.readMode (${trace.readMode}) != classifiedFile.readMode (${file.readMode})`);
    }
  }

  // 6. chunksPrepared must match preparedChunks array length
  if (cs.chunksPrepared !== inventory.preparedChunks.length) {
    issues.push(`chunksPrepared (${cs.chunksPrepared}) != preparedChunks.length (${inventory.preparedChunks.length})`);
  }

  // 7. readPlan items must only contain non-skip files
  for (const item of inventory.readPlan.items) {
    if (item.readMode === 'skip') {
      issues.push(`readPlan contains skip-mode item: ${item.path}`);
    }
  }

  // 8. If fullReadFeasible, no meaningful file should be skipped
  if (cs.fullReadFeasible) {
    const meaningfulSkipped = inventory.classifiedFiles.filter(f => f.relevant && f.text && f.readMode === 'skip');
    if (meaningfulSkipped.length > 0) {
      issues.push(`fullReadFeasible=true but ${meaningfulSkipped.length} meaningful file(s) were skipped: ${meaningfulSkipped.map(f => f.path).join(', ')}`);
    }
  }

  // 9. filesDeliveredToAI consistency with readTrace
  const traceDelivered = inventory.readTrace.filter(t => t.deliveredToAI).length;
  if (cs.filesDeliveredToAI !== traceDelivered) {
    issues.push(`filesDeliveredToAI (${cs.filesDeliveredToAI}) != readTrace delivered count (${traceDelivered})`);
  }

  // 10. Every chunk must reference an existing file
  const filePaths = new Set(inventory.classifiedFiles.map(f => f.path));
  for (const chunk of inventory.preparedChunks) {
    if (!filePaths.has(chunk.filePath)) {
      issues.push(`Chunk ${chunk.id} references non-existent file: ${chunk.filePath}`);
    }
  }

  return issues;
}

function summarizeRoles(entries: RepositoryFileInventoryEntry[]): Array<{ role: RepositoryFileRole; count: number }> {
  const counts = new Map<RepositoryFileRole, number>();
  for (const entry of entries) {
    counts.set(entry.role, (counts.get(entry.role) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([role, count]) => ({ role, count }))
    .sort((left, right) => right.count - left.count || left.role.localeCompare(right.role));
}

/**
 * Known configuration file patterns — matched against the basename (case-insensitive).
 * This is the primary mechanism for eliminating false 'unknown' classifications
 * on obvious config/tool files.
 */
const CONFIGURATION_FILE_PATTERNS = [
  // TypeScript / JavaScript build configs
  /^tsconfig(\.\w+)?\.json$/i,
  /^jsconfig(\.\w+)?\.json$/i,
  /^tsup\.config\.\w+$/i,
  /^vite\.config\.\w+$/i,
  /^vitest\.config\.\w+$/i,
  /^jest\.config\.\w+$/i,
  /^webpack\.config\.\w+$/i,
  /^rollup\.config\.\w+$/i,
  /^esbuild\.config\.\w+$/i,
  /^next\.config\.\w+$/i,
  /^nuxt\.config\.\w+$/i,
  /^svelte\.config\.\w+$/i,
  /^astro\.config\.\w+$/i,
  /^remix\.config\.\w+$/i,
  /^babel\.config\.\w+$/i,
  /^\.babelrc(\.json)?$/i,
  /^postcss\.config\.\w+$/i,
  /^tailwind\.config\.\w+$/i,
  /^turbo\.json$/i,
  /^nx\.json$/i,
  /^lerna\.json$/i,

  // Linting / formatting
  /^eslint\.config\.\w+$/i,
  /^\.eslintrc(\.\w+)?$/i,
  /^\.eslintignore$/i,
  /^\.prettierrc(\.\w+)?$/i,
  /^\.prettierignore$/i,
  /^prettier\.config\.\w+$/i,
  /^biome\.json$/i,
  /^\.stylelintrc(\.\w+)?$/i,
  /^stylelint\.config\.\w+$/i,
  /^\.commitlintrc(\.\w+)?$/i,
  /^commitlint\.config\.\w+$/i,
  /^lint-staged\.config\.\w+$/i,
  /^\.lintstagedrc(\.\w+)?$/i,

  // Task runners / build tools
  /^Makefile$/i,
  /^Taskfile\.ya?ml$/i,
  /^Justfile$/i,
  /^Rakefile$/i,
  /^Gruntfile\.\w+$/i,
  /^gulpfile\.\w+$/i,

  // Docker / container
  /^docker-compose(\.\w+)?\.ya?ml$/i,
  /^compose\.ya?ml$/i,
  /^\.dockerignore$/i,

  // Environment
  /^\.env(\.\w+)*$/i,
  /^\.env\.example$/i,
  /^\.env\.sample$/i,
  /^\.env\.local$/i,

  // Editor / IDE
  /^\.editorconfig$/i,
  /^\.vscode\/.*\.json$/i,
  /^\.idea\/.*\.xml$/i,

  // Version management
  /^\.node-version$/i,
  /^\.nvmrc$/i,
  /^\.python-version$/i,
  /^\.ruby-version$/i,
  /^\.tool-versions$/i,
  /^\.java-version$/i,
  /^rust-toolchain(\.toml)?$/i,

  // Git
  /^\.gitignore$/i,
  /^\.gitattributes$/i,

  // Testing configs (not test files themselves)
  /^\.nycrc(\.\w+)?$/i,
  /^\.c8rc(\.\w+)?$/i,
  /^codecov\.ya?ml$/i,

  // Release / changeset configs
  /^\.changeset\/config\.json$/i,
  /^\.releaserc(\.\w+)?$/i,
  /^release\.config\.\w+$/i,
  /^\.goreleaser\.ya?ml$/i,
  /^\.husky\/.+$/i,

  // Misc tool configs
  /^\.npmrc$/i,
  /^\.npmignore$/i,
  /^\.yarnrc(\.\w+)?$/i,
  /^\.pnpmfile\.cjs$/i,
  /^renovate\.json5?$/i,
  /^\.renovaterc(\.\w+)?$/i,
  /^dependabot\.ya?ml$/i,
  /^\.dependabot\/config\.ya?ml$/i,
  /^sonar-project\.properties$/i,
  /^\.browserslistrc$/i,
  /^browserslist$/i,
  /^netlify\.toml$/i,
  /^vercel\.json$/i,
  /^\.vercel\/.*\.json$/i,
  /^wrangler\.toml$/i,
  /^fly\.toml$/i,
  /^app\.json$/i,
  /^\.swcrc$/i,
  /^tsdoc\.json$/i,
  /^typedoc\.\w+$/i,
];

function classifyFileKind(filePath: string): RepositoryFileKind {
  const baseName = basename(filePath);
  const extension = extensionOf(filePath);

  if (MANIFEST_NAMES.has(baseName)) return 'manifest';
  if (LOCKFILE_NAMES.has(baseName)) return 'lockfile';
  if (/(^|\/)(tests?|spec|__tests__)\//.test(filePath) || /\.(test|spec)\.[^.]+$/.test(filePath)) return 'test';
  // RepoPilot-produced outputs are generated artifacts, not documentation
  if (isRepoPilotOutput(filePath)) return 'generated';
  if (/(^|\/)(README|CHANGELOG|CONTRIBUTING|CODEOWNERS|SECURITY|ARCHITECTURE|LICENSE|AUTHORS|MAINTAINERS)(\.|$)/i.test(baseName) || /(^|\/)(docs?|doc)\//i.test(filePath)) {
    return 'documentation';
  }
  if (/^\.github\/workflows\//.test(filePath) || /^\.gitlab-ci\.yml$/.test(filePath) || /^\.circleci\//.test(filePath) || /^Jenkinsfile$/.test(filePath)) {
    return 'ci-workflow';
  }
  if (/(^|\/)(migrations?|alembic|db\/migrate)\//.test(filePath) || /migration/i.test(filePath)) return 'migration';
  if (/(^|\/)(release|deploy|infra|docker)\//.test(filePath) || /^Dockerfile(\.\w+)?$/i.test(baseName)) return 'release-distribution';

  // Broad configuration detection — matches known tool config filenames and paths
  if (CONFIGURATION_FILE_PATTERNS.some(pattern => pattern.test(baseName) || pattern.test(filePath))) {
    return 'configuration';
  }
  // Catch-all for dotfiles that look like config
  if (/^\.\w+rc(\.\w+)?$/.test(baseName) || /^\.\w+ignore$/.test(baseName)) {
    return 'configuration';
  }
  // Files in .changeset/, .github/ (non-workflow), .husky/ are configuration
  if (/^\.changeset\//.test(filePath) || /^\.husky\//.test(filePath)) {
    return 'configuration';
  }
  if (/^\.github\/(?!workflows\/)/.test(filePath)) {
    return 'configuration';
  }

  if (/^scripts?\//.test(filePath) || /^tools\//.test(filePath) || /\.(sh|bash|zsh|ps1|bat|cmd)$/.test(filePath)) return 'script';
  if (GENERATED_PATH_PATTERNS.some(pattern => pattern.test(filePath))) return 'generated';
  if (BINARY_EXTENSIONS.has(extension)) return 'asset';
  if (TEXT_EXTENSIONS.has(extension) || /^src\//.test(filePath) || /^lib\//.test(filePath) || /^app\//.test(filePath) || /^bin\//.test(filePath) || /^cmd\//.test(filePath)) {
    return 'source-code';
  }

  return 'unknown';
}

function classifyFileRole(filePath: string, kind: RepositoryFileKind): RepositoryFileRole {
  const baseName = basename(filePath).toLowerCase();

  switch (kind) {
    case 'manifest':
      return 'manifest';
    case 'test':
      return 'tests';
    case 'migration':
      return 'migrations';
    case 'ci-workflow':
      return 'ci-workflow';
    case 'release-distribution':
      return 'release-distribution';
    case 'documentation':
      return /contributing|codeowners|pull_request|authors|maintainers/i.test(baseName) ? 'contributor-workflow' : 'docs';
    case 'configuration':
      return 'configuration';
    case 'generated':
      return 'generated-low-signal';
    case 'asset':
    case 'lockfile':
      return 'likely-irrelevant';
    case 'script':
      return /^bin\//.test(filePath) ? 'runtime-support' : 'configuration';
    default:
      break;
  }

  if (/(^|\/)(index|main|app|server|cli)\.[^.]+$/.test(filePath) || /^cmd\/main\.[^.]+$/.test(filePath)) return 'entrypoint';
  if (/(^|\/)(routes|router|api|controllers|handlers|middleware)\//.test(filePath) || /(^|\/)(server|router|routes)\.[^.]+$/.test(filePath)) {
    return 'route-server';
  }
  if (/(^|\/)(services|service)\//.test(filePath)) return 'service-layer';
  if (/(^|\/)(components|pages|views)\//.test(filePath) || /\.(vue|svelte)$/.test(filePath)) return 'ui-component';
  if (/(^|\/)(utils|helpers|shared|common)\//.test(filePath)) return 'shared-utility';
  if (/(^|\/)(types|interfaces|models)\//.test(filePath)) return 'runtime-support';
  if (/^src\//.test(filePath) || /^lib\//.test(filePath) || /^app\//.test(filePath)) return 'domain-logic';

  return 'unknown';
}

function determineRepositoryScale(meaningfulFiles: number, totalMeaningfulLines: number): RepositoryScale {
  if (meaningfulFiles <= 40 && totalMeaningfulLines <= 6000) return 'small';
  if (meaningfulFiles <= 160 && totalMeaningfulLines <= 30000) return 'medium';
  return 'large';
}

function decideReadMode(
  entry: RepositoryFileInventoryEntry,
  repositoryScale: RepositoryScale,
  fullReadFeasible: boolean,
): FileReadMode {
  if (!entry.relevant || !entry.text) return 'skip';
  if (fullReadFeasible) return 'full';
  if (entry.importanceScore >= 88 && entry.lineCount <= 260) return 'full';
  if (entry.importanceScore >= 70) return 'partial';
  if (entry.role === 'docs' || entry.role === 'tests' || entry.role === 'configuration' || entry.role === 'ci-workflow') {
    return repositoryScale === 'large' ? 'summary' : 'partial';
  }
  if (entry.importanceScore >= 45) return 'summary';
  return 'skip';
}

function determinePasses(role: RepositoryFileRole, readMode: FileReadMode): AnalysisPassName[] {
  if (readMode === 'skip') return [];

  const passes = new Set<AnalysisPassName>(['final-synthesis']);

  if (role === 'manifest' || role === 'docs' || role === 'contributor-workflow' || role === 'ci-workflow' || role === 'configuration') {
    passes.add('repository-identity');
  }

  if (role === 'entrypoint' || role === 'route-server' || role === 'domain-logic' || role === 'service-layer' || role === 'ui-component' || role === 'shared-utility' || role === 'runtime-support') {
    passes.add('codebase-structure');
  }

  if (role === 'tests' || role === 'migrations' || role === 'configuration' || role === 'ci-workflow' || role === 'release-distribution' || role === 'route-server' || role === 'service-layer') {
    passes.add('edit-risk-workflow');
  }

  if (role !== 'likely-irrelevant' && role !== 'generated-low-signal') {
    passes.add('review-contradiction');
  }

  return PASS_ORDER.filter(pass => passes.has(pass));
}

function selectChunksForFile(
  entry: RepositoryFileInventoryEntry,
  content: string,
  readMode: FileReadMode,
  passes: AnalysisPassName[],
): RepositoryFileChunk[] {
  if (readMode === 'skip' || content.length === 0) return [];

  const lines = content.split('\n');
  const allChunks = chunkFile(entry.path, lines, passes);

  if (readMode === 'full') return allChunks;
  if (readMode === 'summary') return allChunks.slice(0, 1);

  const ranked = rankChunks(allChunks);
  const selected = new Map<string, RepositoryFileChunk>();
  if (allChunks[0]) selected.set(allChunks[0].id, allChunks[0]);
  for (const chunk of ranked) {
    selected.set(chunk.id, chunk);
    if (selected.size >= PARTIAL_CHUNK_LIMIT) break;
  }

  return [...selected.values()].sort((left, right) => left.startLine - right.startLine);
}

function chunkFile(filePath: string, lines: string[], passes: AnalysisPassName[]): RepositoryFileChunk[] {
  if (lines.length === 0) return [];

  const chunks: RepositoryFileChunk[] = [];
  let start = 0;
  let index = 0;
  while (start < lines.length) {
    const end = Math.min(start + CHUNK_SIZE, lines.length);
    const content = lines.slice(start, end).join('\n');
    const signalScore = scoreChunkContent(content);
    chunks.push({
      id: `${filePath}#chunk-${index + 1}`,
      filePath,
      startLine: start + 1,
      endLine: end,
      signalScore,
      reason: describeChunkReason(content, index),
      includedInPasses: passes,
      content,
    });
    if (end >= lines.length) break;
    start = end - CHUNK_OVERLAP;
    index += 1;
  }

  return chunks;
}

function rankChunks(chunks: RepositoryFileChunk[]): RepositoryFileChunk[] {
  return [...chunks].sort((left, right) => {
    if (right.signalScore !== left.signalScore) return right.signalScore - left.signalScore;
    return left.startLine - right.startLine;
  });
}

function scoreImportance(filePath: string, role: RepositoryFileRole, lineCount: number, content: string): number {
  let score = baseRoleScore(role);
  const pathDepth = filePath.split('/').length;
  score += Math.max(0, 8 - pathDepth);

  if (/^README\./i.test(basename(filePath)) || MANIFEST_NAMES.has(basename(filePath))) score += 10;
  if (/(^|\/)(index|main|server|cli)\.[^.]+$/.test(filePath)) score += 8;
  if (lineCount > 0 && lineCount <= 40) score += 2;
  if (lineCount > 350) score -= 6;

  score += Math.min(12, Math.floor(scoreChunkContent(content) / 4));
  return Math.max(0, Math.min(100, score));
}

function baseRoleScore(role: RepositoryFileRole): number {
  switch (role) {
    case 'manifest': return 96;
    case 'entrypoint': return 94;
    case 'route-server': return 90;
    case 'service-layer': return 84;
    case 'domain-logic': return 82;
    case 'docs': return 78;
    case 'configuration': return 76;
    case 'tests': return 72;
    case 'migrations': return 74;
    case 'ui-component': return 70;
    case 'shared-utility': return 60;
    case 'ci-workflow': return 68;
    case 'release-distribution': return 64;
    case 'runtime-support': return 58;
    case 'contributor-workflow': return 56;
    case 'generated-low-signal': return 4;
    case 'likely-irrelevant': return 2;
    case 'unknown': return 35;
  }
}

function scoreChunkContent(content: string): number {
  let score = 0;
  score += countMatches(content, /\bexport\b/g) * 5;
  score += countMatches(content, /\bimport\b/g) * 2;
  score += countMatches(content, /\b(class|function|interface|type|enum)\b/g) * 4;
  score += countMatches(content, /\b(describe|it|test|expect)\b/g) * 3;
  score += countMatches(content, /\b(router|get\(|post\(|put\(|delete\()\b/g) * 4;
  score += countMatches(content, /\b(main|run|serve|listen|configure)\b/g) * 2;
  return score;
}

function describeInclusionReason(
  filePath: string,
  role: RepositoryFileRole,
  kind: RepositoryFileKind,
  importance: number,
  relevant: boolean,
): string {
  if (!relevant) {
    return describeExclusionReason(filePath, kind, role, false, kind === 'generated');
  }

  switch (role) {
    case 'manifest':
      return 'Manifest file anchors repository identity, dependencies, scripts, and release metadata.';
    case 'entrypoint':
      return 'Likely runtime entrypoint with high architectural leverage.';
    case 'route-server':
      return 'Server or route boundary likely defines runtime behavior and public contracts.';
    case 'service-layer':
      return 'Service-layer code often mediates business logic and side effects.';
    case 'domain-logic':
      return importance >= 85
        ? 'High-importance source file selected as central domain logic.'
        : 'Source file contributes to the primary runtime or library behavior.';
    case 'tests':
      return 'Test file selected to validate behavior, workflow assumptions, and change risk.';
    case 'migrations':
      return 'Migration or schema file selected because it carries elevated change risk.';
    case 'configuration':
      return 'Configuration file selected because it shapes tooling, build, or runtime behavior.';
    case 'ci-workflow':
      return 'Workflow file selected to ground validation and release assumptions.';
    case 'docs':
      return 'Documentation anchor selected to explain stated repository purpose or workflow.';
    case 'contributor-workflow':
      return 'Contributor workflow file selected to ground maintainer and PR expectations.';
    case 'shared-utility':
      return 'Supporting utility selected because it is imported by central runtime paths.';
    default:
      return `Selected as ${role} with importance score ${importance}.`;
  }
}

function describeClassificationReason(filePath: string, kind: RepositoryFileKind, role: RepositoryFileRole): string {
  const baseName = basename(filePath);

  switch (kind) {
    case 'manifest':
      return `Recognized as manifest: ${baseName} is a known package manifest file.`;
    case 'lockfile':
      return `Recognized as lockfile: ${baseName} is a dependency lock file.`;
    case 'test':
      return /\.(test|spec)\.[^.]+$/.test(filePath)
        ? `Test file: filename matches test/spec pattern.`
        : `Test file: located in a test directory.`;
    case 'documentation':
      if (/^(CODEOWNERS|AUTHORS|MAINTAINERS)/i.test(baseName)) return `Documentation: ${baseName} is a contributor-workflow file.`;
      return /^(README|CHANGELOG|CONTRIBUTING|SECURITY|ARCHITECTURE|LICENSE)/i.test(baseName)
        ? `Documentation: ${baseName} is a recognized documentation file.`
        : `Documentation: located in a docs directory.`;
    case 'ci-workflow':
      return `CI workflow: located in CI/CD configuration path.`;
    case 'migration':
      return `Migration: path or filename indicates database migration.`;
    case 'release-distribution':
      return /^Dockerfile/i.test(baseName)
        ? `Release/distribution: Dockerfile for container builds.`
        : `Release/distribution: located in deploy/infra/release directory.`;
    case 'configuration':
      return CONFIGURATION_FILE_PATTERNS.some(p => p.test(baseName) || p.test(filePath))
        ? `Configuration: ${baseName} matches known tool configuration pattern.`
        : `Configuration: filename or path indicates tooling/build/editor configuration.`;
    case 'script':
      return /\.(sh|bash|zsh|ps1|bat|cmd)$/.test(filePath)
        ? `Script: shell/batch script by extension.`
        : `Script: located in scripts/tools directory.`;
    case 'generated':
      return isRepoPilotOutput(filePath)
        ? `Generated: ${basename(filePath)} is a RepoPilot-produced output file excluded from semantic analysis.`
        : `Generated: path matches build output or generated artifact pattern.`;
    case 'asset':
      return `Asset: binary file by extension.`;
    case 'source-code':
      return /^(src|lib|app|bin|cmd)\//.test(filePath)
        ? `Source code: located in primary source directory (${filePath.split('/')[0]}/).`
        : `Source code: recognized text file extension.`;
    case 'unknown':
      return `Unknown: no filename, path, or extension pattern matched a known category. Role assigned as ${role}.`;
  }
}

function describeExclusionReason(
  filePath: string,
  kind: RepositoryFileKind,
  role: RepositoryFileRole,
  text: boolean,
  generated: boolean,
): string {
  if (!text && isBinaryFile(filePath)) return 'Binary or asset file; excluded from semantic analysis.';
  if (generated || kind === 'generated' || role === 'generated-low-signal') return 'Generated or build artifact; excluded from semantic analysis.';
  if (kind === 'lockfile' || role === 'likely-irrelevant') return 'Low-signal dependency or asset file; inventory only.';
  return 'File was inventoried but not selected for deep semantic reading.';
}

function describePassRationale(pass: AnalysisPassName, repositoryScale: RepositoryScale, fullReadFeasible: boolean): string {
  switch (pass) {
    case 'repository-identity':
      return fullReadFeasible
        ? 'Identity pass reads manifest, docs, workflow anchors, and related runtime files because full coverage is feasible.'
        : `Identity pass prioritizes manifest, docs, and top-level workflow anchors for a ${repositoryScale} repository.`;
    case 'codebase-structure':
      return 'Structure pass reads entrypoints, central modules, and supporting runtime surfaces using direct file content and chunked expansion when needed.';
    case 'edit-risk-workflow':
      return 'Risk pass reads tests, migrations, CI, and configuration files to ground validation and change-impact guidance.';
    case 'review-contradiction':
      return 'Review pass revisits high-signal evidence to challenge overconfident conclusions and normalize contradictions.';
    case 'final-synthesis':
      return 'Final synthesis pass consumes prior structured pass outputs and their evidence trace instead of inventing new claims.';
  }
}

function buildStrategySummary(
  repositoryScale: RepositoryScale,
  fullReadFeasible: boolean,
  selectedFiles: number,
  preparedChunks: number,
): string {
  if (fullReadFeasible) {
    return `Repository classified as ${repositoryScale}; full reading is feasible, so all meaningful text files are selected for direct analysis (${selectedFiles} files, ${preparedChunks} chunk slices).`;
  }

  return `Repository classified as ${repositoryScale}; staged reading is required, so high-importance files are fully read while lower-priority files are chunked or summarized (${selectedFiles} files, ${preparedChunks} chunk slices).`;
}

function mapRoleToEvidenceCategory(filePath: string, role: RepositoryFileRole): EvidencePackEntry['category'] {
  if (/^README(\.|$)/i.test(basename(filePath))) return 'readme';

  switch (role) {
    case 'manifest': return 'manifest';
    case 'entrypoint': return 'entrypoint';
    case 'route-server': return 'route-server';
    case 'ui-component': return 'ui-component';
    case 'tests': return 'test';
    case 'migrations': return 'migration';
    case 'configuration': return 'config';
    case 'ci-workflow': return 'ci-workflow';
    case 'release-distribution': return 'deploy-script';
    case 'docs':
    case 'contributor-workflow': return 'docs';
    default: return 'code-sample';
  }
}

function describeChunkReason(content: string, index: number): string {
  if (index === 0) return 'Opening chunk; often defines file intent and exported surface.';
  if (/\b(describe|it|test|expect)\b/.test(content)) return 'Test-heavy chunk selected for behavior and validation evidence.';
  if (/\b(router|get\(|post\(|put\(|delete\()\b/.test(content)) return 'Route or handler chunk selected for runtime-surface evidence.';
  if (/\b(class|function|interface|type|enum)\b/.test(content)) return 'Definition-heavy chunk selected for architectural structure evidence.';
  return 'High-signal chunk selected for repository analysis.';
}

function confidenceForRole(role: RepositoryFileRole): Confidence {
  switch (role) {
    case 'manifest':
    case 'entrypoint':
    case 'route-server':
    case 'tests':
    case 'configuration':
    case 'ci-workflow':
      return 'high';
    case 'domain-logic':
    case 'service-layer':
    case 'docs':
    case 'migrations':
      return 'medium';
    default:
      return 'low';
  }
}

function isLikelyTextFile(filePath: string, kind: RepositoryFileKind): boolean {
  if (kind === 'asset') return false;
  if (kind === 'documentation' || kind === 'manifest') return true;
  const extension = extensionOf(filePath);
  if (TEXT_EXTENSIONS.has(extension)) return true;
  return MANIFEST_NAMES.has(basename(filePath)) || /^README(\.|$)/i.test(basename(filePath)) || basename(filePath) === 'LICENSE';
}

function looksBinaryContent(content: string): boolean {
  if (content.length === 0) return false;
  return /\u0000/.test(content);
}

function isBinaryFile(filePath: string): boolean {
  return BINARY_EXTENSIONS.has(extensionOf(filePath));
}

function extensionOf(filePath: string): string {
  const base = basename(filePath);
  const index = base.lastIndexOf('.');
  if (index <= 0) return '';
  return base.slice(index).toLowerCase();
}

function basename(filePath: string): string {
  const parts = filePath.split('/');
  return parts[parts.length - 1] ?? filePath;
}

function countMatches(value: string, pattern: RegExp): number {
  return value.match(pattern)?.length ?? 0;
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase();
}
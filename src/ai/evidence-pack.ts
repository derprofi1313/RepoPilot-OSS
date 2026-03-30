/**
 * Evidence Pack Builder for RepoPilot.
 *
 * Constructs a curated, inspectable set of high-signal repository inputs
 * for AI synthesis. Instead of dumping the whole repo into context,
 * this module intentionally selects files that carry the most information
 * about what a repository is, how it works, and what matters.
 *
 * Selection categories:
 * - readme / docs
 * - manifest (package.json, Cargo.toml, etc.)
 * - entrypoints
 * - route/server files
 * - UI components
 * - tests (representative samples)
 * - migrations
 * - CI workflows
 * - deploy/build scripts
 * - config files
 * - code samples from central modules
 */

import type {
  AnalyzerContext,
  EvidencePack,
  EvidencePackEntry,
  EvidenceCategory,
  FunctionalAreaSummary,
} from '../types.js';

const MAX_LINES_PER_FILE = 120;
const MAX_ENTRIES = 24;
const MAX_TOTAL_LINES = 1800;

interface SelectionRule {
  category: EvidenceCategory;
  reason: string;
  patterns: RegExp[];
  maxFiles: number;
  priority: number; // lower = higher priority
}

const SELECTION_RULES: SelectionRule[] = [
  {
    category: 'readme',
    reason: 'Primary repository documentation — explains purpose and usage',
    patterns: [/^README\.md$/i, /^README\.rst$/i, /^README\.txt$/i, /^README$/i],
    maxFiles: 1,
    priority: 1,
  },
  {
    category: 'manifest',
    reason: 'Package manifest — dependencies, scripts, metadata, and project identity',
    patterns: [
      /^package\.json$/,
      /^Cargo\.toml$/,
      /^pyproject\.toml$/,
      /^go\.mod$/,
      /^Gemfile$/,
      /^composer\.json$/,
      /^pubspec\.yaml$/,
      /^mix\.exs$/,
    ],
    maxFiles: 2,
    priority: 2,
  },
  {
    category: 'entrypoint',
    reason: 'Likely runtime entrypoint — reveals control flow starting point',
    patterns: [
      /^src\/index\.[tj]sx?$/,
      /^src\/main\.[tj]sx?$/,
      /^src\/cli\.[tj]sx?$/,
      /^src\/server\.[tj]sx?$/,
      /^src\/app\.[tj]sx?$/,
      /^main\.py$/,
      /^src\/main\.py$/,
      /^app\.py$/,
      /^server\.py$/,
      /^cmd\/main\.go$/,
      /^main\.go$/,
      /^src\/main\.rs$/,
      /^lib\.rs$/,
    ],
    maxFiles: 3,
    priority: 3,
  },
  {
    category: 'route-server',
    reason: 'Server/API/route definition — reveals service boundary and request handling',
    patterns: [
      /(?:^|\/)(?:routes|router|api|controllers|handlers|endpoints)\//,
      /(?:^|\/)server\.[^.]+$/,
      /(?:^|\/)app\.[^.]+$/,
      /(?:^|\/)(?:routes|router)\.[^.]+$/,
    ],
    maxFiles: 3,
    priority: 4,
  },
  {
    category: 'config',
    reason: 'Configuration file — reveals project setup and tooling decisions',
    patterns: [
      /^tsconfig\.json$/,
      /^\.eslintrc/,
      /^eslint\.config/,
      /^biome\.json$/,
      /^\.prettierrc/,
      /^Makefile$/,
      /^Taskfile\.(yml|yaml)$/,
      /^docker-compose\.(yml|yaml)$/,
      /^Dockerfile$/,
      /^\.env\.example$/,
      /^tsup\.config/,
      /^vite\.config/,
      /^webpack\.config/,
      /^next\.config/,
      /^nuxt\.config/,
    ],
    maxFiles: 3,
    priority: 5,
  },
  {
    category: 'ci-workflow',
    reason: 'CI/CD workflow — reveals build/test/deploy automation',
    patterns: [
      /^\.github\/workflows\/.+\.(yml|yaml)$/,
      /^\.gitlab-ci\.yml$/,
      /^\.circleci\/config\.yml$/,
      /^\.travis\.yml$/,
      /^Jenkinsfile$/,
      /^azure-pipelines\.yml$/,
    ],
    maxFiles: 2,
    priority: 6,
  },
  {
    category: 'ui-component',
    reason: 'UI component — reveals frontend architecture and presentation layer',
    patterns: [
      /(?:^|\/)components\/.+\.(tsx|jsx|vue|svelte)$/,
      /(?:^|\/)pages\/.+\.(tsx|jsx|vue|svelte)$/,
      /(?:^|\/)views\/.+\.(tsx|jsx|vue|svelte)$/,
    ],
    maxFiles: 2,
    priority: 7,
  },
  {
    category: 'test',
    reason: 'Test file — reveals testing patterns, coverage areas, and quality expectations',
    patterns: [
      /\.test\.[^.]+$/,
      /\.spec\.[^.]+$/,
      /(?:^|\/)tests?\/.+\.[^.]+$/,
      /(?:^|\/)__tests__\/.+\.[^.]+$/,
    ],
    maxFiles: 2,
    priority: 8,
  },
  {
    category: 'migration',
    reason: 'Migration file — reveals data model evolution and schema risks',
    patterns: [
      /(?:^|\/)migrations?\/.+/,
      /(?:^|\/)db\/migrate\/.+/,
      /(?:^|\/)alembic\/.+/,
    ],
    maxFiles: 1,
    priority: 9,
  },
  {
    category: 'deploy-script',
    reason: 'Deploy/build script — reveals release and deployment patterns',
    patterns: [
      /(?:^|\/)scripts?\/.+/,
      /(?:^|\/)deploy\/.+/,
      /(?:^|\/)infra\/.+/,
    ],
    maxFiles: 1,
    priority: 10,
  },
  {
    category: 'docs',
    reason: 'Documentation file — provides additional context about project intent',
    patterns: [
      /^CONTRIBUTING\.md$/i,
      /^ARCHITECTURE\.md$/i,
      /^SECURITY\.md$/i,
      /^docs?\/.+\.md$/i,
    ],
    maxFiles: 2,
    priority: 11,
  },
];

/**
 * Build a curated evidence pack from repository contents.
 *
 * The evidence pack is designed to give AI synthesis the highest-signal
 * repository inputs while staying within reasonable context limits.
 */
export async function buildEvidencePack(
  ctx: AnalyzerContext,
  entrypoints: string[],
  centralModules: string[],
  functionalAreas: FunctionalAreaSummary[],
): Promise<EvidencePack> {
  const entries: EvidencePackEntry[] = [];
  const selectedPaths = new Set<string>();
  let totalLines = 0;

  // Phase 1: Apply selection rules by priority
  const sortedRules = [...SELECTION_RULES].sort((a, b) => a.priority - b.priority);

  for (const rule of sortedRules) {
    if (entries.length >= MAX_ENTRIES || totalLines >= MAX_TOTAL_LINES) break;

    const candidates = ctx.fileTree.filter(f =>
      rule.patterns.some(p => p.test(f)) && !selectedPaths.has(f)
    );

    // Pick the most likely useful files (shorter paths tend to be more central)
    const sorted = candidates.sort((a, b) => a.split('/').length - b.split('/').length);

    for (const filePath of sorted.slice(0, rule.maxFiles)) {
      if (entries.length >= MAX_ENTRIES || totalLines >= MAX_TOTAL_LINES) break;

      const entry = await readEvidenceEntry(ctx, filePath, rule.category, rule.reason);
      if (entry) {
        entries.push(entry);
        selectedPaths.add(filePath);
        totalLines += entry.lineCount;
      }
    }
  }

  // Phase 2: Add explicitly detected entrypoints not yet captured
  for (const ep of entrypoints) {
    if (entries.length >= MAX_ENTRIES || totalLines >= MAX_TOTAL_LINES) break;
    if (selectedPaths.has(ep)) continue;

    const entry = await readEvidenceEntry(ctx, ep, 'entrypoint', 'Detected runtime entrypoint');
    if (entry) {
      entries.push(entry);
      selectedPaths.add(ep);
      totalLines += entry.lineCount;
    }
  }

  // Phase 3: Add central module code samples
  for (const mod of centralModules) {
    if (entries.length >= MAX_ENTRIES || totalLines >= MAX_TOTAL_LINES) break;
    if (selectedPaths.has(mod)) continue;

    const entry = await readEvidenceEntry(ctx, mod, 'code-sample', 'Central module — high edit impact');
    if (entry) {
      entries.push(entry);
      selectedPaths.add(mod);
      totalLines += entry.lineCount;
    }
  }

  // Phase 4: Add representative files from central functional areas
  const centralAreas = functionalAreas.filter(a => a.centrality === 'central');
  for (const area of centralAreas) {
    if (entries.length >= MAX_ENTRIES || totalLines >= MAX_TOTAL_LINES) break;

    for (const evidenceFile of area.evidence.slice(0, 1)) {
      if (selectedPaths.has(evidenceFile)) continue;

      const entry = await readEvidenceEntry(
        ctx, evidenceFile, 'code-sample',
        `Central area sample: ${area.name}`,
      );
      if (entry) {
        entries.push(entry);
        selectedPaths.add(evidenceFile);
        totalLines += entry.lineCount;
      }
    }
  }

  const totalTokenEstimate = Math.round(totalLines * 4.5); // rough estimate

  return {
    entries,
    totalTokenEstimate,
    curatedAt: new Date().toISOString(),
    selectionStrategy: `Rule-based curation: ${SELECTION_RULES.length} categories, max ${MAX_ENTRIES} entries, max ${MAX_TOTAL_LINES} lines. Priorities: readme > manifest > entrypoint > server > config > CI > UI > test > migration > deploy > docs. Augmented with detected entrypoints, central modules, and central functional area samples.`,
    filesPrepared: entries.length,
    chunksPrepared: entries.length,
  };
}

async function readEvidenceEntry(
  ctx: AnalyzerContext,
  filePath: string,
  category: EvidenceCategory,
  reason: string,
): Promise<EvidencePackEntry | null> {
  if (!ctx.fileExists(filePath)) return null;

  const content = await ctx.readFile(filePath);
  if (!content || content.trim().length === 0) return null;

  const lines = content.split('\n');
  const originalLineCount = lines.length;
  const truncated = originalLineCount > MAX_LINES_PER_FILE;
  const truncatedContent = truncated
    ? lines.slice(0, MAX_LINES_PER_FILE).join('\n') + '\n// ... truncated'
    : content;

  return {
    path: filePath,
    content: truncatedContent,
    reason,
    category,
    truncated,
    lineCount: Math.min(originalLineCount, MAX_LINES_PER_FILE),
  };
}

/**
 * Generate a human-readable summary of the evidence pack for reports.
 */
export function summarizeEvidencePack(pack: EvidencePack): string {
  const byCategory = new Map<string, EvidencePackEntry[]>();
  for (const entry of pack.entries) {
    const existing = byCategory.get(entry.category) ?? [];
    existing.push(entry);
    byCategory.set(entry.category, existing);
  }

  const lines: string[] = [];
  lines.push(`${pack.entries.length} files curated across ${byCategory.size} categories.`);
  lines.push(`Estimated context: ~${pack.totalTokenEstimate.toLocaleString()} tokens.`);
  lines.push('');

  for (const [category, catEntries] of byCategory) {
    const paths = catEntries.map(e => `\`${e.path}\`${e.truncated ? ' (truncated)' : ''}`);
    lines.push(`- **${category}**: ${paths.join(', ')}`);
  }

  return lines.join('\n');
}

import type {
  AgentEditStrategy,
  AnalyzerContext,
  BuildSystemInfo,
  CategorizedMaintainerNote,
  ChangeImpact,
  Confidence,
  DirectoryRole,
  DocInfo,
  Finding,
  FunctionalAreaSummary,
  LanguageInfo,
  LintingInfo,
  PackageManagerInfo,
  ProjectPurposeSynthesis,
  RepositoryKind,
  RepositoryKindCandidate,
  RepositoryUnderstanding,
  TestSystemInfo,
  CautionArea,
  CIInfo,
} from '../types.js';

interface ProjectPurposeInput {
  repoName: string;
  description: Finding<string> | null;
  docs: DocInfo[];
  hasCi: boolean;
  languages: LanguageInfo[];
  primaryLanguage: LanguageInfo | null;
  packageManagers: PackageManagerInfo[];
  buildSystems: BuildSystemInfo[];
  testSystems: TestSystemInfo[];
  linting: LintingInfo[];
  directoryRoles: DirectoryRole[];
  cautionAreas: CautionArea[];
  ci: CIInfo[];
}

interface PackageManifestSummary {
  source: string;
  name?: string;
  description?: string;
  main?: string;
  module?: string;
  binEntries: string[];
  scripts: Record<string, string>;
  dependencies: string[];
  devDependencies: string[];
  keywords: string[];
}

interface ReadmeSummary {
  source: string;
  text: string;
}

interface EntrypointSignal {
  path: string;
  basis: 'observed' | 'inferred';
  source: string;
  note: string;
}

interface AreaDefinition {
  name: string;
  role: string;
  centrality: 'central' | 'supporting' | 'peripheral';
  patterns: RegExp[];
}

const BACKEND_DEPENDENCIES = ['express', 'fastify', 'koa', '@hapi/hapi', 'nestjs', 'flask', 'django', 'gin-gonic', 'actix-web'];
const FRONTEND_DEPENDENCIES = ['react', 'next', 'vue', 'nuxt', 'svelte', '@angular/core', 'solid-js', 'preact'];
const CLI_DEPENDENCIES = ['commander', 'yargs', 'oclif', 'caporal', 'click', 'typer', 'clap', 'cobra'];
const TEMPLATE_KEYWORDS = ['template', 'starter', 'boilerplate', 'scaffold', 'create-', 'generator'];
const DOCS_KEYWORDS = ['docs', 'documentation', 'reference', 'guide', 'handbook', 'wiki'];

const ENTRYPOINT_CANDIDATES = [
  'src/index.ts',
  'src/index.js',
  'src/main.ts',
  'src/main.js',
  'src/server.ts',
  'src/server.js',
  'src/app.ts',
  'src/app.js',
  'src/cli.ts',
  'src/cli.js',
  'main.py',
  'src/main.py',
  'server.py',
  'app.py',
  'cmd/main.go',
  'main.go',
  'src/main.rs',
  'src/lib.rs',
];

const AREA_DEFINITIONS: AreaDefinition[] = [
  {
    name: 'Core Runtime',
    role: 'Primary application or library logic implemented under source directories.',
    centrality: 'central',
    patterns: [/^src\//, /^lib\//, /^app\//],
  },
  {
    name: 'Service or API Boundary',
    role: 'HTTP/server-facing surface where requests are accepted or routed.',
    centrality: 'central',
    patterns: [/(^|\/)(server|api|routes|controllers|handlers|middleware)\//, /(^|\/)(server|api|routes)\.[^.]+$/],
  },
  {
    name: 'UI Surface',
    role: 'Frontend or view layer, usually responsible for presentation rather than backend control flow.',
    centrality: 'supporting',
    patterns: [/(^|\/)(components|pages|views)\//, /^public\//, /^static\//],
  },
  {
    name: 'Data and Migration Layer',
    role: 'Schema, migration, or persistence paths that can carry higher change risk.',
    centrality: 'supporting',
    patterns: [/(^|\/)(migrations|db|database|schemas|models)\//, /migration/i],
  },
  {
    name: 'Verification Harness',
    role: 'Automated tests and fixtures validating behavior and guardrails.',
    centrality: 'supporting',
    patterns: [/(^|\/)(tests|test|spec|__tests__)\//, /(^|\/)test[^/]*\.[^.]+$/, /(^|\/).*\.test\.[^.]+$/],
  },
  {
    name: 'Automation and Build Workflows',
    role: 'Scripts and workflow automation for build, lint, test, and developer tasks.',
    centrality: 'supporting',
    patterns: [/^scripts\//, /^tools\//, /^Makefile$/, /^Taskfile\.(yml|yaml)$/],
  },
  {
    name: 'CI and Collaboration Signals',
    role: 'Contributor workflow and CI configuration affecting review and merge confidence.',
    centrality: 'peripheral',
    patterns: [/^\.github\//, /^CONTRIBUTING\.md$/i, /^CODEOWNERS$/i],
  },
  {
    name: 'Release and Distribution Signals',
    role: 'Versioning and release process indicators.',
    centrality: 'peripheral',
    patterns: [/^CHANGELOG\.md$/i, /^release\//, /(^|\/)deploy\//, /^Dockerfile$/],
  },
  {
    name: 'AI Provider Layer',
    role: 'AI/LLM integration surface with API key handling and provider abstraction.',
    centrality: 'supporting',
    patterns: [/(^|\/)(ai|llm|providers?|models?)\//],
  },
];

export async function synthesizeRepositoryUnderstanding(
  ctx: AnalyzerContext,
  input: ProjectPurposeInput,
): Promise<RepositoryUnderstanding | null> {
  const observedSignals: string[] = [];
  const synthesizedSignals: string[] = [];
  const uncertaintyNotes: string[] = [];
  const evidence = new Set<string>();

  const manifest = await readPackageManifestSummary(ctx);
  const readme = await readReadmeSummary(ctx);
  const functionalAreas = detectFunctionalAreas(ctx, input.directoryRoles);
  const entrypoints = detectLikelyEntrypoints(ctx, manifest);

  if (input.description) {
    evidence.add(input.description.source);
    if (input.description.confidence === 'high') {
      observedSignals.push(`Description states: "${input.description.value}".`);
    } else {
      synthesizedSignals.push(`Description is lower-confidence and likely means: "${input.description.value}".`);
    }
  }

  if (readme) {
    evidence.add(readme.source);
    observedSignals.push(`README opening description: "${readme.text}".`);
  }

  if (manifest) {
    evidence.add(manifest.source);
    if (manifest.main) observedSignals.push(`Manifest main entry: "${manifest.main}".`);
    if (manifest.binEntries.length > 0) observedSignals.push('Manifest includes CLI bin entrypoints.');
    if (Object.keys(manifest.scripts).length > 0) {
      const scriptNames = Object.keys(manifest.scripts).slice(0, 4).join(', ');
      observedSignals.push(`Manifest scripts include: ${scriptNames}.`);
    }
    if (manifest.keywords.length > 0) {
      observedSignals.push(`Package keywords: ${manifest.keywords.slice(0, 6).join(', ')}.`);
    }
  }

  if (input.primaryLanguage) {
    observedSignals.push(
      `Primary language is ${input.primaryLanguage.name} (${input.primaryLanguage.percentage}% of scanned files).`
    );
  } else if (input.languages.length > 0) {
    observedSignals.push(`Detected languages include ${input.languages.slice(0, 3).map(lang => lang.name).join(', ')}.`);
  }

  if (input.testSystems.length > 0) {
    observedSignals.push(`Test framework evidence: ${input.testSystems.map(system => system.framework).join(', ')}.`);
  }
  if (input.linting.length > 0) {
    observedSignals.push(`Lint/format tools detected: ${input.linting.map(tool => tool.tool).join(', ')}.`);
  }
  if (input.buildSystems.length > 0) {
    observedSignals.push(`Build system signals: ${input.buildSystems.map(system => system.name).join(', ')}.`);
  }
  if (input.docs.some(doc => doc.type === 'contributing')) {
    observedSignals.push('Contributor guidance file detected.');
    evidence.add('CONTRIBUTING.md');
  }
  if (input.hasCi || ctx.fileTree.some(file => file.startsWith('.github/workflows/'))) {
    observedSignals.push('CI workflow configuration detected.');
    for (const file of ctx.fileTree.filter(path => path.startsWith('.github/workflows/')).slice(0, 3)) {
      evidence.add(file);
    }
  }

  for (const area of functionalAreas) {
    for (const areaEvidence of area.evidence.slice(0, 3)) {
      evidence.add(areaEvidence);
    }
  }

  for (const signal of entrypoints.slice(0, 4)) {
    evidence.add(signal.source);
  }

  // Scored kind classification with candidates
  const kindResult = classifyRepositoryKindWithCandidates({
    repoName: input.repoName,
    description: input.description?.value ?? '',
    readme: readme?.text ?? '',
    manifest,
    fileTree: ctx.fileTree,
    functionalAreas,
  });

  synthesizedSignals.push(...kindResult.reasons);
  if (kindResult.nearTieDetected && kindResult.nearTieNote) {
    uncertaintyNotes.push(kindResult.nearTieNote);
  }
  if (kindResult.runtimeShape !== 'minimal or unresolved' && kindResult.kind !== 'service' && kindResult.kind !== 'product') {
    synthesizedSignals.push(`Runtime shape detected as ${kindResult.runtimeShape}, but repository kind is classified as ${kindResult.kind}.`);
  }

  const architecturalConfidence = inferArchitecturalConfidence({
    observedSignalCount: observedSignals.length,
    synthesizedSignalCount: synthesizedSignals.length,
    functionalAreaCount: functionalAreas.length,
    entrypointCount: entrypoints.length,
    hasHighConfidenceDescription: input.description?.confidence === 'high',
    repositoryKind: kindResult.kind,
    nearTieDetected: kindResult.nearTieDetected,
  });

  if (entrypoints.length === 0) {
    uncertaintyNotes.push('No clear runtime entrypoint was detected from manifests or canonical file names.');
  }
  if (functionalAreas.length < 2) {
    uncertaintyNotes.push('Functional area coverage is thin; architecture interpretation should be treated as partial.');
  }
  if (architecturalConfidence !== 'high') {
    uncertaintyNotes.push('Architecture briefing is synthesized from partial repository signals and should be maintainer-verified.');
  }

  const repositoryRole = describeRepositoryRole(kindResult.kind);
  const repositoryPurpose = composeRepositoryPurpose({
    kind: kindResult.kind,
    role: repositoryRole,
    readme,
    description: input.description?.value ?? null,
    primaryLanguage: input.primaryLanguage?.name ?? null,
    functionalAreas,
    entrypoints,
    mentionsAnalyzerTerms: /analys|analyz|scanner|agent/.test(`${input.description?.value ?? ''} ${readme?.text ?? ''}`.toLowerCase()),
    architecturalConfidence,
  });

  const codebaseExplanation = composeCodebaseExplanation({
    kind: kindResult.kind,
    functionalAreas,
    entrypoints,
    docs: input.docs,
    hasCi: input.hasCi,
    hasMigrations: functionalAreas.some(area => area.name === 'Data and Migration Layer'),
    architecturalConfidence,
  });

  const majorFunctionalAreas = functionalAreas
    .filter(area => area.centrality !== 'peripheral')
    .slice(0, 6)
    .map(area => area.name);

  const likelyEntrypoints = entrypoints.map(signal => signal.path).slice(0, 6);
  const centralModules = [
    ...new Set([
      ...entrypoints.map(signal => signal.path),
      ...functionalAreas.filter(area => area.centrality === 'central').flatMap(area => area.evidence.slice(0, 2)),
    ]),
  ].slice(0, 8);

  // Static change impact map
  const changeImpactMap = buildStaticChangeImpactMap(ctx, functionalAreas, input);

  // Static agent edit strategies
  const agentEditStrategies = buildStaticEditStrategies(ctx, kindResult.kind, functionalAreas, input);

  // Static maintainer review questions
  const maintainerReviewQuestions = buildMaintainerReviewQuestions(kindResult, architecturalConfidence, input);

  if (!repositoryPurpose || !codebaseExplanation) return null;

  return {
    repositoryPurpose,
    repositoryRole,
    repositoryKind: kindResult.kind,
    repositoryKindCandidates: kindResult.candidates,
    runtimeShape: kindResult.runtimeShape,
    whyThisRepoLikelyExists: `The repository likely exists to serve this role: ${repositoryRole}`,
    changeImpactMap,
    agentEditStrategies,
    riskAreas: [],
    contradictions: [],
    structuredContradictions: [],
    maintainerConfirmations: [],
    categorizedNotes: buildCategorizedNotes(kindResult, architecturalConfidence),
    reviewNotes: [],
    maintainerReviewQuestions,
    codebaseExplanation,
    majorFunctionalAreas,
    likelyEntrypoints,
    centralModules,
    importantSupportingModules: [],
    architecturalConfidence,
    evidence: [...evidence].slice(0, 16),
    evidenceReferences: [],
    evidenceByConclusion: [],
    uncertaintyNotes: unique(uncertaintyNotes),
    observedSignals: unique(observedSignals).slice(0, 10),
    synthesizedSignals: unique(synthesizedSignals).slice(0, 10),
    functionalAreas,
    synthesisSource: 'static',
    sectionConfidence: {
      repositoryIdentity: architecturalConfidence,
      codebaseStructure: architecturalConfidence,
      editRiskWorkflow: architecturalConfidence,
      review: architecturalConfidence,
      finalSynthesis: architecturalConfidence,
    },
    sectionSourceModes: {
      repositoryIdentity: 'static',
      codebaseStructure: 'static',
      editRiskWorkflow: 'static',
      review: 'static',
      finalSynthesis: 'static',
    },
    fileCoverageSummary: {
      repositoryScale: 'small',
      filesInventoried: ctx.fileTree.length,
      meaningfulFiles: 0,
      totalMeaningfulLines: 0,
      filesSelectedForDeepReading: 0,
      filesFullyRead: 0,
      filesPartiallyRead: 0,
      filesSummarized: 0,
      filesExcluded: 0,
      filesDeliveredToAI: 0,
      chunksPrepared: 0,
      chunksDeliveredToAI: 0,
      fullReadFeasible: true,
      strategySummary: 'Repository inventory was not yet attached when the static understanding object was first synthesized.',
      excluded: [],
      uncoveredHighImportanceFiles: [],
    },
    filesActuallyRead: [],
    chunksActuallyRead: [],
    aiKeyInsights: [],
    aiArchitecturalObservations: [],
    aiRiskAreas: [],
    aiUncertaintyNotes: [],
    aiSynthesisNotes: [],
  };
}

export async function synthesizeProjectPurpose(
  ctx: AnalyzerContext,
  input: ProjectPurposeInput,
): Promise<ProjectPurposeSynthesis | null> {
  const understanding = await synthesizeRepositoryUnderstanding(ctx, input);
  return toProjectPurpose(understanding);
}

export function toProjectPurpose(understanding: RepositoryUnderstanding | null): ProjectPurposeSynthesis | null {
  if (!understanding) return null;
  return {
    summary: understanding.repositoryPurpose,
    confidence: understanding.architecturalConfidence,
    observedSignals: understanding.observedSignals.slice(0, 8),
    inferredSignals: understanding.synthesizedSignals.slice(0, 8),
    evidence: understanding.evidence.slice(0, 12),
    uncertaintyNote: understanding.uncertaintyNotes[0],
  };
}

// ============================================================
// Evidence reading helpers
// ============================================================

async function readPackageManifestSummary(ctx: AnalyzerContext): Promise<PackageManifestSummary | null> {
  if (!ctx.fileExists('package.json')) return null;

  const content = await ctx.readFile('package.json');
  if (!content) return null;

  try {
    const parsed = JSON.parse(content) as {
      name?: string;
      description?: string;
      main?: string;
      module?: string;
      bin?: string | Record<string, string>;
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      keywords?: string[];
    };

    const binEntries =
      typeof parsed.bin === 'string'
        ? [parsed.bin]
        : parsed.bin && typeof parsed.bin === 'object'
          ? Object.values(parsed.bin).filter((value): value is string => typeof value === 'string')
          : [];

    return {
      source: 'package.json',
      name: parsed.name,
      description: parsed.description,
      main: parsed.main,
      module: parsed.module,
      binEntries,
      scripts: parsed.scripts ?? {},
      dependencies: Object.keys(parsed.dependencies ?? {}),
      devDependencies: Object.keys(parsed.devDependencies ?? {}),
      keywords: (parsed.keywords ?? []).filter(keyword => typeof keyword === 'string'),
    };
  } catch {
    return null;
  }
}

async function readReadmeSummary(ctx: AnalyzerContext): Promise<ReadmeSummary | null> {
  const candidates = ['README.md', 'README.rst', 'README.txt', 'README'];
  for (const candidate of candidates) {
    if (!ctx.fileExists(candidate)) continue;
    const content = await ctx.readFile(candidate);
    if (!content) continue;
    const paragraph = extractFirstParagraph(content);
    if (!paragraph) continue;
    return { source: candidate, text: paragraph };
  }
  return null;
}

function extractFirstParagraph(content: string): string | null {
  const lines = content
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

  const paragraph: string[] = [];
  let seenHeading = false;
  for (const line of lines) {
    if (!seenHeading && line.startsWith('#')) {
      seenHeading = true;
      continue;
    }
    if (/^[=-]+$/.test(line) || line.startsWith('```') || line.startsWith('<img') || line.startsWith('![')) continue;
    if (line.startsWith('##')) break;
    paragraph.push(line);
    if (paragraph.join(' ').length >= 220) break;
  }

  const text = paragraph.join(' ').trim();
  if (text.length < 24) return null;
  return normalizeSentence(text, 220);
}

// ============================================================
// Entrypoint detection
// ============================================================

function detectLikelyEntrypoints(ctx: AnalyzerContext, manifest: PackageManifestSummary | null): EntrypointSignal[] {
  const signals: EntrypointSignal[] = [];

  if (manifest?.main) {
    const candidate = mapDistEntrypointToSource(ctx, manifest.main);
    signals.push({
      path: candidate ?? manifest.main,
      basis: candidate ? 'inferred' : 'observed',
      source: manifest.source,
      note: 'Derived from package main field',
    });
  }

  if (manifest?.module) {
    const candidate = mapDistEntrypointToSource(ctx, manifest.module);
    signals.push({
      path: candidate ?? manifest.module,
      basis: candidate ? 'inferred' : 'observed',
      source: manifest.source,
      note: 'Derived from package module field',
    });
  }

  for (const binEntry of manifest?.binEntries ?? []) {
    signals.push({
      path: binEntry,
      basis: ctx.fileExists(binEntry) ? 'observed' : 'inferred',
      source: manifest?.source ?? 'package manifest',
      note: 'Derived from package bin field',
    });
  }

  for (const script of Object.values(manifest?.scripts ?? {})) {
    const fromScript = extractScriptEntrypoint(script);
    if (!fromScript) continue;
    signals.push({
      path: fromScript,
      basis: ctx.fileExists(fromScript) ? 'observed' : 'inferred',
      source: manifest?.source ?? 'package scripts',
      note: 'Derived from script command',
    });
  }

  for (const candidate of ENTRYPOINT_CANDIDATES) {
    if (!ctx.fileExists(candidate)) continue;
    signals.push({
      path: candidate,
      basis: 'observed',
      source: candidate,
      note: 'Canonical entrypoint filename',
    });
  }

  const binFiles = ctx.fileTree.filter(file => file.startsWith('bin/')).slice(0, 2);
  for (const file of binFiles) {
    signals.push({
      path: file,
      basis: 'observed',
      source: file,
      note: 'Executable directory candidate',
    });
  }

  const deduped = dedupeEntrypoints(signals);
  return deduped.sort((a, b) => {
    if (a.basis !== b.basis) return a.basis === 'observed' ? -1 : 1;
    return a.path.localeCompare(b.path);
  });
}

function extractScriptEntrypoint(script: string): string | null {
  const match = script.match(/\b(?:node|tsx|ts-node|bun|deno|python|python3)\s+([./\w-]+\.(?:[cm]?js|tsx?|py|mjs))/);
  return match?.[1] ?? null;
}

function mapDistEntrypointToSource(ctx: AnalyzerContext, entrypoint: string): string | null {
  if (ctx.fileExists(entrypoint)) return null;
  const mapped = entrypoint
    .replace(/^dist\//, 'src/')
    .replace(/\.m?js$/, '.ts');
  if (mapped !== entrypoint && ctx.fileExists(mapped)) {
    return mapped;
  }
  return null;
}

function dedupeEntrypoints(values: EntrypointSignal[]): EntrypointSignal[] {
  const seen = new Set<string>();
  const result: EntrypointSignal[] = [];
  for (const value of values) {
    const key = value.path.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

// ============================================================
// Functional area detection
// ============================================================

function detectFunctionalAreas(ctx: AnalyzerContext, directoryRoles: DirectoryRole[]): FunctionalAreaSummary[] {
  const areas: FunctionalAreaSummary[] = [];

  for (const definition of AREA_DEFINITIONS) {
    const areaEvidence = ctx.fileTree.filter(file => definition.patterns.some(pattern => pattern.test(file))).slice(0, 6);
    if (areaEvidence.length === 0) continue;

    const confidence: Confidence = areaEvidence.length >= 2 ? 'high' : 'medium';
    areas.push({
      name: definition.name,
      role: definition.role,
      evidence: areaEvidence,
      centrality: definition.centrality,
      confidence,
    });
  }

  for (const role of directoryRoles.filter(item => item.important)) {
    if (areas.some(area => area.evidence.some(file => file.startsWith(`${role.path}/`)) || area.name.toLowerCase().includes(role.path.toLowerCase()))) {
      continue;
    }

    const areaEvidence = ctx.fileTree.filter(file => file.startsWith(`${role.path}/`)).slice(0, 3);
    if (areaEvidence.length === 0) continue;
    areas.push({
      name: `Directory Focus: ${role.path}`,
      role: role.role,
      evidence: areaEvidence,
      centrality: 'supporting',
      confidence: role.confidence,
    });
  }

  return areas.sort((a, b) => centralityScore(a.centrality) - centralityScore(b.centrality));
}

function centralityScore(value: 'central' | 'supporting' | 'peripheral'): number {
  switch (value) {
    case 'central': return 0;
    case 'supporting': return 1;
    case 'peripheral': return 2;
  }
}

// ============================================================
// Scored Repository Kind Classification
// ============================================================

interface KindClassificationResult {
  kind: RepositoryKind;
  candidates: RepositoryKindCandidate[];
  reasons: string[];
  runtimeShape: string;
  nearTieDetected: boolean;
  nearTieNote: string | null;
}

function classifyRepositoryKindWithCandidates(input: {
  repoName: string;
  description: string;
  readme: string;
  manifest: PackageManifestSummary | null;
  fileTree: string[];
  functionalAreas: FunctionalAreaSummary[];
}): KindClassificationResult {
  const text = `${input.repoName} ${input.description} ${input.readme}`.toLowerCase();
  const deps = [
    ...(input.manifest?.dependencies ?? []),
    ...(input.manifest?.devDependencies ?? []),
  ].map(dep => dep.toLowerCase());
  const keywords = (input.manifest?.keywords ?? []).map(k => k.toLowerCase());

  const candidates: RepositoryKindCandidate[] = [];

  // ── Detect runtime shape (independent from kind) ──
  const runtimeShape = detectRuntimeShape(input, deps);

  // ── Detect explicit purpose signals (high-weight identity language) ──
  const NEAR_TIE_THRESHOLD = 0.15;

  const hasAnalyzerStructure =
    input.fileTree.some(file => file.startsWith('src/analyzers/')) &&
    input.fileTree.some(file => file.startsWith('src/generators/'));

  // Explicit purpose signals from README/description identity language
  const explicitFixtureSignals = countKeywordHits(text, ['fixture', 'test target', 'test harness', 'used for testing', 'for analyzer testing', 'for analysis testing', 'analysis target', 'exercise analysis']);
  const explicitExampleSignals = countKeywordHits(text, ['example', 'demo', 'sample project', 'sample app', 'quickstart', 'getting started']);
  const explicitStarterSignals = countKeywordHits(text, ['template', 'starter', 'boilerplate', 'scaffold', 'create-']);

  // Fixture / test-harness — now with stronger purpose signal weighting
  const fixtureKeywordHits = countKeywordHits(text, ['fixture', 'sample', 'example', 'demo', 'test target', 'harness']);
  const testIntentHits = countKeywordHits(text, ['for testing', 'used for testing', 'validation', 'analysis']);
  const hasFixtureDirectory = input.fileTree.some(file => file.startsWith('fixtures/'));
  // Explicit fixture language gets 3x weight
  const fixtureScore = fixtureKeywordHits + testIntentHits + (hasFixtureDirectory ? 1 : 0) + (explicitFixtureSignals * 2);
  const fixtureReasons: string[] = [];
  if (fixtureKeywordHits > 0) fixtureReasons.push('Fixture/example keywords found in repo metadata.');
  if (testIntentHits > 0) fixtureReasons.push('Testing/validation intent language detected.');
  if (hasFixtureDirectory) fixtureReasons.push('fixtures/ directory present.');
  if (explicitFixtureSignals > 0) fixtureReasons.push(`Strong explicit fixture/test-target identity language (${explicitFixtureSignals} signals).`);

  // Breadth-of-signals detection: repos intentionally broad for testing
  const hasBackend = input.functionalAreas.some(area => area.name === 'Service or API Boundary');
  const hasFrontend = input.functionalAreas.some(area => area.name === 'UI Surface');
  const hasTests = input.functionalAreas.some(area => area.name === 'Verification Harness');
  const hasMigrations = input.functionalAreas.some(area => area.name === 'Data and Migration Layer');
  const hasCi = input.functionalAreas.some(area => area.name === 'CI and Collaboration Signals');
  const signalBreadth = [hasBackend, hasFrontend, hasTests, hasMigrations, hasCi].filter(Boolean).length;
  const hasRealisticAppForTesting = signalBreadth >= 4 && fixtureScore >= 2;
  if (hasRealisticAppForTesting) {
    fixtureReasons.push('Breadth-of-signals pattern: repository covers backend, frontend, tests, migrations, and CI — consistent with intentional signal diversity for testing.');
  }

  const hasStrongTestHarness = input.functionalAreas.some(area => area.name === 'Verification Harness');
  if (fixtureScore > 0 || hasRealisticAppForTesting) {
    const effectiveFixtureScore = hasRealisticAppForTesting
      ? Math.max(fixtureScore, 4) // Ensure realistic-app-for-testing gets a high floor
      : fixtureScore;
    candidates.push({
      kind: hasStrongTestHarness ? 'test-harness' : 'fixture',
      score: Math.min(effectiveFixtureScore / 5, 1.0),
      reasoning: fixtureReasons.length > 0 ? fixtureReasons : ['Weak fixture signals detected.'],
    });
  }

  // Example
  const exampleHits = countKeywordHits(text, ['example', 'demo', 'sample', 'quickstart', 'getting started']);
  if (exampleHits > 0 && fixtureScore < 3) {
    candidates.push({
      kind: 'example',
      score: Math.min(exampleHits / 4, 0.8),
      reasoning: ['Example/demo language in repository metadata.'],
    });
  }

  // Demo app
  const demoHits = countKeywordHits(text, ['demo app', 'demo application', 'showcase', 'proof of concept', 'poc']);
  if (demoHits > 0) {
    candidates.push({
      kind: 'demo-app',
      score: Math.min(demoHits / 3, 0.7),
      reasoning: ['Demo/showcase language detected.'],
    });
  }

  // Tooling
  const toolingReasons: string[] = [];
  let toolingScore = 0;
  if (hasAnalyzerStructure) { toolingScore += 3; toolingReasons.push('Analyzer + generator source layout detected.'); }
  if (countKeywordHits(text, ['tool', 'utility', 'cli tool', 'developer tool', 'analyzer']) > 0) {
    toolingScore += 1; toolingReasons.push('Tooling keywords in metadata.');
  }
  if (toolingScore > 0) {
    candidates.push({
      kind: 'tooling',
      score: Math.min(toolingScore / 4, 1.0),
      reasoning: toolingReasons,
    });
  }

  // Service
  const serviceReasons: string[] = [];
  let serviceScore = 0;
  if (input.functionalAreas.some(area => area.name === 'Service or API Boundary')) {
    serviceScore += 2; serviceReasons.push('Service/API boundary files detected.');
  }
  if (deps.some(dep => BACKEND_DEPENDENCIES.includes(dep))) {
    serviceScore += 1; serviceReasons.push('Backend framework dependency present.');
  }
  if (input.fileTree.some(f => /(?:^|\/)(?:routes|controllers|handlers)\//.test(f))) {
    serviceScore += 1; serviceReasons.push('Route/controller/handler directory structure.');
  }
  if (serviceScore > 0) {
    candidates.push({
      kind: 'service',
      score: Math.min(serviceScore / 4, 1.0),
      reasoning: serviceReasons,
    });
  }

  // Product (frontend + backend)
  const frontendScore = (input.functionalAreas.some(area => area.name === 'UI Surface') ? 2 : 0) +
    (deps.some(dep => FRONTEND_DEPENDENCIES.includes(dep)) ? 1 : 0);
  if (serviceScore >= 2 && frontendScore >= 2) {
    candidates.push({
      kind: 'product',
      score: Math.min((serviceScore + frontendScore) / 8, 1.0),
      reasoning: ['Both service/API and UI surfaces detected — full-stack application.'],
    });
  } else if (frontendScore >= 2) {
    candidates.push({
      kind: 'product',
      score: Math.min(frontendScore / 4, 0.8),
      reasoning: ['Frontend framework and UI directory structure detected.'],
    });
  }

  // CLI
  const cliReasons: string[] = [];
  let cliScore = 0;
  if ((input.manifest?.binEntries.length ?? 0) > 0) {
    cliScore += 2; cliReasons.push('CLI bin entries in package manifest.');
  }
  if (deps.some(dep => CLI_DEPENDENCIES.includes(dep))) {
    cliScore += 1; cliReasons.push('CLI framework dependency detected.');
  }
  if (input.fileTree.some(f => /(?:^|\/)cli\.[^.]+$/.test(f))) {
    cliScore += 1; cliReasons.push('CLI source file detected.');
  }
  if (cliScore > 0) {
    candidates.push({
      kind: 'cli',
      score: Math.min(cliScore / 4, 1.0),
      reasoning: cliReasons,
    });
  }

  // Library
  const libraryReasons: string[] = [];
  let libraryScore = 0;
  if (input.functionalAreas.some(area => area.name === 'Core Runtime') && serviceScore < 2 && frontendScore < 2) {
    libraryScore += 2; libraryReasons.push('Core source modules without strong service/frontend signals.');
  }
  if (input.manifest?.main || input.manifest?.module) {
    libraryScore += 1; libraryReasons.push('Package exports configured (main/module fields).');
  }
  if (keywords.some(k => k.includes('library') || k.includes('sdk') || k.includes('package'))) {
    libraryScore += 1; libraryReasons.push('Library/SDK keywords in package metadata.');
  }
  if (libraryScore > 0) {
    candidates.push({
      kind: 'library',
      score: Math.min(libraryScore / 4, 1.0),
      reasoning: libraryReasons,
    });
  }

  // Starter / template
  const templateHits = countKeywordHits(text, TEMPLATE_KEYWORDS) + countKeywordHits(keywords.join(' '), TEMPLATE_KEYWORDS);
  if (templateHits > 0) {
    candidates.push({
      kind: 'starter-template',
      score: Math.min(templateHits / 3, 0.8),
      reasoning: ['Template/starter/boilerplate keywords detected.'],
    });
  }

  // Docs / reference
  const docsHits = countKeywordHits(text, DOCS_KEYWORDS);
  const hasDocsDir = input.fileTree.some(f => f.startsWith('docs/'));
  const markdownRatio = input.fileTree.filter(f => f.endsWith('.md')).length / Math.max(input.fileTree.length, 1);
  if (docsHits > 0 || (hasDocsDir && markdownRatio > 0.4)) {
    const docScore = docsHits + (hasDocsDir ? 1 : 0) + (markdownRatio > 0.4 ? 1 : 0);
    candidates.push({
      kind: 'docs-reference',
      score: Math.min(docScore / 4, 0.8),
      reasoning: ['Documentation/reference keywords or structure detected.'],
    });
  }

  // Internal tool
  if (countKeywordHits(text, ['internal', 'private', 'internal tool']) > 0) {
    candidates.push({
      kind: 'internal-tool',
      score: 0.3,
      reasoning: ['Internal tool keywords detected — weak signal.'],
    });
  }

  // Sort candidates by score descending
  candidates.sort((a, b) => b.score - a.score);

  // ── Near-tie detection ──
  let nearTieDetected = false;
  let nearTieNote: string | null = null;

  if (candidates.length >= 2) {
    const top = candidates[0];
    const runnerUp = candidates[1];
    if (top.score - runnerUp.score < NEAR_TIE_THRESHOLD) {
      nearTieDetected = true;
      nearTieNote = `Kind classification is ambiguous between ${top.kind} (${top.score.toFixed(2)}) and ${runnerUp.kind} (${runnerUp.score.toFixed(2)}); the gap is below the ${NEAR_TIE_THRESHOLD} threshold. Maintainer review recommended.`;
    }
  }

  // Select winner — handle empty set
  if (candidates.length === 0) {
    candidates.push({
      kind: 'unknown',
      score: 0,
      reasoning: ['No strong signals for any repository kind.'],
    });
    return {
      kind: 'unknown',
      candidates,
      reasons: ['Signals are too weak for a specific runtime role classification.'],
      runtimeShape,
      nearTieDetected: false,
      nearTieNote: null,
    };
  }

  const winner = candidates[0];

  // Add rejection notes and near-tie markers to non-winners
  for (let i = 1; i < candidates.length; i++) {
    const c = candidates[i];
    if (winner.score - c.score < NEAR_TIE_THRESHOLD) {
      c.nearTie = true;
      c.rejectionNote = `Near-tie runner-up (score ${c.score.toFixed(2)} vs winner ${winner.score.toFixed(2)}). Maintainer should verify classification.`;
    } else {
      c.rejectionNote = `Lower confidence (score ${c.score.toFixed(2)} vs winner ${winner.score.toFixed(2)}).`;
    }
  }

  // ── Purpose-over-runtime-shape override ──
  // If explicit purpose signals (fixture, example, etc.) are strong,
  // they should dominate even when runtime shape suggests service/product.
  const hasExplicitPurposeSignals = explicitFixtureSignals >= 2 || explicitExampleSignals >= 2 || explicitStarterSignals >= 2 || hasRealisticAppForTesting;

  if (hasExplicitPurposeSignals) {
    // Check if a purpose-driven kind exists in candidates
    const purposeKinds: RepositoryKind[] = ['fixture', 'test-harness', 'example', 'demo-app', 'starter-template'];
    const purposeCandidate = candidates.find(c => purposeKinds.includes(c.kind));
    const runtimeCandidate = candidates.find(c => c.kind === 'service' || c.kind === 'product');

    if (purposeCandidate && runtimeCandidate && purposeCandidate !== winner) {
      // Purpose signal should override runtime shape
      const overrideNote = `Explicit purpose signals (${purposeCandidate.kind}) override runtime shape detection (${runtimeCandidate.kind}).`;
      purposeCandidate.reasoning = [...purposeCandidate.reasoning, overrideNote];
      const buildReasons = [...purposeCandidate.reasoning];
      return {
        kind: purposeCandidate.kind,
        candidates,
        reasons: buildReasons,
        runtimeShape,
        nearTieDetected,
        nearTieNote,
      };
    }
  }

  // Legacy override: fixture detection with strong signals should win over analyzer structure
  if (fixtureScore >= 3 && !hasAnalyzerStructure) {
    const fixtureCandidate = candidates.find(c => c.kind === 'fixture' || c.kind === 'test-harness');
    if (fixtureCandidate) {
      return {
        kind: fixtureCandidate.kind,
        candidates,
        reasons: fixtureCandidate.reasoning,
        runtimeShape,
        nearTieDetected,
        nearTieNote,
      };
    }
  }

  return {
    kind: winner.kind,
    candidates,
    reasons: winner.reasoning,
    runtimeShape,
    nearTieDetected,
    nearTieNote,
  };
}

/**
 * Detect the runtime architecture shape of the repository (independent from kind).
 * A fixture can have a service-like runtime shape and still be a fixture in kind.
 */
function detectRuntimeShape(
  input: {
    fileTree: string[];
    functionalAreas: FunctionalAreaSummary[];
    manifest: PackageManifestSummary | null;
  },
  deps: string[],
): string {
  const parts: string[] = [];
  const hasBackend = input.functionalAreas.some(a => a.name === 'Service or API Boundary') ||
    deps.some(d => BACKEND_DEPENDENCIES.includes(d));
  const hasFrontend = input.functionalAreas.some(a => a.name === 'UI Surface') ||
    deps.some(d => FRONTEND_DEPENDENCIES.includes(d));
  const hasCli = (input.manifest?.binEntries.length ?? 0) > 0 ||
    deps.some(d => CLI_DEPENDENCIES.includes(d));
  const hasMigrations = input.functionalAreas.some(a => a.name === 'Data and Migration Layer');
  const hasTests = input.functionalAreas.some(a => a.name === 'Verification Harness');

  if (hasBackend && hasFrontend) parts.push('full-stack application');
  else if (hasBackend) parts.push('backend service');
  else if (hasFrontend) parts.push('frontend application');
  if (hasCli) parts.push('CLI');
  if (hasMigrations) parts.push('with data/migration layer');
  if (hasTests) parts.push('with test harness');

  if (parts.length === 0) {
    if (input.functionalAreas.some(a => a.name === 'Core Runtime'))
      return 'library-style module';
    return 'minimal or unresolved';
  }
  return parts.join(' ');
}

function describeRepositoryRole(kind: RepositoryKind): string {
  switch (kind) {
    case 'fixture': return 'Fixture repository used to exercise analysis and review behavior.';
    case 'example': return 'Example repository demonstrating usage patterns.';
    case 'test-harness': return 'Test-target repository designed to validate tooling against realistic repository signals.';
    case 'service': return 'Backend/service-oriented repository with request-handling code paths.';
    case 'product': return 'Application repository combining multiple runtime surfaces.';
    case 'library': return 'Reusable library-style codebase consumed by other projects.';
    case 'cli': return 'Command-line application repository.';
    case 'tooling': return 'Developer/tooling repository focused on analysis or automation capabilities.';
    case 'starter-template': return 'Starter or template repository designed as a foundation for new projects.';
    case 'docs-reference': return 'Documentation or reference repository focused on knowledge rather than runtime code.';
    case 'demo-app': return 'Demo application showcasing technology or patterns.';
    case 'internal-tool': return 'Internal tool repository serving specific organizational needs.';
    case 'unknown': return 'Repository role is not confidently identified from available signals.';
  }
}

// ============================================================
// Purpose and explanation composition
// ============================================================

function composeRepositoryPurpose(input: {
  kind: RepositoryKind;
  role: string;
  readme: ReadmeSummary | null;
  description: string | null;
  primaryLanguage: string | null;
  functionalAreas: FunctionalAreaSummary[];
  entrypoints: EntrypointSignal[];
  mentionsAnalyzerTerms: boolean;
  architecturalConfidence: Confidence;
}): string {
  const language = input.primaryLanguage ? ` primarily in ${input.primaryLanguage}` : '';
  const keyAreas = input.functionalAreas
    .filter(area => area.centrality !== 'peripheral')
    .slice(0, 3)
    .map(area => area.name);
  const areaText = keyAreas.length > 0 ? ` Key codebase areas include ${joinPhrases(keyAreas)}.` : '';

  if (input.kind === 'fixture' || input.kind === 'test-harness' || input.kind === 'example') {
    const distinctionSentence = input.mentionsAnalyzerTerms
      ? 'Even when metadata references analysis tooling, this scanned repository appears to be the target fixture, not the analyzer implementation itself.'
      : '';
    const entrypointText =
      input.entrypoints.length > 0
        ? ` Runtime entrypoint signals center on ${joinPhrases(input.entrypoints.slice(0, 2).map(item => `\`${item.path}\``))}.`
        : '';
    const cautionSentence =
      input.architecturalConfidence === 'high'
        ? ''
        : 'Evidence is partial, so treat this as a cautious working summary until maintainers confirm repository intent.';
    return [
      `This repository appears to be a ${input.kind === 'test-harness' ? 'test-harness fixture' : input.kind}${language} whose primary value is exercising repository-analysis behavior across realistic project signals rather than delivering a standalone product.`,
      areaText.trim(),
      entrypointText.trim(),
      distinctionSentence,
      cautionSentence,
    ].filter(Boolean).join(' ');
  }

  const entrypointText =
    input.entrypoints.length > 0
      ? `Likely runtime entrypoints include ${joinPhrases(input.entrypoints.slice(0, 2).map(item => `\`${item.path}\``))}.`
      : 'No explicit runtime entrypoint was confidently identified.';

  const roleSentence =
    input.kind === 'unknown'
      ? `This repository's runtime role is unclear, but it appears to contain software code${language}. ${input.role}`
      : `This repository appears to be ${startsWithVowelSound(input.kind) ? 'an' : 'a'} ${input.kind}${language} codebase. ${input.role}`;

  const sourceSentence = input.readme?.text
    ? `README context aligns with this interpretation: "${normalizeSentence(input.readme.text, 140)}".`
    : input.description
      ? `Manifest description contributes context: "${normalizeSentence(input.description, 140)}".`
      : '';

  const cautionSentence =
    input.architecturalConfidence === 'high'
      ? ''
      : 'Evidence is partial, so treat this as a cautious working summary until maintainers confirm repository intent.';

  return [roleSentence, areaText.trim(), entrypointText, sourceSentence, cautionSentence].filter(Boolean).join(' ');
}

function composeCodebaseExplanation(input: {
  kind: RepositoryKind;
  functionalAreas: FunctionalAreaSummary[];
  entrypoints: EntrypointSignal[];
  docs: DocInfo[];
  hasCi: boolean;
  hasMigrations: boolean;
  architecturalConfidence: Confidence;
}): string {
  const centralAreas = input.functionalAreas.filter(area => area.centrality === 'central').slice(0, 2);
  const supportingAreas = input.functionalAreas.filter(area => area.centrality === 'supporting').slice(0, 3);
  const peripheralAreas = input.functionalAreas.filter(area => area.centrality === 'peripheral').slice(0, 2);

  const runtimeSentence =
    input.entrypoints.length > 0
      ? `Control flow appears to start from ${joinPhrases(input.entrypoints.slice(0, 2).map(item => `\`${item.path}\``))}, then fan out into ${joinPhrases((centralAreas.length > 0 ? centralAreas : supportingAreas).map(area => area.name))}.`
      : 'Control-flow entrypoints are not explicit, so architecture interpretation relies on directory and workflow signals.';

  const areaSentence = supportingAreas.length > 0
    ? `Supporting layers include ${joinPhrases(supportingAreas.map(area => `${area.name} (${trimTrailingPeriod(area.role).toLowerCase()})`))}.`
    : '';

  const operationalBits: string[] = [];
  if (input.hasMigrations) operationalBits.push('migration-sensitive paths that should be edited conservatively');
  if (input.hasCi) operationalBits.push('CI validation gates tied to contributor workflow');
  if (input.docs.some(doc => doc.type === 'contributing')) operationalBits.push('explicit contributor guidance');
  const opsSentence = operationalBits.length > 0
    ? `Operationally, the repository includes ${joinPhrases(operationalBits)}.`
    : '';

  const fixtureSentence = (input.kind === 'fixture' || input.kind === 'test-harness')
    ? 'The codebase shape suggests it is intentionally broad in repository signals (code, tests, docs, CI, risky paths) to evaluate tooling behavior.'
    : '';

  const peripheralSentence = peripheralAreas.length > 0
    ? `Peripheral but relevant areas include ${joinPhrases(peripheralAreas.map(area => area.name))}.`
    : '';

  const confidenceSentence =
    input.architecturalConfidence === 'high'
      ? ''
      : `Architecture confidence is ${input.architecturalConfidence}; treat this briefing as a working model and confirm with maintainers before broad refactors.`;

  return [runtimeSentence, areaSentence, opsSentence, fixtureSentence, peripheralSentence, confidenceSentence]
    .filter(Boolean)
    .join(' ');
}

// ============================================================
// Static Change Impact Map
// ============================================================

function buildStaticChangeImpactMap(
  ctx: AnalyzerContext,
  functionalAreas: FunctionalAreaSummary[],
  input: ProjectPurposeInput,
): ChangeImpact[] {
  const impacts: ChangeImpact[] = [];

  // Core runtime changes
  const coreArea = functionalAreas.find(a => a.name === 'Core Runtime');
  if (coreArea) {
    const testDirs = input.testSystems.flatMap(t => t.testDirectories);
    const testCommands = input.testSystems.flatMap(t => t.testCommands.map(c => c.value));
    impacts.push({
      area: 'Core Runtime (src/, lib/, app/)',
      riskLevel: 'high',
      affectedComponents: ['All downstream consumers', 'API surface', 'Tests'],
      relevantTests: testDirs.slice(0, 3),
      validationCommands: [...new Set(testCommands)].slice(0, 3),
      mitigation: 'Run full test suite. Keep changes scoped. Verify imports and exports.',
      maintainerReviewAdvised: true,
    });
  }

  // Service/API changes
  const serviceArea = functionalAreas.find(a => a.name === 'Service or API Boundary');
  if (serviceArea) {
    impacts.push({
      area: 'Routes / API / Server',
      riskLevel: 'high',
      affectedComponents: ['Request handling', 'Response contracts', 'Middleware', 'Client consumers'],
      relevantTests: ctx.fileTree.filter(f => /\.(test|spec)\.[^.]+$/.test(f) && /(route|api|server|handler|controller)/.test(f)).slice(0, 3),
      validationCommands: input.testSystems.flatMap(t => t.testCommands.map(c => c.value)).slice(0, 2),
      mitigation: 'Verify endpoint contracts. Check request/response shapes. Test error paths.',
      maintainerReviewAdvised: true,
    });
  }

  // UI changes
  const uiArea = functionalAreas.find(a => a.name === 'UI Surface');
  if (uiArea) {
    impacts.push({
      area: 'UI Components / Pages',
      riskLevel: 'medium',
      affectedComponents: ['Visual rendering', 'User interactions', 'State management'],
      relevantTests: ctx.fileTree.filter(f => /\.(test|spec)\.[^.]+$/.test(f) && /(component|page|view|ui)/.test(f)).slice(0, 3),
      validationCommands: input.linting.map(l => l.command?.value).filter((v): v is string => !!v).slice(0, 2),
      mitigation: 'Visual review. Check responsive behavior. Verify state flows.',
      maintainerReviewAdvised: false,
    });
  }

  // Migration changes
  const migrationArea = functionalAreas.find(a => a.name === 'Data and Migration Layer');
  if (migrationArea) {
    impacts.push({
      area: 'Migrations / Database Schema',
      riskLevel: 'high',
      affectedComponents: ['Data model', 'All queries', 'ORM models', 'Seed data'],
      relevantTests: ctx.fileTree.filter(f => /\.(test|spec)\.[^.]+$/.test(f) && /(db|database|migration|model)/.test(f)).slice(0, 3),
      validationCommands: ['Run migration in staging first'],
      mitigation: 'Never edit existing migrations. Create new migrations only. Test rollback path.',
      maintainerReviewAdvised: true,
    });
  }

  // CI/workflow changes
  if (input.hasCi) {
    impacts.push({
      area: 'CI / Workflow Configuration',
      riskLevel: 'medium',
      affectedComponents: ['Build pipeline', 'Test automation', 'Deploy triggers'],
      relevantTests: [],
      validationCommands: [],
      mitigation: 'Verify workflow syntax. Test in a branch before merging. Check trigger conditions.',
      maintainerReviewAdvised: true,
    });
  }

  // Config changes
  const configFiles = ctx.fileTree.filter(f =>
    /^(tsconfig|\.eslintrc|eslint\.config|biome|\.prettierrc|Dockerfile|docker-compose)/.test(f)
  );
  if (configFiles.length > 0) {
    impacts.push({
      area: 'Configuration Files',
      riskLevel: 'medium',
      affectedComponents: ['Build output', 'Linting rules', 'Development environment'],
      relevantTests: [],
      validationCommands: input.linting.map(l => l.command?.value).filter((v): v is string => !!v).slice(0, 2),
      mitigation: 'Validate config syntax. Run build after changes. Check for downstream effects.',
      maintainerReviewAdvised: false,
    });
  }

  return impacts;
}

// ============================================================
// Static Agent Edit Strategies
// ============================================================

function buildStaticEditStrategies(
  ctx: AnalyzerContext,
  kind: RepositoryKind,
  functionalAreas: FunctionalAreaSummary[],
  input: ProjectPurposeInput,
): AgentEditStrategy[] {
  const strategies: AgentEditStrategy[] = [];
  const testCommands = input.testSystems.flatMap(t => t.testCommands.map(c => c.value));
  const lintCommands = input.linting.map(l => l.command?.value).filter((v): v is string => !!v);
  const allValidation = [...new Set([...testCommands, ...lintCommands])];

  // Docs-only edits
  strategies.push({
    taskType: 'Documentation-only edits',
    guidance: [
      'Verify Markdown rendering and link validity.',
      'Preserve existing heading hierarchy.',
      'Do not alter code examples without verifying they still run.',
      'Keep tone consistent with existing documentation.',
    ],
    readFirst: ['README.md', 'CONTRIBUTING.md'].filter(f => ctx.fileExists(f)),
    validationCommands: lintCommands.slice(0, 1),
    escalationTriggers: ['Changing documented API contracts', 'Removing sections other contributors reference'],
  });

  // Core source changes
  if (functionalAreas.some(a => a.name === 'Core Runtime')) {
    strategies.push({
      taskType: 'Core source changes',
      guidance: [
        'Read existing module before modifying.',
        'Keep changes scoped to the requested behavior.',
        'Run full test suite before considering done.',
        'Avoid changing public API signatures without maintainer confirmation.',
        'Prefer extending over modifying when adding functionality.',
      ],
      readFirst: ctx.fileTree.filter(f => /^src\/(index|types|main)\.[^.]+$/.test(f)).slice(0, 3),
      validationCommands: allValidation.slice(0, 3),
      escalationTriggers: ['Public API changes', 'Breaking changes', 'Cross-module refactors'],
    });
  }

  // Route / server changes
  if (functionalAreas.some(a => a.name === 'Service or API Boundary')) {
    strategies.push({
      taskType: 'Route or server changes',
      guidance: [
        'Verify request/response contracts are preserved.',
        'Check middleware chain effects.',
        'Test error handling paths.',
        'Do not change authentication/authorization logic without explicit approval.',
      ],
      readFirst: ctx.fileTree.filter(f => /(routes|server|api)\.[^.]+$/.test(f)).slice(0, 3),
      validationCommands: testCommands.slice(0, 2),
      escalationTriggers: ['Auth changes', 'New endpoints affecting public API', 'Middleware reordering'],
    });
  }

  // Migration changes
  if (functionalAreas.some(a => a.name === 'Data and Migration Layer')) {
    strategies.push({
      taskType: 'Migration or schema changes',
      guidance: [
        'Never modify existing migration files.',
        'Always create new migration files.',
        'Test both up and down migrations.',
        'Verify no data loss in migration path.',
        'Coordinate with maintainer on deployment timing.',
      ],
      readFirst: ctx.fileTree.filter(f => /migration/i.test(f)).slice(0, 2),
      validationCommands: ['Run migration in test environment'],
      escalationTriggers: ['Any destructive schema change', 'Column removals', 'Table drops'],
    });
  }

  // Fixture / example repos
  if (kind === 'fixture' || kind === 'test-harness' || kind === 'example') {
    strategies.push({
      taskType: 'Fixture or example repository edits',
      guidance: [
        'Preserve signal diversity — fixtures exist to exercise tooling across many patterns.',
        'Do not "clean up" intentionally messy areas if they provide analysis coverage.',
        'Verify that changes do not reduce the range of repository signals.',
        'Maintain realistic project structure conventions.',
      ],
      readFirst: ['README.md'],
      validationCommands: allValidation.slice(0, 2),
      escalationTriggers: ['Removing files that provide unique signals', 'Simplifying structure'],
    });
  }

  // CI changes
  if (input.hasCi) {
    strategies.push({
      taskType: 'CI / workflow changes',
      guidance: [
        'Validate workflow syntax before committing.',
        'Test changes in a feature branch first.',
        'Be cautious with trigger condition changes — they affect when builds run.',
        'Do not modify deployment steps without maintainer confirmation.',
      ],
      readFirst: ctx.fileTree.filter(f => f.startsWith('.github/workflows/')).slice(0, 2),
      validationCommands: [],
      escalationTriggers: ['Deploy step changes', 'Secret reference changes', 'Trigger condition changes'],
    });
  }

  return strategies;
}

// ============================================================
// Maintainer Review Questions
// ============================================================

function buildMaintainerReviewQuestions(
  kindResult: KindClassificationResult,
  confidence: Confidence,
  input: ProjectPurposeInput,
): string[] {
  const questions: string[] = [];

  // Kind classification review
  questions.push(`Is the repository kind classification "${kindResult.kind}" correct?`);

  // Close candidates
  const closeRunners = kindResult.candidates.filter((c, i) =>
    i > 0 && kindResult.candidates[0].score - c.score < 0.2
  );
  for (const runner of closeRunners.slice(0, 2)) {
    questions.push(`Could this repository be better classified as "${runner.kind}" instead? (score was close: ${runner.score.toFixed(2)} vs ${kindResult.candidates[0].score.toFixed(2)})`);
  }

  // Confidence-based questions
  if (confidence !== 'high') {
    questions.push('Is the codebase explanation accurate and complete?');
    questions.push('Are the identified entrypoints actually the correct runtime starting points?');
  }

  // Risk area review
  if (input.cautionAreas.length > 0) {
    questions.push('Are the identified risk areas complete, or are there additional high-risk paths?');
  }

  // CI/branch questions
  if (input.ci.length > 0) {
    questions.push('Are the CI trigger interpretations correct?');
  }

  return questions;
}

// ============================================================
// Confidence inference
// ============================================================

function inferArchitecturalConfidence(input: {
  observedSignalCount: number;
  synthesizedSignalCount: number;
  functionalAreaCount: number;
  entrypointCount: number;
  hasHighConfidenceDescription: boolean;
  repositoryKind: RepositoryKind;
  nearTieDetected: boolean;
}): Confidence {
  let score = 0;
  score += Math.min(input.observedSignalCount, 8);
  score += Math.min(input.functionalAreaCount * 2, 8);
  score += Math.min(input.entrypointCount * 2, 4);
  if (input.hasHighConfidenceDescription) score += 2;
  if (input.repositoryKind !== 'unknown') score += 2;
  if (input.repositoryKind === 'fixture' || input.repositoryKind === 'test-harness') score += 1;
  if (input.synthesizedSignalCount === 0) score -= 1;
  // Near-tie detection: reduce confidence when kind is contested
  if (input.nearTieDetected) score -= 3;

  if (score >= 12) return 'high';
  if (score >= 7) return 'medium';
  return 'low';
}

// ============================================================
// Categorized Maintainer Notes (V7 confirmation hygiene)
// ============================================================

function buildCategorizedNotes(
  kindResult: KindClassificationResult,
  confidence: Confidence,
): CategorizedMaintainerNote[] {
  const notes: CategorizedMaintainerNote[] = [];

  // True maintainer confirmations — blocking unknowns
  if (kindResult.nearTieDetected) {
    notes.push({
      category: 'maintainer-confirmation',
      statement: `Kind classification is ambiguous between ${kindResult.candidates[0]?.kind ?? 'unknown'} and ${kindResult.candidates[1]?.kind ?? 'unknown'}. Maintainer must confirm which classification is correct.`,
      confidence: 'low',
      evidence: kindResult.candidates.slice(0, 2).flatMap(c => c.reasoning),
      blocking: true,
    });
  }

  // Review checkpoints — non-blocking but important
  notes.push({
    category: 'review-checkpoint',
    statement: `Is the repository kind classification "${kindResult.kind}" correct?`,
    confidence: confidence,
    evidence: kindResult.reasons,
    blocking: false,
  });

  if (confidence !== 'high') {
    notes.push({
      category: 'review-checkpoint',
      statement: 'Codebase explanation and identified entrypoints need maintainer verification due to limited confidence.',
      confidence: confidence,
      evidence: ['Architecture confidence is not high'],
      blocking: false,
    });
  }

  return notes;
}

// ============================================================
// Utility helpers
// ============================================================

function countKeywordHits(text: string, keywords: string[]): number {
  let score = 0;
  for (const keyword of keywords) {
    if (text.includes(keyword)) score += 1;
  }
  return score;
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const value of values) {
    const normalized = value.trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(normalized);
  }
  return output;
}

function joinPhrases(values: string[]): string {
  if (values.length === 0) return '';
  if (values.length === 1) return values[0];
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(', ')}, and ${values[values.length - 1]}`;
}

function normalizeSentence(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 3).trim()}...`;
}

function startsWithVowelSound(value: string): boolean {
  return /^[aeiou]/i.test(value);
}

function trimTrailingPeriod(value: string): string {
  return value.replace(/\.+\s*$/, '').trim();
}

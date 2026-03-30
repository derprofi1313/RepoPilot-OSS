import type {
  AnalyzerContext,
  SafeCommand,
  BuildSystemInfo,
  TestSystemInfo,
  LintingInfo,
  ValidationStep,
  WorkflowGuidance,
  Finding,
  CautionArea,
  ContributingInfo,
  DocInfo,
  DirectoryRole,
  CommandRisk,
  Confidence,
} from '../types.js';

const RISK_ORDER: Record<CommandRisk, number> = {
  'read-only': 0,
  'workspace-write': 1,
  'stateful': 2,
  'destructive': 3,
};

const CONFIDENCE_ORDER: Record<Confidence, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

const DESTRUCTIVE_PATTERNS = [
  /\b(db:)?migrate\b/i,
  /\bdb:seed\b/i,
  /\bdeploy\b/i,
  /\brelease\b/i,
  /\bpublish\b/i,
  /\bterraform\s+apply\b/i,
  /\bkubectl\s+apply\b/i,
  /\bhelm\s+upgrade\b/i,
  /\brm\s+-rf\b/i,
  /\brmdir\b/i,
  /\bdel\b/i,
  /\bclean\b/i,
  /\bdrop\b/i,
  /\btruncate\b/i,
  /\bdestroy\b/i,
];

const STATEFUL_PATTERNS = [
  /\b(dev|start|serve|watch|storybook)\b/i,
  /(^|\s)--watch(\s|$)/i,
  /(^|\s)-w(\s|$)/i,
];

const WORKSPACE_WRITE_PATTERNS = [
  /\bbuild\b/i,
  /\bcompile\b/i,
  /\bformat\b/i,
  /\bfmt\b/i,
  /--write\b/i,
  /--fix\b/i,
  /\bgenerate\b/i,
  /\bcodegen\b/i,
  /\bprepare\b/i,
  /\bprepublish\b/i,
  /\btsc\b(?![^\n]*--noemit)/i,
];

interface CommandSeed {
  command: string;
  purpose: string;
  confidence: Confidence;
  baseRisk: CommandRisk;
  source?: string;
  riskHint?: string;
}

interface ScriptProfile {
  purpose: string;
  baseRisk: CommandRisk;
}

const PACKAGE_SCRIPT_PROFILES: Record<string, ScriptProfile> = {
  'typecheck': { purpose: 'Run type checking', baseRisk: 'read-only' },
  'type-check': { purpose: 'Run type checking', baseRisk: 'read-only' },
  'check': { purpose: 'Run project checks', baseRisk: 'read-only' },
  'verify': { purpose: 'Run project verification', baseRisk: 'read-only' },
  'validate': { purpose: 'Run validation checks', baseRisk: 'read-only' },
  'ci': { purpose: 'Run CI checks locally', baseRisk: 'read-only' },
  'format': { purpose: 'Format code', baseRisk: 'workspace-write' },
  'format:check': { purpose: 'Check code formatting', baseRisk: 'read-only' },
  'format:fix': { purpose: 'Fix code formatting', baseRisk: 'workspace-write' },
  'lint:fix': { purpose: 'Fix linting issues', baseRisk: 'workspace-write' },
  'build': { purpose: 'Build project artifacts', baseRisk: 'workspace-write' },
  'compile': { purpose: 'Compile project artifacts', baseRisk: 'workspace-write' },
  'clean': { purpose: 'Clean build artifacts', baseRisk: 'destructive' },
  'dev': { purpose: 'Start development server', baseRisk: 'stateful' },
  'start': { purpose: 'Start the application', baseRisk: 'stateful' },
  'start:dev': { purpose: 'Start development server', baseRisk: 'stateful' },
  'serve': { purpose: 'Serve the application', baseRisk: 'stateful' },
  'watch': { purpose: 'Run watch mode', baseRisk: 'stateful' },
  'prepare': { purpose: 'Build/prepare project', baseRisk: 'workspace-write' },
  'prepublishOnly': { purpose: 'Pre-publish pipeline', baseRisk: 'destructive' },
  'generate': { purpose: 'Run code generation', baseRisk: 'workspace-write' },
  'codegen': { purpose: 'Run code generation', baseRisk: 'workspace-write' },
  'db:migrate': { purpose: 'Run database migrations', baseRisk: 'destructive' },
  'db:seed': { purpose: 'Seed database data', baseRisk: 'destructive' },
  'e2e': { purpose: 'Run end-to-end tests', baseRisk: 'read-only' },
  'test:e2e': { purpose: 'Run end-to-end tests', baseRisk: 'read-only' },
  'test:unit': { purpose: 'Run unit tests', baseRisk: 'read-only' },
  'test:integration': { purpose: 'Run integration tests', baseRisk: 'read-only' },
  'test:watch': { purpose: 'Run tests in watch mode', baseRisk: 'stateful' },
  'test:coverage': { purpose: 'Run tests with coverage', baseRisk: 'read-only' },
  'coverage': { purpose: 'Run tests with coverage', baseRisk: 'read-only' },
  'storybook': { purpose: 'Run Storybook UI', baseRisk: 'stateful' },
  'docs': { purpose: 'Generate documentation', baseRisk: 'workspace-write' },
  'docs:dev': { purpose: 'Run docs development server', baseRisk: 'stateful' },
};

const MAKE_TARGET_PROFILES: Record<string, ScriptProfile> = {
  test: { purpose: 'Run test suite', baseRisk: 'read-only' },
  check: { purpose: 'Run project checks', baseRisk: 'read-only' },
  verify: { purpose: 'Run project checks', baseRisk: 'read-only' },
  validate: { purpose: 'Run validation checks', baseRisk: 'read-only' },
  lint: { purpose: 'Run lint checks', baseRisk: 'read-only' },
  'fmt-check': { purpose: 'Check formatting', baseRisk: 'read-only' },
  typecheck: { purpose: 'Run type checking', baseRisk: 'read-only' },
  'type-check': { purpose: 'Run type checking', baseRisk: 'read-only' },
  build: { purpose: 'Build project artifacts', baseRisk: 'workspace-write' },
  fmt: { purpose: 'Format code', baseRisk: 'workspace-write' },
  format: { purpose: 'Format code', baseRisk: 'workspace-write' },
  clean: { purpose: 'Clean build artifacts', baseRisk: 'destructive' },
  install: { purpose: 'Install project dependencies', baseRisk: 'workspace-write' },
  deploy: { purpose: 'Deploy project', baseRisk: 'destructive' },
  run: { purpose: 'Run the application', baseRisk: 'stateful' },
  dev: { purpose: 'Run development mode', baseRisk: 'stateful' },
  serve: { purpose: 'Serve application', baseRisk: 'stateful' },
};

/**
 * Synthesizes command inventory from build, test, and lint analysis.
 * Every command is classified by risk rather than a broad safe/unsafe boolean.
 */
export function analyzeCommands(
  ctx: AnalyzerContext,
  buildSystems: BuildSystemInfo[],
  testSystems: TestSystemInfo[],
  linting: LintingInfo[],
): SafeCommand[] {
  const commands: SafeCommand[] = [];

  for (const ts of testSystems) {
    for (const cmd of ts.testCommands) {
      commands.push(makeCommand({
        command: cmd.value,
        purpose: `Run ${ts.framework} tests`,
        confidence: cmd.confidence,
        baseRisk: 'read-only',
        source: cmd.source,
        riskHint: cmd.note,
      }));
    }
  }

  for (const lint of linting) {
    if (!lint.command) continue;
    commands.push(makeCommand({
      command: lint.command.value,
      purpose: `Run ${lint.tool}`,
      confidence: lint.command.confidence,
      baseRisk: 'read-only',
      source: lint.command.source,
      riskHint: lint.command.note,
    }));
  }

  for (const bs of buildSystems) {
    for (const cmd of bs.buildCommands) {
      commands.push(makeCommand({
        command: cmd.value,
        purpose: `Build with ${bs.name}`,
        confidence: cmd.confidence,
        baseRisk: 'workspace-write',
        source: cmd.source,
        riskHint: cmd.note,
      }));
    }
  }

  if (ctx.fileExists('tsconfig.json')) {
    commands.push(makeCommand({
      command: 'npx tsc --noEmit',
      purpose: 'TypeScript type check',
      confidence: 'high',
      baseRisk: 'read-only',
      source: 'tsconfig.json',
    }));
  }

  return deduplicateCommands(commands);
}

export function classifyCommandRisk(command: string, baseRisk: CommandRisk = 'read-only'): CommandRisk {
  const text = command.trim();
  let risk = baseRisk;

  if (DESTRUCTIVE_PATTERNS.some(pattern => pattern.test(text))) {
    return 'destructive';
  }

  if (STATEFUL_PATTERNS.some(pattern => pattern.test(text))) {
    risk = maxRisk(risk, 'stateful');
  }

  if (WORKSPACE_WRITE_PATTERNS.some(pattern => pattern.test(text))) {
    risk = maxRisk(risk, 'workspace-write');
  }

  return risk;
}

function maxRisk(left: CommandRisk, right: CommandRisk): CommandRisk {
  return RISK_ORDER[left] >= RISK_ORDER[right] ? left : right;
}

function maxConfidence(left: Confidence, right: Confidence): Confidence {
  return CONFIDENCE_ORDER[left] >= CONFIDENCE_ORDER[right] ? left : right;
}

function normalizeCommand(command: string): string {
  return command.trim().replace(/\s+/g, ' ');
}

function explainRisk(command: string, risk: CommandRisk, baseRisk: CommandRisk): string {
  if (risk === baseRisk) {
    return `Classified as ${risk} from command source.`;
  }

  const text = command.toLowerCase();

  if (risk === 'destructive') {
    if (text.includes('migrate')) return 'Contains migration keyword; may alter persistent data.';
    if (text.includes('deploy')) return 'Contains deploy keyword; may affect running environments.';
    if (text.includes('publish') || text.includes('release')) return 'Contains publish/release keyword; may change external state.';
    if (text.includes('clean') || text.includes('rm')) return 'Contains cleanup/removal keyword; may delete files.';
    return 'Contains high-impact keyword suggesting destructive behavior.';
  }

  if (risk === 'stateful') {
    return 'Contains long-running or runtime state keywords (dev/start/watch/serve).';
  }

  if (risk === 'workspace-write') {
    if (text.includes('--write') || text.includes('--fix') || text.includes('format')) {
      return 'Contains formatting/fix keywords that write files.';
    }
    if (text.includes('build') || text.includes('compile')) {
      return 'Contains build/compile keyword that writes artifacts.';
    }
    return 'Contains keywords indicating workspace writes.';
  }

  return 'Read-only validation command.';
}

function makeCommand(seed: CommandSeed): SafeCommand {
  const normalizedCommand = normalizeCommand(seed.command);
  const riskInput = seed.riskHint ? `${normalizedCommand} ${seed.riskHint}` : normalizedCommand;
  const risk = classifyCommandRisk(riskInput, seed.baseRisk);

  return {
    command: normalizedCommand,
    purpose: seed.purpose,
    confidence: seed.confidence,
    risk,
    safe: risk === 'read-only',
    writesToWorkspace: risk === 'workspace-write' || risk === 'destructive',
    changesExternalState: risk === 'destructive',
    requiresConfirmation: risk === 'destructive',
    source: seed.source,
    rationale: explainRisk(riskInput, risk, seed.baseRisk),
  };
}

function mergeCommands(existing: SafeCommand, incoming: SafeCommand): SafeCommand {
  const risk = maxRisk(existing.risk, incoming.risk);
  const confidence = maxConfidence(existing.confidence, incoming.confidence);
  const purpose = incoming.purpose.length > existing.purpose.length ? incoming.purpose : existing.purpose;
  const source = [existing.source, incoming.source].filter(Boolean).join('; ') || undefined;
  const rationale = [existing.rationale, incoming.rationale].filter(Boolean).join(' ') || undefined;

  return {
    command: existing.command,
    purpose,
    confidence,
    risk,
    safe: risk === 'read-only',
    writesToWorkspace: risk === 'workspace-write' || risk === 'destructive',
    changesExternalState: risk === 'destructive',
    requiresConfirmation: risk === 'destructive',
    source,
    rationale,
  };
}

/**
 * Deduplicates command list and resolves duplicate definitions conservatively
 * by keeping the highest-risk interpretation.
 */
export function deduplicateCommands(commands: SafeCommand[]): SafeCommand[] {
  const npmCommands = new Set(
    commands
      .filter(c => c.command.startsWith('npm '))
      .map(c => c.command)
  );

  const redundantNpx = new Set<string>();
  for (const cmd of commands) {
    if (!cmd.command.startsWith('npx ')) continue;

    const hasNpmEquivalent = commands.some(other =>
      other.command !== cmd.command &&
      other.command.startsWith('npm ') &&
      other.purpose === cmd.purpose
    );

    if (hasNpmEquivalent) {
      redundantNpx.add(cmd.command);
    }
  }

  if (npmCommands.has('npm run typecheck') || npmCommands.has('npm run type-check') || npmCommands.has('npm run check')) {
    redundantNpx.add('npx tsc --noEmit');
  }

  if (npmCommands.has('npm run lint')) {
    redundantNpx.add('npx eslint .');
    redundantNpx.add('npx eslint src/');
  }

  if (npmCommands.has('npm run format:check')) {
    redundantNpx.add('npx prettier --check .');
  }

  const merged = new Map<string, SafeCommand>();

  for (const command of commands) {
    if (redundantNpx.has(command.command)) continue;

    const existing = merged.get(command.command);
    if (!existing) {
      merged.set(command.command, command);
      continue;
    }

    merged.set(command.command, mergeCommands(existing, command));
  }

  return [...merged.values()];
}

/**
 * Reads package.json and classifies useful scripts.
 */
export async function discoverPackageJsonScriptsAsync(
  ctx: AnalyzerContext,
  existingCommands: SafeCommand[],
): Promise<SafeCommand[]> {
  if (!ctx.fileExists('package.json')) return [];

  const content = await ctx.readFile('package.json');
  if (!content) return [];

  let scripts: Record<string, string>;
  try {
    const parsed = JSON.parse(content);
    scripts = parsed.scripts ?? {};
  } catch {
    return [];
  }

  const knownCommands = new Set(existingCommands.map(c => c.command));
  const additional: SafeCommand[] = [];

  for (const [name, scriptBody] of Object.entries(scripts)) {
    if (name.startsWith('pre') || name.startsWith('post')) continue;

    const cmd = `npm run ${name}`;
    if (knownCommands.has(cmd) || knownCommands.has(`npm ${name}`)) continue;

    const profile = PACKAGE_SCRIPT_PROFILES[name];
    if (!profile && !looksUsefulScript(name, scriptBody)) continue;

    const seedProfile = profile ?? {
      purpose: `Run npm script "${name}"`,
      baseRisk: inferRiskFromScriptName(name),
    };

    additional.push(makeCommand({
      command: cmd,
      purpose: seedProfile.purpose,
      confidence: profile ? 'high' : 'medium',
      baseRisk: seedProfile.baseRisk,
      source: `package.json scripts.${name}`,
      riskHint: scriptBody,
    }));
  }

  return additional;
}

function looksUsefulScript(name: string, scriptBody: string): boolean {
  const token = `${name} ${scriptBody}`.toLowerCase();
  return [
    'test', 'lint', 'type', 'check', 'verify',
    'build', 'compile', 'format', 'fix', 'dev',
    'start', 'watch', 'serve', 'clean', 'generate',
    'codegen', 'migrate', 'seed', 'deploy', 'release',
  ].some(keyword => token.includes(keyword));
}

function inferRiskFromScriptName(name: string): CommandRisk {
  const token = name.toLowerCase();
  if (/(migrate|seed|deploy|release|publish|clean|destroy)/.test(token)) return 'destructive';
  if (/(dev|start|serve|watch|storybook)/.test(token)) return 'stateful';
  if (/(build|compile|format|fix|generate|codegen|prepare)/.test(token)) return 'workspace-write';
  return 'read-only';
}

/**
 * Async Makefile target discovery with explicit risk classification.
 */
export async function discoverMakefileTargetsAsync(
  ctx: AnalyzerContext,
  existingCommands: SafeCommand[],
): Promise<SafeCommand[]> {
  const makefileName = ctx.fileExists('Makefile') ? 'Makefile' : ctx.fileExists('makefile') ? 'makefile' : null;
  if (!makefileName) return [];

  const content = await ctx.readFile(makefileName);
  if (!content) return [];

  const knownCommands = new Set(existingCommands.map(c => c.command));
  const additional: SafeCommand[] = [];

  const targetRegex = /^([a-zA-Z_][\w-]*)\s*:/gm;
  const targets = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = targetRegex.exec(content)) !== null) {
    targets.add(match[1]);
  }

  for (const target of targets) {
    const cmd = `make ${target}`;
    if (knownCommands.has(cmd)) continue;

    const profile = MAKE_TARGET_PROFILES[target];
    if (!profile) continue;

    additional.push(makeCommand({
      command: cmd,
      purpose: profile.purpose,
      confidence: 'high',
      baseRisk: profile.baseRisk,
      source: `${makefileName} target:${target}`,
    }));
  }

  return additional;
}

/**
 * Synthesizes recommended workflow guidance for maintainers and agents.
 */
export function synthesizeWorkflow(
  ctx: AnalyzerContext,
  safeCommands: SafeCommand[],
  testSystems: TestSystemInfo[],
  linting: LintingInfo[],
  buildSystems: BuildSystemInfo[],
  contributing: ContributingInfo,
  cautionAreas: CautionArea[],
  docs: DocInfo[],
  _directoryRoles: DirectoryRole[],
  importantFiles: Finding<string>[],
): WorkflowGuidance {
  const validationSteps = buildValidationSteps(safeCommands, testSystems, linting, buildSystems, ctx);
  const readFirst = buildReadFirst(docs, importantFiles, ctx);
  const prExpectations = buildPrExpectations(contributing, validationSteps, ctx);
  const changeApproach = buildChangeApproach(cautionAreas, validationSteps, buildSystems, ctx);

  return { validationSteps, readFirst, prExpectations, changeApproach };
}

function findCommand(commands: SafeCommand[], matcher: (command: SafeCommand) => boolean): SafeCommand | undefined {
  return commands.find(c => matcher(c));
}

function buildValidationSteps(
  safeCommands: SafeCommand[],
  testSystems: TestSystemInfo[],
  linting: LintingInfo[],
  buildSystems: BuildSystemInfo[],
  ctx: AnalyzerContext,
): ValidationStep[] {
  const steps: ValidationStep[] = [];
  const added = new Set<string>();

  if (ctx.fileExists('tsconfig.json')) {
    const typecheck = findCommand(
      safeCommands,
      c => c.risk === 'read-only' && (
        c.command.includes('typecheck') ||
        c.command.includes('type-check') ||
        c.command.includes('tsc --noEmit')
      ),
    );

    if (typecheck && !added.has(typecheck.command)) {
      steps.push({
        command: typecheck.command,
        purpose: 'Type check',
        required: true,
        confidence: typecheck.confidence,
      });
      added.add(typecheck.command);
    }
  }

  for (const lint of linting) {
    const candidates = safeCommands.filter(c => c.risk === 'read-only' && (
      c.command === 'npm run lint' ||
      c.command === lint.command?.value ||
      c.purpose.toLowerCase().includes(lint.tool.toLowerCase()) ||
      c.command.toLowerCase().includes(lint.tool.toLowerCase())
    ));

    const command = candidates[0];
    if (!command || added.has(command.command)) continue;

    steps.push({
      command: command.command,
      purpose: `Lint (${lint.tool})`,
      required: true,
      confidence: command.confidence,
    });
    added.add(command.command);
  }

  for (const ts of testSystems) {
    const preferred = ts.testCommands.find(c => c.value === 'npm test') ?? ts.testCommands[0];
    if (!preferred) continue;

    const exact = safeCommands.find(c => c.command === preferred.value);
    const risk = exact?.risk ?? classifyCommandRisk(preferred.value, 'read-only');
    if (risk !== 'read-only') continue;
    if (added.has(preferred.value)) continue;

    steps.push({
      command: preferred.value,
      purpose: `Run ${ts.framework} tests`,
      required: true,
      confidence: exact?.confidence ?? preferred.confidence,
    });
    added.add(preferred.value);
  }

  for (const bs of buildSystems) {
    const buildCommand = bs.buildCommands[0];
    if (!buildCommand) continue;

    const commandInfo = safeCommands.find(c => c.command === buildCommand.value);
    if (!commandInfo || commandInfo.risk === 'read-only') continue;
    if (added.has(commandInfo.command)) continue;

    steps.push({
      command: commandInfo.command,
      purpose: `Build (${bs.name})`,
      required: false,
      confidence: commandInfo.confidence,
    });
    added.add(commandInfo.command);
  }

  return steps;
}

function buildReadFirst(
  docs: DocInfo[],
  _importantFiles: Finding<string>[],
  ctx: AnalyzerContext,
): string[] {
  const readFirst: string[] = [];

  const readme = docs.find(d => d.type === 'readme');
  if (readme) readFirst.push(readme.file);

  const contributing = docs.find(d => d.type === 'contributing');
  if (contributing) readFirst.push(contributing.file);

  const architectureDoc = docs.find(d => d.type === 'architecture');
  if (architectureDoc) readFirst.push(architectureDoc.file);

  const entryPoints = [
    'src/index.ts', 'src/main.ts', 'src/app.ts',
    'src/index.js', 'src/main.js', 'src/app.js',
    'src/main.py', 'src/lib.rs', 'main.go', 'cmd/main.go',
    'src/index.tsx', 'src/App.tsx',
  ];

  for (const entry of entryPoints) {
    if (!ctx.fileExists(entry)) continue;
    readFirst.push(entry);
    break;
  }

  const configPriority = ['package.json', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'pom.xml'];
  for (const config of configPriority) {
    if (!ctx.fileExists(config)) continue;
    readFirst.push(config);
    break;
  }

  return readFirst;
}

function buildPrExpectations(
  contributing: ContributingInfo,
  validationSteps: ValidationStep[],
  ctx: AnalyzerContext,
): string[] {
  const expectations: string[] = [];

  if (validationSteps.length > 0) {
    expectations.push('Run required validation steps and report results in the PR summary.');
  }

  if (validationSteps.some(step => step.purpose.toLowerCase().includes('test'))) {
    expectations.push('Do not merge behavior changes without test evidence.');
  }

  if (ctx.fileExists('tsconfig.json')) {
    expectations.push('TypeScript changes must type-check before review.');
  }

  if (contributing.hasContributingGuide) {
    expectations.push('Follow the repository rules in CONTRIBUTING.md.');
  }

  if (contributing.hasPrTemplate) {
    expectations.push('Use the repository PR template when opening pull requests.');
  }

  if (contributing.hasCodeOwners) {
    expectations.push('Respect CODEOWNERS requirements for affected paths.');
  }

  expectations.push('Keep each PR tightly scoped to one logical change.');
  expectations.push('Document assumptions and unresolved uncertainty for maintainer review.');

  return expectations;
}

function buildChangeApproach(
  cautionAreas: CautionArea[],
  validationSteps: ValidationStep[],
  buildSystems: BuildSystemInfo[],
  ctx: AnalyzerContext,
): string[] {
  const approach: string[] = [];

  approach.push('Prefer evidence from repository files and tests over assumptions.');
  approach.push('If intent is unclear after reading context files, stop and ask the maintainer before editing.');
  approach.push('Avoid broad refactors unless explicitly requested by the task.');
  approach.push('Keep diffs small, reviewable, and easy to roll back.');

  if (validationSteps.length > 0) {
    approach.push('Match validation scope to change scope: minimal checks for docs-only edits, full checks for code changes.');
  }

  if (cautionAreas.length > 0) {
    const areas = cautionAreas.slice(0, 3).map(a => `\`${a.path}\``).join(', ');
    approach.push(`Treat these paths as high-risk by default: ${areas}.`);
  }

  if (ctx.fileExists('.env.example') || ctx.fileExists('.env.sample')) {
    approach.push('Never commit secrets or local .env files; update templates instead.');
  }

  if (buildSystems.length > 0) {
    approach.push('After structural changes, run an optional build to catch integration regressions.');
  }

  return approach;
}

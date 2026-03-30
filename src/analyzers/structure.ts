import type { AnalyzerContext, DirectoryRole, Finding, CautionArea } from '../types.js';

const KNOWN_DIRECTORIES: Array<{ pattern: string; role: string; important: boolean }> = [
  { pattern: 'src', role: 'Main source code', important: true },
  { pattern: 'lib', role: 'Library code', important: true },
  { pattern: 'app', role: 'Application code', important: true },
  { pattern: 'pkg', role: 'Go packages', important: true },
  { pattern: 'cmd', role: 'Go command entry points', important: true },
  { pattern: 'internal', role: 'Internal/private packages', important: true },
  { pattern: 'tests', role: 'Test files', important: true },
  { pattern: 'test', role: 'Test files', important: true },
  { pattern: 'spec', role: 'Test specifications', important: true },
  { pattern: '__tests__', role: 'Test files (Jest convention)', important: true },
  { pattern: 'e2e', role: 'End-to-end tests', important: true },
  { pattern: 'docs', role: 'Documentation', important: false },
  { pattern: 'doc', role: 'Documentation', important: false },
  { pattern: 'scripts', role: 'Build/automation scripts', important: false },
  { pattern: 'tools', role: 'Developer tools and utilities', important: false },
  { pattern: 'bin', role: 'Executable scripts or binaries', important: false },
  { pattern: 'config', role: 'Configuration files', important: false },
  { pattern: 'configs', role: 'Configuration files', important: false },
  { pattern: 'public', role: 'Static public assets', important: false },
  { pattern: 'static', role: 'Static assets', important: false },
  { pattern: 'assets', role: 'Project assets', important: false },
  { pattern: 'resources', role: 'Resource files', important: false },
  { pattern: 'migrations', role: 'Database migrations', important: true },
  { pattern: 'db', role: 'Database related files', important: true },
  { pattern: 'api', role: 'API definitions or handlers', important: true },
  { pattern: 'proto', role: 'Protocol buffer definitions', important: true },
  { pattern: 'schemas', role: 'Schema definitions', important: true },
  { pattern: 'types', role: 'Type definitions', important: true },
  { pattern: 'interfaces', role: 'Interface definitions', important: true },
  { pattern: 'models', role: 'Data models', important: true },
  { pattern: 'services', role: 'Service layer', important: true },
  { pattern: 'controllers', role: 'Request controllers', important: true },
  { pattern: 'handlers', role: 'Request handlers', important: true },
  { pattern: 'middleware', role: 'Middleware', important: true },
  { pattern: 'routes', role: 'Route definitions', important: true },
  { pattern: 'components', role: 'UI components', important: true },
  { pattern: 'pages', role: 'Page components or routes', important: true },
  { pattern: 'views', role: 'View templates', important: true },
  { pattern: 'templates', role: 'Templates', important: false },
  { pattern: 'hooks', role: 'React hooks or git hooks', important: false },
  { pattern: 'utils', role: 'Utility functions', important: false },
  { pattern: 'helpers', role: 'Helper functions', important: false },
  { pattern: 'fixtures', role: 'Test fixtures', important: false },
  { pattern: 'mocks', role: 'Test mocks', important: false },
  { pattern: 'examples', role: 'Example code', important: false },
  { pattern: 'benchmarks', role: 'Performance benchmarks', important: false },
  { pattern: '.github', role: 'GitHub configuration (workflows, templates)', important: false },
  { pattern: '.vscode', role: 'VS Code settings', important: false },
  { pattern: 'docker', role: 'Docker configuration', important: false },
  { pattern: 'deploy', role: 'Deployment configuration', important: true },
  { pattern: 'infra', role: 'Infrastructure configuration', important: true },
  { pattern: 'terraform', role: 'Terraform infrastructure', important: true },
  { pattern: 'k8s', role: 'Kubernetes manifests', important: true },
  { pattern: 'helm', role: 'Helm charts', important: true },
  { pattern: 'vendor', role: 'Vendored dependencies', important: false },
  { pattern: 'third_party', role: 'Third-party code', important: false },
  { pattern: 'plugins', role: 'Plugin modules', important: true },
  { pattern: 'extensions', role: 'Extension modules', important: true },
];

const IMPORTANT_FILES: Array<{ pattern: string; description: string }> = [
  { pattern: 'package.json', description: 'Node.js package manifest' },
  { pattern: 'Cargo.toml', description: 'Rust package manifest' },
  { pattern: 'go.mod', description: 'Go module definition' },
  { pattern: 'pyproject.toml', description: 'Python project configuration' },
  { pattern: 'pom.xml', description: 'Maven project file' },
  { pattern: 'build.gradle', description: 'Gradle build file' },
  { pattern: 'build.gradle.kts', description: 'Gradle build file (Kotlin DSL)' },
  { pattern: 'Makefile', description: 'Make build system' },
  { pattern: 'Dockerfile', description: 'Docker container definition' },
  { pattern: 'docker-compose.yml', description: 'Docker Compose services' },
  { pattern: 'docker-compose.yaml', description: 'Docker Compose services' },
  { pattern: '.env.example', description: 'Environment variable template' },
  { pattern: '.env.sample', description: 'Environment variable template' },
  { pattern: 'CLAUDE.md', description: 'Claude Code instructions' },
  { pattern: '.cursorrules', description: 'Cursor AI rules' },
  { pattern: '.windsurfrules', description: 'Windsurf AI rules' },
  { pattern: 'AGENTS.md', description: 'Agent instructions (OpenAI Codex)' },
  { pattern: 'COPILOT.md', description: 'GitHub Copilot instructions' },
];

const CAUTION_PATTERNS: Array<{ pattern: string; reason: string }> = [
  { pattern: 'migrations', reason: 'Database migrations can be destructive and order-dependent' },
  { pattern: 'deploy', reason: 'Deployment configs affect production systems' },
  { pattern: 'infra', reason: 'Infrastructure changes can affect live services' },
  { pattern: 'terraform', reason: 'Terraform changes can modify cloud resources' },
  { pattern: 'k8s', reason: 'Kubernetes changes can affect running services' },
  { pattern: '.github/workflows', reason: 'CI/CD changes affect the build pipeline for all contributors' },
  { pattern: 'security', reason: 'Security-related code requires careful review' },
  { pattern: 'auth', reason: 'Authentication code is security-critical' },
  { pattern: 'crypto', reason: 'Cryptography code requires expert review' },
  { pattern: '.env', reason: 'Environment files may contain secrets' },
];

export function analyzeStructure(ctx: AnalyzerContext): {
  directoryRoles: DirectoryRole[];
  importantFiles: Finding<string>[];
  cautionAreas: CautionArea[];
} {
  // Identify top-level directories
  const topDirs = new Set<string>();
  for (const file of ctx.fileTree) {
    const parts = file.split('/');
    if (parts.length > 1) {
      topDirs.add(parts[0]);
    }
  }

  // Match directories to known roles
  const directoryRoles: DirectoryRole[] = [];
  for (const dir of topDirs) {
    const known = KNOWN_DIRECTORIES.find(k => k.pattern === dir);
    if (known) {
      directoryRoles.push({
        path: dir,
        role: known.role,
        confidence: 'high',
        important: known.important,
      });
    }
  }

  // Also check for nested patterns (e.g., src/components)
  const nestedDirs = new Set<string>();
  for (const file of ctx.fileTree) {
    const parts = file.split('/');
    if (parts.length > 2) {
      nestedDirs.add(parts.slice(0, 2).join('/'));
    }
  }
  for (const dir of nestedDirs) {
    const baseName = dir.split('/').pop()!;
    const known = KNOWN_DIRECTORIES.find(k => k.pattern === baseName);
    if (known && !directoryRoles.some(r => r.path === dir)) {
      directoryRoles.push({
        path: dir,
        role: known.role,
        confidence: 'medium',
        important: known.important,
      });
    }
  }

  // Important files
  const importantFiles: Finding<string>[] = [];
  for (const signal of IMPORTANT_FILES) {
    if (ctx.fileExists(signal.pattern)) {
      importantFiles.push({
        value: signal.pattern,
        confidence: 'high',
        source: 'file exists',
        note: signal.description,
      });
    }
  }

  // Caution areas
  const cautionAreas: CautionArea[] = [];
  for (const signal of CAUTION_PATTERNS) {
    const hasFiles = ctx.fileTree.some(f => matchesCautionPattern(f, signal.pattern));
    if (hasFiles) {
      cautionAreas.push({
        path: signal.pattern,
        reason: signal.reason,
        confidence: 'high',
      });
    }
  }

  return { directoryRoles, importantFiles, cautionAreas };
}

function matchesCautionPattern(filePath: string, pattern: string): boolean {
  const normalizedFile = normalizePath(filePath);
  const normalizedPattern = normalizePath(pattern);

  if (normalizedFile === normalizedPattern) return true;
  if (normalizedFile.startsWith(`${normalizedPattern}/`)) return true;
  if (normalizedFile.includes(`/${normalizedPattern}/`)) return true;

  const parts = normalizedFile.split('/');
  return parts.some(part => part === normalizedPattern || part.startsWith(normalizedPattern));
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase();
}

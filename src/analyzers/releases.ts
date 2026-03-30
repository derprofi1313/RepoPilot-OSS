import type { AnalyzerContext, ReleaseInfo, Finding } from '../types.js';

export async function analyzeReleases(ctx: AnalyzerContext): Promise<ReleaseInfo | null> {
  const strategy = await detectStrategy(ctx);
  if (!strategy) return null;

  const changelogFile = findChangelog(ctx);
  const versionFile = await findVersionFile(ctx);

  return {
    strategy,
    changelogFile: changelogFile ?? undefined,
    versionFile: versionFile ?? undefined,
  };
}

async function detectStrategy(ctx: AnalyzerContext): Promise<Finding<string> | null> {
  // Check for semantic-release or release-please
  const pkg = await ctx.readFile('package.json');
  if (pkg) {
    try {
      const parsed = JSON.parse(pkg);
      if (parsed.release || parsed.devDependencies?.['semantic-release'] || parsed.devDependencies?.['@semantic-release/github']) {
        return { value: 'semantic-release', confidence: 'high', source: 'package.json' };
      }
      if (parsed.devDependencies?.['release-please'] || parsed.devDependencies?.['release-please-action']) {
        return { value: 'release-please', confidence: 'high', source: 'package.json' };
      }
    } catch { /* ignore */ }
  }

  // Check for release-please config
  if (ctx.fileExists('release-please-config.json') || ctx.fileExists('.release-please-manifest.json')) {
    return { value: 'release-please', confidence: 'high', source: 'release-please config' };
  }

  // Check for changesets
  if (ctx.fileExists('.changeset/config.json')) {
    return { value: 'changesets', confidence: 'high', source: '.changeset/config.json' };
  }

  // Check GitHub Actions for release workflows
  const releaseWorkflows = ctx.getFilesMatching('.github/workflows/*.yml')
    .concat(ctx.getFilesMatching('.github/workflows/*.yaml'));

  for (const wf of releaseWorkflows) {
    const content = await ctx.readFile(wf);
    if (content) {
      if (content.includes('semantic-release')) {
        return { value: 'semantic-release', confidence: 'high', source: wf };
      }
      if (content.includes('release-please')) {
        return { value: 'release-please', confidence: 'high', source: wf };
      }
      if (content.includes('goreleaser')) {
        return { value: 'goreleaser', confidence: 'high', source: wf };
      }
    }
  }

  // Check for goreleaser
  if (ctx.fileExists('.goreleaser.yml') || ctx.fileExists('.goreleaser.yaml')) {
    return { value: 'goreleaser', confidence: 'high', source: '.goreleaser.yml' };
  }

  // Check for conventional commits hint
  if (ctx.fileExists('.commitlintrc.json') || ctx.fileExists('.commitlintrc.yml') || ctx.fileExists('commitlint.config.js')) {
    return { value: 'conventional commits (release strategy unclear)', confidence: 'low', source: 'commitlint config' };
  }

  // If there's a CHANGELOG but no automation detected
  if (findChangelog(ctx)) {
    return { value: 'manual releases (changelog present)', confidence: 'low', source: 'CHANGELOG file', note: 'No automated release tooling detected' };
  }

  return null;
}

function findChangelog(ctx: AnalyzerContext): string | null {
  const candidates = ['CHANGELOG.md', 'CHANGELOG.rst', 'CHANGELOG', 'CHANGES.md', 'HISTORY.md'];
  return candidates.find(f => ctx.fileExists(f)) ?? null;
}

async function findVersionFile(ctx: AnalyzerContext): Promise<string | null> {
  // Check package.json version
  if (ctx.fileExists('package.json')) {
    const content = await ctx.readFile('package.json');
    if (content) {
      try {
        const parsed = JSON.parse(content);
        if (parsed.version && parsed.version !== '0.0.0') {
          return 'package.json';
        }
      } catch { /* ignore */ }
    }
  }

  // Check for version files
  const versionFiles = ['VERSION', 'version.txt', 'VERSION.txt'];
  for (const f of versionFiles) {
    if (ctx.fileExists(f)) return f;
  }

  // Check Cargo.toml
  if (ctx.fileExists('Cargo.toml')) return 'Cargo.toml';

  // Check pyproject.toml
  if (ctx.fileExists('pyproject.toml')) {
    const content = await ctx.readFile('pyproject.toml');
    if (content && content.includes('version')) return 'pyproject.toml';
  }

  return null;
}

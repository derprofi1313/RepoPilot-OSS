import type { AnalyzerContext, PackageManagerInfo } from '../types.js';

interface PMSignal {
  name: string;
  configFile: string;
  lockFiles: string[];
}

const PM_SIGNALS: PMSignal[] = [
  { name: 'yarn', configFile: 'package.json', lockFiles: ['yarn.lock'] },
  { name: 'pnpm', configFile: 'package.json', lockFiles: ['pnpm-lock.yaml'] },
  { name: 'bun', configFile: 'package.json', lockFiles: ['bun.lockb', 'bun.lock'] },
  { name: 'npm', configFile: 'package.json', lockFiles: ['package-lock.json'] },
  { name: 'pip', configFile: 'requirements.txt', lockFiles: [] },
  { name: 'pip', configFile: 'setup.py', lockFiles: [] },
  { name: 'pip', configFile: 'setup.cfg', lockFiles: [] },
  { name: 'poetry', configFile: 'pyproject.toml', lockFiles: ['poetry.lock'] },
  { name: 'pipenv', configFile: 'Pipfile', lockFiles: ['Pipfile.lock'] },
  { name: 'uv', configFile: 'pyproject.toml', lockFiles: ['uv.lock'] },
  { name: 'pip (pyproject.toml)', configFile: 'pyproject.toml', lockFiles: [] },
  { name: 'cargo', configFile: 'Cargo.toml', lockFiles: ['Cargo.lock'] },
  { name: 'go modules', configFile: 'go.mod', lockFiles: ['go.sum'] },
  { name: 'maven', configFile: 'pom.xml', lockFiles: [] },
  { name: 'gradle', configFile: 'build.gradle', lockFiles: ['gradle.lockfile'] },
  { name: 'gradle', configFile: 'build.gradle.kts', lockFiles: ['gradle.lockfile'] },
  { name: 'bundler', configFile: 'Gemfile', lockFiles: ['Gemfile.lock'] },
  { name: 'composer', configFile: 'composer.json', lockFiles: ['composer.lock'] },
  { name: 'swift package manager', configFile: 'Package.swift', lockFiles: ['Package.resolved'] },
  { name: 'nuget', configFile: '*.csproj', lockFiles: [] },
  { name: 'pub', configFile: 'pubspec.yaml', lockFiles: ['pubspec.lock'] },
  { name: 'mix', configFile: 'mix.exs', lockFiles: ['mix.lock'] },
];

export async function analyzePackageManagers(ctx: AnalyzerContext): Promise<PackageManagerInfo[]> {
  const results: PackageManagerInfo[] = [];
  const seen = new Set<string>();

  for (const signal of PM_SIGNALS) {
    const hasConfig = signal.configFile.includes('*')
      ? ctx.getFilesMatching(signal.configFile).length > 0
      : ctx.fileExists(signal.configFile);

    if (!hasConfig) continue;

    // For JS package managers, disambiguate by lock file
    if (['npm', 'yarn', 'pnpm', 'bun'].includes(signal.name)) {
      const hasLock = signal.lockFiles.some(lf => ctx.fileExists(lf));
      if (!hasLock && signal.name !== 'npm') continue; // npm is the fallback

      if (signal.name !== 'npm' && seen.has('js-pm')) continue;

      // If we already found a more specific JS PM, skip npm
      if (signal.name === 'npm' && seen.has('js-pm')) continue;

      if (signal.name !== 'npm') seen.add('js-pm');
    }

    // For pyproject.toml, check if it's poetry or another tool
    if (signal.configFile === 'pyproject.toml' && signal.name === 'poetry') {
      const content = await ctx.readFile('pyproject.toml');
      if (content && !content.includes('[tool.poetry]')) continue;
    }
    if (signal.configFile === 'pyproject.toml' && signal.name === 'uv') {
      const content = await ctx.readFile('pyproject.toml');
      const hasUvLock = ctx.fileExists('uv.lock');
      if (!hasUvLock && (!content || !content.includes('[tool.uv]'))) continue;
    }
    // pip (pyproject.toml) is a fallback — skip if we already detected a more specific Python PM
    if (signal.name === 'pip (pyproject.toml)') {
      if (seen.has('python-pm')) continue;
    }
    if (signal.configFile === 'pyproject.toml' && signal.name !== 'pip (pyproject.toml)') {
      seen.add('python-pm');
    }

    const lockFile = signal.lockFiles.find(lf => ctx.fileExists(lf));
    const configFile = signal.configFile.includes('*')
      ? ctx.getFilesMatching(signal.configFile)[0] ?? signal.configFile
      : signal.configFile;

    const key = `${signal.name}:${configFile}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push({
        name: signal.name,
        lockFile: lockFile ?? undefined,
        configFile,
      });
    }
  }

  return results;
}

import * as fs from 'node:fs';
import * as path from 'node:path';
import fg from 'fast-glob';
import ignore from 'ignore';
import type { AnalyzerContext } from './types.js';

const DEFAULT_IGNORE = [
  'node_modules',
  '.git',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.tox',
  '.nox',
  '.venv',
  'venv',
  '.env',
  'dist',
  'build',
  'target',
  '.next',
  '.nuxt',
  '.output',
  'coverage',
  '.cache',
  '.parcel-cache',
  '.turbo',
  '.repopilot',
  '*.min.js',
  '*.min.css',
  '*.map',
  '*.lock',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'composer.lock',
];

// Files we still want to detect even though they're in default ignore
const LOCK_FILES_TO_DETECT = [
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'composer.lock',
];

export async function scanRepository(repoPath: string): Promise<{
  fileTree: string[];
  fileCount: number;
  directoryCount: number;
}> {
  const absPath = path.resolve(repoPath);

  // Load .gitignore if present
  const ig = (ignore as unknown as { default: typeof ignore }).default();
  const gitignorePath = path.join(absPath, '.gitignore');
  if (fs.existsSync(gitignorePath)) {
    const gitignoreContent = fs.readFileSync(gitignorePath, 'utf-8');
    ig.add(gitignoreContent);
  }
  ig.add(DEFAULT_IGNORE);

  const files = await fg('**/*', {
    cwd: absPath,
    dot: true,
    onlyFiles: true,
    ignore: DEFAULT_IGNORE.map(p => p.includes('.') && !p.includes('/') && !p.startsWith('*') ? p : `**/${p}/**`),
    suppressErrors: true,
    followSymbolicLinks: false,
  });

  // Also check for lock files at root level (we need to know they exist)
  const lockFilesPresent: string[] = [];
  for (const lf of LOCK_FILES_TO_DETECT) {
    if (fs.existsSync(path.join(absPath, lf))) {
      lockFilesPresent.push(lf);
    }
  }

  // Add lock files to the tree if not already there
  const fileSet = new Set(files);
  for (const lf of lockFilesPresent) {
    if (!fileSet.has(lf)) {
      files.push(lf);
      fileSet.add(lf);
    }
  }

  // Filter through gitignore (but keep important config files)
  const filtered = files.filter(f => {
    if (LOCK_FILES_TO_DETECT.includes(f)) return true;
    try {
      return !ig.ignores(f);
    } catch {
      return true;
    }
  });

  filtered.sort();

  const directories = new Set<string>();
  for (const f of filtered) {
    const dir = path.dirname(f);
    if (dir !== '.') {
      const parts = dir.split('/');
      for (let i = 1; i <= parts.length; i++) {
        directories.add(parts.slice(0, i).join('/'));
      }
    }
  }

  return {
    fileTree: filtered,
    fileCount: filtered.length,
    directoryCount: directories.size,
  };
}

export function createAnalyzerContext(repoPath: string, fileTree: string[]): AnalyzerContext {
  const absPath = path.resolve(repoPath);
  const fileSet = new Set(fileTree);

  return {
    repoPath: absPath,
    fileTree,
    fileSet,

    async readFile(relativePath: string): Promise<string | null> {
      try {
        const fullPath = path.join(absPath, relativePath);
        return await fs.promises.readFile(fullPath, 'utf-8');
      } catch {
        return null;
      }
    },

    fileExists(relativePath: string): boolean {
      return fileSet.has(relativePath);
    },

    getFilesMatching(pattern: string): string[] {
      const regex = globToRegex(pattern);
      return fileTree.filter(f => regex.test(f));
    },
  };
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '{{GLOBSTAR}}')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\{\{GLOBSTAR\}\}/g, '.*');
  return new RegExp(`^${escaped}$`);
}

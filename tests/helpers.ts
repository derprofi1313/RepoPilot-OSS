import * as path from 'node:path';
import { createAnalyzerContext } from '../src/scanner.js';
import { scanRepository } from '../src/scanner.js';
import type { AnalyzerContext } from '../src/types.js';

export const FIXTURES_DIR = path.join(import.meta.dirname, 'fixtures');

export function fixturePath(name: string): string {
  return path.join(FIXTURES_DIR, name);
}

export async function fixtureContext(name: string): Promise<AnalyzerContext> {
  const repoPath = fixturePath(name);
  const { fileTree } = await scanRepository(repoPath);
  return createAnalyzerContext(repoPath, fileTree);
}

export function createMockContext(files: Record<string, string>): AnalyzerContext {
  const fileTree = Object.keys(files).sort();
  const fileSet = new Set(fileTree);

  return {
    repoPath: FIXTURES_DIR,
    fileTree,
    fileSet,
    async readFile(relativePath: string): Promise<string | null> {
      return files[relativePath] ?? null;
    },
    fileExists(relativePath: string): boolean {
      return fileSet.has(relativePath);
    },
    getFilesMatching(pattern: string): string[] {
      const regex = globToRegex(pattern);
      return fileTree.filter(file => regex.test(file));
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

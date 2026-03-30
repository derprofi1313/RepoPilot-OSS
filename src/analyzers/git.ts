import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { Finding } from '../types.js';

export interface GitAnalysis {
  hasGit: boolean;
  defaultBranch: Finding<string> | null;
  recentCommitCount: number | undefined;
}

export function analyzeGit(repoPath: string): GitAnalysis {
  const gitDir = path.join(repoPath, '.git');
  const hasGit = fs.existsSync(gitDir);

  if (!hasGit) {
    return { hasGit: false, defaultBranch: null, recentCommitCount: undefined };
  }

  const defaultBranch = detectDefaultBranch(repoPath);
  const recentCommitCount = countRecentCommits(repoPath);

  return { hasGit, defaultBranch, recentCommitCount };
}

function detectDefaultBranch(repoPath: string): Finding<string> | null {
  // Prefer the remote default branch when it is available.
  try {
    const result = execFileSync('git', ['symbolic-ref', 'refs/remotes/origin/HEAD'], {
      cwd: repoPath,
      encoding: 'utf-8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    const branch = result.replace('refs/remotes/origin/', '');
    if (branch) {
      return {
        value: branch,
        confidence: 'high',
        source: 'git symbolic-ref refs/remotes/origin/HEAD',
      };
    }
  } catch { /* ignore */ }

  // Check for common branch names in refs
  try {
    const refsPath = path.join(repoPath, '.git', 'refs', 'heads');
    if (fs.existsSync(refsPath)) {
      const branches = fs.readdirSync(refsPath);
      if (branches.includes('main')) {
        return { value: 'main', confidence: 'medium', source: '.git/refs/heads' };
      }
      if (branches.includes('master')) {
        return { value: 'master', confidence: 'medium', source: '.git/refs/heads' };
      }
    }
  } catch { /* ignore */ }

  // Fall back to the current branch only when no stronger default-branch signal exists.
  try {
    const headPath = path.join(repoPath, '.git', 'HEAD');
    const headContent = fs.readFileSync(headPath, 'utf-8').trim();
    const match = headContent.match(/^ref: refs\/heads\/(.+)$/);
    if (match) {
      return {
        value: match[1],
        confidence: 'medium',
        source: '.git/HEAD',
        note: 'Current branch detected from HEAD; may not be the default branch',
      };
    }
  } catch { /* ignore */ }

  return null;
}

function countRecentCommits(repoPath: string): number | undefined {
  try {
    const result = execFileSync('git', ['rev-list', '--count', '--since=30 days ago', 'HEAD'], {
      cwd: repoPath,
      encoding: 'utf-8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    return parseInt(result, 10) || undefined;
  } catch {
    return undefined;
  }
}

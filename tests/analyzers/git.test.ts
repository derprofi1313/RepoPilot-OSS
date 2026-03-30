import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { analyzeGit } from '../../src/analyzers/git.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('analyzeGit', () => {
  it('prefers the canonical main branch over the checked-out feature branch', () => {
    const repoPath = createTempGitRepo();

    execFileSync('git', ['branch', '-M', 'main'], { cwd: repoPath, stdio: 'ignore' });
    execFileSync('git', ['checkout', '-b', 'feature/release-ready'], { cwd: repoPath, stdio: 'ignore' });

    const result = analyzeGit(repoPath);

    expect(result.defaultBranch).not.toBeNull();
    expect(result.defaultBranch!.value).toBe('main');
    expect(result.defaultBranch!.source).toBe('.git/refs/heads');
  });
});

function createTempGitRepo(): string {
  const repoPath = fs.mkdtempSync(path.join(os.tmpdir(), 'repopilot-git-test-'));
  tempDirs.push(repoPath);

  execFileSync('git', ['init'], { cwd: repoPath, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'RepoPilot Test'], { cwd: repoPath, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoPath, stdio: 'ignore' });

  fs.writeFileSync(path.join(repoPath, 'README.md'), '# temp repo\n');
  execFileSync('git', ['add', '.'], { cwd: repoPath, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoPath, stdio: 'ignore' });

  return repoPath;
}
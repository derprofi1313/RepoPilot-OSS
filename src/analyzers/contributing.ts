import type { AnalyzerContext, ContributingInfo, Finding } from '../types.js';

export async function analyzeContributing(ctx: AnalyzerContext): Promise<ContributingInfo> {
  const hasContributingGuide = ctx.fileExists('CONTRIBUTING.md') ||
    ctx.fileExists('CONTRIBUTING.rst') ||
    ctx.fileExists('.github/CONTRIBUTING.md');

  const hasPrTemplate = ctx.fileExists('.github/pull_request_template.md') ||
    ctx.fileExists('.github/PULL_REQUEST_TEMPLATE.md') ||
    ctx.fileTree.some(f => f.startsWith('.github/PULL_REQUEST_TEMPLATE/'));

  const hasIssueTemplates = ctx.fileExists('.github/ISSUE_TEMPLATE.md') ||
    ctx.fileTree.some(f => f.startsWith('.github/ISSUE_TEMPLATE/'));

  const hasCodeOwners = ctx.fileExists('CODEOWNERS') ||
    ctx.fileExists('.github/CODEOWNERS') ||
    ctx.fileExists('docs/CODEOWNERS');

  const branchStrategy = await detectBranchStrategy(ctx);

  return {
    hasContributingGuide,
    hasPrTemplate,
    hasIssueTemplates,
    hasCodeOwners,
    branchStrategy: branchStrategy ?? undefined,
  };
}

async function detectBranchStrategy(_ctx: AnalyzerContext): Promise<Finding<string> | null> {
  // Check CI config for branch patterns
  const workflows = _ctx.getFilesMatching('.github/workflows/*.yml')
    .concat(_ctx.getFilesMatching('.github/workflows/*.yaml'));

  for (const wf of workflows) {
    const content = await _ctx.readFile(wf);
    if (!content) continue;

    if (content.includes('develop') && content.includes('main')) {
      return {
        value: 'git-flow (main + develop branches)',
        confidence: 'medium',
        source: wf,
        note: 'Inferred from CI triggers on both main and develop branches',
      };
    }
    if (content.includes('release/') || content.includes('release-')) {
      return {
        value: 'release branches',
        confidence: 'medium',
        source: wf,
        note: 'Inferred from CI triggers on release branch patterns',
      };
    }
  }

  // Check for common branch protection patterns in CONTRIBUTING docs
  if (_ctx.fileExists('CONTRIBUTING.md')) {
    const content = await _ctx.readFile('CONTRIBUTING.md');
    if (content) {
      if (content.toLowerCase().includes('trunk-based') || content.toLowerCase().includes('trunk based')) {
        return { value: 'trunk-based development', confidence: 'medium', source: 'CONTRIBUTING.md' };
      }
      if (content.toLowerCase().includes('git flow') || content.toLowerCase().includes('gitflow')) {
        return { value: 'git-flow', confidence: 'medium', source: 'CONTRIBUTING.md' };
      }
    }
  }

  return null;
}

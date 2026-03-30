import type { AnalyzerContext, DocInfo } from '../types.js';

interface DocSignal {
  patterns: string[];
  type: DocInfo['type'];
}

const DOC_SIGNALS: DocSignal[] = [
  { patterns: ['README.md', 'README.rst', 'README.txt', 'README', 'readme.md'], type: 'readme' },
  { patterns: ['CONTRIBUTING.md', 'CONTRIBUTING.rst', 'CONTRIBUTING', '.github/CONTRIBUTING.md'], type: 'contributing' },
  { patterns: ['CHANGELOG.md', 'CHANGELOG.rst', 'CHANGELOG', 'CHANGES.md', 'HISTORY.md', 'NEWS.md'], type: 'changelog' },
  { patterns: ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'LICENCE.md', 'COPYING'], type: 'license' },
  { patterns: ['CODE_OF_CONDUCT.md', '.github/CODE_OF_CONDUCT.md'], type: 'code-of-conduct' },
  { patterns: ['SECURITY.md', '.github/SECURITY.md'], type: 'security' },
  { patterns: ['ARCHITECTURE.md', 'docs/architecture.md', 'docs/ARCHITECTURE.md', 'DESIGN.md'], type: 'architecture' },
  { patterns: ['API.md', 'docs/api.md', 'docs/API.md'], type: 'api' },
];

export function analyzeDocs(ctx: AnalyzerContext): DocInfo[] {
  const results: DocInfo[] = [];
  const seen = new Set<string>();

  for (const signal of DOC_SIGNALS) {
    for (const pattern of signal.patterns) {
      if (ctx.fileExists(pattern) && !seen.has(signal.type)) {
        results.push({ file: pattern, type: signal.type });
        seen.add(signal.type);
        break;
      }
    }
  }

  // Also find docs in a docs/ directory
  const docFiles = ctx.fileTree.filter(f =>
    (f.startsWith('docs/') || f.startsWith('doc/')) &&
    (f.endsWith('.md') || f.endsWith('.rst') || f.endsWith('.txt'))
  );

  for (const file of docFiles) {
    if (!results.some(r => r.file === file)) {
      results.push({ file, type: 'other' });
    }
  }

  return results;
}

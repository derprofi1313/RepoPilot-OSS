import type { AnalyzerContext, Finding } from '../types.js';

export async function analyzeDescription(ctx: AnalyzerContext): Promise<Finding<string> | null> {
  // Try package.json description
  if (ctx.fileExists('package.json')) {
    const content = await ctx.readFile('package.json');
    if (content) {
      try {
        const parsed = JSON.parse(content);
        if (parsed.description && parsed.description.length > 10) {
          return {
            value: parsed.description,
            confidence: 'high',
            source: 'package.json description',
          };
        }
      } catch { /* ignore */ }
    }
  }

  // Try Cargo.toml description
  if (ctx.fileExists('Cargo.toml')) {
    const content = await ctx.readFile('Cargo.toml');
    if (content) {
      const match = content.match(/^description\s*=\s*"([^"]+)"/m);
      if (match && match[1].length > 10) {
        return {
          value: match[1],
          confidence: 'high',
          source: 'Cargo.toml description',
        };
      }
    }
  }

  // Try pyproject.toml description
  if (ctx.fileExists('pyproject.toml')) {
    const content = await ctx.readFile('pyproject.toml');
    if (content) {
      const match = content.match(/^description\s*=\s*"([^"]+)"/m);
      if (match && match[1].length > 10) {
        return {
          value: match[1],
          confidence: 'high',
          source: 'pyproject.toml description',
        };
      }
    }
  }

  // Try first meaningful line of README
  const readmeFiles = ['README.md', 'README.rst', 'README.txt', 'README'];
  for (const readme of readmeFiles) {
    if (ctx.fileExists(readme)) {
      const content = await ctx.readFile(readme);
      if (content) {
        const description = extractDescriptionFromReadme(content);
        if (description) {
          return {
            value: description,
            confidence: 'medium',
            source: `${readme} (first paragraph)`,
            note: 'Extracted from README — may not be a concise project description',
          };
        }
      }
      break;
    }
  }

  // Try go.mod module path as a weak signal
  if (ctx.fileExists('go.mod')) {
    const content = await ctx.readFile('go.mod');
    if (content) {
      const match = content.match(/^module\s+(.+)$/m);
      if (match) {
        return {
          value: `Go module: ${match[1]}`,
          confidence: 'low',
          source: 'go.mod module path',
          note: 'Only the module path was available — no description found',
        };
      }
    }
  }

  return null;
}

function extractDescriptionFromReadme(content: string): string | null {
  const lines = content.split('\n');
  let pastTitle = false;

  for (const line of lines) {
    const trimmed = line.trim();

    // Skip empty lines and badges
    if (!trimmed) continue;
    if (trimmed.startsWith('![') || trimmed.startsWith('[![')) continue;
    if (trimmed.startsWith('<img') || trimmed.startsWith('<p')) continue;

    // Skip the first heading (title)
    if (trimmed.startsWith('#') && !pastTitle) {
      pastTitle = true;
      continue;
    }

    // Skip underline-style headings
    if (/^[=-]+$/.test(trimmed)) {
      pastTitle = true;
      continue;
    }

    // After the title, grab the first real paragraph
    if (pastTitle && trimmed.length > 20 && !trimmed.startsWith('#') && !trimmed.startsWith('```')) {
      // Truncate very long descriptions
      if (trimmed.length > 200) {
        return trimmed.slice(0, 197) + '...';
      }
      return trimmed;
    }
  }

  return null;
}

import type { AnalyzerContext, LanguageInfo } from '../types.js';

const EXTENSION_MAP: Record<string, string> = {
  '.ts': 'TypeScript', '.tsx': 'TypeScript',
  '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  '.py': 'Python', '.pyi': 'Python',
  '.rs': 'Rust',
  '.go': 'Go',
  '.java': 'Java',
  '.kt': 'Kotlin', '.kts': 'Kotlin',
  '.swift': 'Swift',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.cs': 'C#',
  '.fs': 'F#', '.fsx': 'F#',
  '.c': 'C', '.h': 'C',
  '.cpp': 'C++', '.cc': 'C++', '.cxx': 'C++', '.hpp': 'C++',
  '.scala': 'Scala',
  '.clj': 'Clojure', '.cljs': 'Clojure', '.cljc': 'Clojure',
  '.ex': 'Elixir', '.exs': 'Elixir',
  '.erl': 'Erlang', '.hrl': 'Erlang',
  '.hs': 'Haskell',
  '.lua': 'Lua',
  '.r': 'R', '.R': 'R',
  '.jl': 'Julia',
  '.dart': 'Dart',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
  '.sh': 'Shell', '.bash': 'Shell', '.zsh': 'Shell',
  '.ps1': 'PowerShell',
  '.sql': 'SQL',
  '.html': 'HTML', '.htm': 'HTML',
  '.css': 'CSS', '.scss': 'CSS', '.sass': 'CSS', '.less': 'CSS',
  '.zig': 'Zig',
  '.nim': 'Nim',
  '.ml': 'OCaml', '.mli': 'OCaml',
};

// Files we skip for language detection (configs, docs, data)
const SKIP_DIRS = new Set(['vendor', 'third_party', 'external', '.github', '.vscode', '.idea']);

export function analyzeLanguages(ctx: AnalyzerContext): {
  languages: LanguageInfo[];
  primaryLanguage: LanguageInfo | null;
} {
  const counts = new Map<string, { extensions: Set<string>; files: number }>();

  for (const file of ctx.fileTree) {
    const topDir = file.split('/')[0];
    if (SKIP_DIRS.has(topDir)) continue;

    const ext = getExtension(file);
    if (!ext) continue;

    const lang = EXTENSION_MAP[ext];
    if (!lang) continue;

    const existing = counts.get(lang);
    if (existing) {
      existing.extensions.add(ext);
      existing.files++;
    } else {
      counts.set(lang, { extensions: new Set([ext]), files: 1 });
    }
  }

  const totalFiles = Array.from(counts.values()).reduce((s, c) => s + c.files, 0);
  if (totalFiles === 0) {
    return { languages: [], primaryLanguage: null };
  }

  const languages: LanguageInfo[] = Array.from(counts.entries())
    .map(([name, data]) => ({
      name,
      percentage: Math.round((data.files / totalFiles) * 100),
      extensions: Array.from(data.extensions).sort(),
      fileCount: data.files,
    }))
    .sort((a, b) => b.fileCount - a.fileCount);

  return {
    languages,
    primaryLanguage: languages[0] ?? null,
  };
}

function getExtension(filePath: string): string | null {
  const base = filePath.split('/').pop() ?? '';
  const dotIndex = base.lastIndexOf('.');
  if (dotIndex <= 0) return null;
  return base.slice(dotIndex).toLowerCase();
}

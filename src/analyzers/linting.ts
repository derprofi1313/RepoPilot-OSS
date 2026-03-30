import type { AnalyzerContext, LintingInfo, Finding } from '../types.js';

interface LintSignal {
  tool: string;
  configFiles: string[];
  command?: Finding<string>;
}

const LINT_SIGNALS: LintSignal[] = [
  {
    tool: 'ESLint',
    configFiles: ['.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', '.eslintrc.yml', '.eslintrc.yaml', '.eslintrc', 'eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts'],
    command: { value: 'npx eslint .', confidence: 'medium', source: 'eslint config' },
  },
  {
    tool: 'Prettier',
    configFiles: ['.prettierrc', '.prettierrc.js', '.prettierrc.json', '.prettierrc.yml', '.prettierrc.yaml', '.prettierrc.cjs', '.prettierrc.mjs', '.prettierrc.toml', 'prettier.config.js', 'prettier.config.cjs', 'prettier.config.mjs'],
    command: { value: 'npx prettier --check .', confidence: 'medium', source: 'prettier config' },
  },
  {
    tool: 'Biome',
    configFiles: ['biome.json', 'biome.jsonc'],
    command: { value: 'npx biome check .', confidence: 'high', source: 'biome config' },
  },
  {
    tool: 'Ruff',
    configFiles: ['ruff.toml', '.ruff.toml', 'pyproject.toml'],
    command: { value: 'ruff check .', confidence: 'high', source: 'ruff config' },
  },
  {
    tool: 'Black',
    configFiles: ['pyproject.toml'],
    command: { value: 'black --check .', confidence: 'medium', source: 'pyproject.toml' },
  },
  {
    tool: 'Flake8',
    configFiles: ['.flake8', 'setup.cfg', 'tox.ini'],
    command: { value: 'flake8', confidence: 'medium', source: 'flake8 config' },
  },
  {
    tool: 'mypy',
    configFiles: ['mypy.ini', '.mypy.ini', 'pyproject.toml'],
    command: { value: 'mypy .', confidence: 'medium', source: 'mypy config' },
  },
  {
    tool: 'Clippy',
    configFiles: ['Cargo.toml'],
    command: { value: 'cargo clippy', confidence: 'high', source: 'Cargo.toml' },
  },
  {
    tool: 'golangci-lint',
    configFiles: ['.golangci.yml', '.golangci.yaml', '.golangci.json', '.golangci.toml'],
    command: { value: 'golangci-lint run', confidence: 'high', source: 'golangci-lint config' },
  },
  {
    tool: 'RuboCop',
    configFiles: ['.rubocop.yml'],
    command: { value: 'rubocop', confidence: 'high', source: '.rubocop.yml' },
  },
  {
    tool: 'StyleCop',
    configFiles: ['stylecop.json', '.stylecop'],
  },
  {
    tool: 'Stylelint',
    configFiles: ['.stylelintrc', '.stylelintrc.json', '.stylelintrc.yml', '.stylelintrc.js', 'stylelint.config.js', 'stylelint.config.cjs', 'stylelint.config.mjs'],
    command: { value: 'npx stylelint "**/*.css"', confidence: 'medium', source: 'stylelint config' },
  },
];

export async function analyzeLinting(ctx: AnalyzerContext): Promise<LintingInfo[]> {
  const results: LintingInfo[] = [];

  for (const signal of LINT_SIGNALS) {
    const configFile = signal.configFiles.find(f => ctx.fileExists(f));
    if (!configFile) continue;

    // Special cases: some config files are shared
    if (signal.tool === 'Black' && configFile === 'pyproject.toml') {
      const content = await ctx.readFile('pyproject.toml');
      if (!content || !content.includes('[tool.black]')) continue;
    }
    if (signal.tool === 'Ruff' && configFile === 'pyproject.toml') {
      const content = await ctx.readFile('pyproject.toml');
      if (!content || !content.includes('[tool.ruff]')) continue;
    }
    if (signal.tool === 'Flake8' && (configFile === 'setup.cfg' || configFile === 'tox.ini')) {
      const content = await ctx.readFile(configFile);
      if (!content || !content.includes('[flake8]')) continue;
    }
    if (signal.tool === 'mypy' && configFile === 'pyproject.toml') {
      const content = await ctx.readFile('pyproject.toml');
      if (!content || !content.includes('[tool.mypy]')) continue;
    }
    if (signal.tool === 'Clippy') {
      // Clippy is always available for Rust projects, but only list it if there's Rust code
      const hasRust = ctx.fileTree.some(f => f.endsWith('.rs'));
      if (!hasRust) continue;
    }

    // Try to find a matching npm script for this specific tool
    let command = signal.command;
    if (ctx.fileExists('package.json')) {
      const pkg = await ctx.readFile('package.json');
      if (pkg) {
        try {
          const parsed = JSON.parse(pkg);
          const scripts = parsed.scripts ?? {};

          // Map tools to their likely npm scripts
          if (signal.tool === 'ESLint' || signal.tool === 'Biome') {
            // ESLint/Biome likely own the "lint" script
            if (scripts.lint) {
              const lintCmd = scripts.lint as string;
              const toolName = signal.tool === 'ESLint' ? 'eslint' : 'biome';
              if (lintCmd.includes(toolName)) {
                command = { value: 'npm run lint', confidence: 'high', source: 'package.json scripts.lint' };
              }
            }
          } else if (signal.tool === 'Prettier') {
            // Prettier usually has a "format" or "format:check" script, not "lint"
            if (scripts['format:check']) {
              command = { value: 'npm run format:check', confidence: 'high', source: 'package.json scripts.format:check' };
            } else if (scripts.format) {
              const fmtCmd = scripts.format as string;
              if (fmtCmd.includes('prettier')) {
                command = { value: 'npm run format', confidence: 'high', source: 'package.json scripts.format' };
              }
            }
            // Don't fall back to "npm run lint" for Prettier — it's a formatter, not a linter
          } else if (signal.tool === 'Stylelint') {
            if (scripts['lint:css'] || scripts['lint:styles']) {
              const scriptName = scripts['lint:css'] ? 'lint:css' : 'lint:styles';
              command = { value: `npm run ${scriptName}`, confidence: 'high', source: `package.json scripts.${scriptName}` };
            }
          }
        } catch { /* ignore */ }
      }
    }

    results.push({
      tool: signal.tool,
      configFile,
      command: command ?? undefined,
    });
  }

  return results;
}

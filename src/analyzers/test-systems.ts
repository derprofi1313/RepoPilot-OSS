import type { AnalyzerContext, TestSystemInfo, Finding } from '../types.js';

interface TestSignal {
  framework: string;
  configFiles: string[];
  testDirPatterns: string[];
  defaultCommands: Finding<string>[];
}

const TEST_SIGNALS: TestSignal[] = [
  {
    framework: 'vitest',
    configFiles: ['vitest.config.ts', 'vitest.config.js', 'vitest.config.mts'],
    testDirPatterns: ['tests', 'test', 'src/**/*.test.*', '__tests__'],
    defaultCommands: [{ value: 'npx vitest run', confidence: 'high', source: 'vitest.config' }],
  },
  {
    framework: 'jest',
    configFiles: ['jest.config.js', 'jest.config.ts', 'jest.config.mjs', 'jest.config.cjs'],
    testDirPatterns: ['__tests__', 'tests', 'test'],
    defaultCommands: [{ value: 'npx jest', confidence: 'high', source: 'jest.config' }],
  },
  {
    framework: 'mocha',
    configFiles: ['.mocharc.yml', '.mocharc.yaml', '.mocharc.js', '.mocharc.json'],
    testDirPatterns: ['test', 'tests'],
    defaultCommands: [{ value: 'npx mocha', confidence: 'high', source: '.mocharc' }],
  },
  {
    framework: 'pytest',
    configFiles: ['pytest.ini', 'pyproject.toml', 'setup.cfg', 'conftest.py'],
    testDirPatterns: ['tests', 'test'],
    defaultCommands: [{ value: 'pytest', confidence: 'high', source: 'pytest config' }],
  },
  {
    framework: 'unittest',
    configFiles: [],
    testDirPatterns: ['tests', 'test'],
    defaultCommands: [{ value: 'python -m unittest discover', confidence: 'medium', source: 'test directory structure' }],
  },
  {
    framework: 'cargo test',
    configFiles: ['Cargo.toml'],
    testDirPatterns: ['tests'],
    defaultCommands: [{ value: 'cargo test', confidence: 'high', source: 'Cargo.toml' }],
  },
  {
    framework: 'go test',
    configFiles: ['go.mod'],
    testDirPatterns: [],
    defaultCommands: [{ value: 'go test ./...', confidence: 'high', source: 'go.mod' }],
  },
  {
    framework: 'rspec',
    configFiles: ['.rspec', 'spec/spec_helper.rb'],
    testDirPatterns: ['spec'],
    defaultCommands: [{ value: 'bundle exec rspec', confidence: 'high', source: '.rspec' }],
  },
  {
    framework: 'minitest',
    configFiles: [],
    testDirPatterns: ['test'],
    defaultCommands: [{ value: 'bundle exec rake test', confidence: 'medium', source: 'test directory' }],
  },
  {
    framework: 'JUnit',
    configFiles: ['pom.xml'],
    testDirPatterns: ['src/test'],
    defaultCommands: [{ value: 'mvn test', confidence: 'high', source: 'pom.xml' }],
  },
  {
    framework: 'ExUnit',
    configFiles: ['mix.exs'],
    testDirPatterns: ['test'],
    defaultCommands: [{ value: 'mix test', confidence: 'high', source: 'mix.exs' }],
  },
  {
    framework: 'PHPUnit',
    configFiles: ['phpunit.xml', 'phpunit.xml.dist'],
    testDirPatterns: ['tests'],
    defaultCommands: [{ value: './vendor/bin/phpunit', confidence: 'high', source: 'phpunit.xml' }],
  },
];

export async function analyzeTestSystems(ctx: AnalyzerContext): Promise<TestSystemInfo[]> {
  const results: TestSystemInfo[] = [];
  const foundFrameworks = new Set<string>();

  for (const signal of TEST_SIGNALS) {
    const configFile = signal.configFiles.find(f => ctx.fileExists(f));
    const effectiveConfigFile = await detectFrameworkConfig(ctx, signal, configFile);
    if (!effectiveConfigFile) continue;

    if (foundFrameworks.has(signal.framework)) continue;
    foundFrameworks.add(signal.framework);

    // Also try to detect test command from package.json scripts
    const commands = [...signal.defaultCommands];
    if (ctx.fileExists('package.json') && signal.framework !== 'cargo test' && signal.framework !== 'go test') {
      const pkg = await ctx.readFile('package.json');
      if (pkg) {
        try {
          const parsed = JSON.parse(pkg);
          if (parsed.scripts?.test && parsed.scripts.test !== 'echo "Error: no test specified" && exit 1') {
            commands.unshift({
              value: 'npm test',
              confidence: 'high',
              source: 'package.json scripts.test',
              note: `Runs: ${parsed.scripts.test}`,
            });
          }
        } catch { /* ignore */ }
      }
    }

    // Find actual test directories
    const testDirs: string[] = [];
    for (const pattern of signal.testDirPatterns) {
      if (pattern.includes('*')) {
        const matches = ctx.getFilesMatching(pattern);
        if (matches.length > 0) {
          testDirs.push(pattern);
        }
      } else {
        const hasDir = ctx.fileTree.some(f => f.startsWith(pattern + '/'));
        if (hasDir) {
          testDirs.push(pattern);
        }
      }
    }

    results.push({
      framework: signal.framework,
      configFile: effectiveConfigFile,
      testCommands: commands,
      testDirectories: testDirs,
    });
  }

  return results;
}

async function detectFrameworkConfig(
  ctx: AnalyzerContext,
  signal: TestSignal,
  configFile: string | undefined,
): Promise<string | undefined> {
  if (signal.framework === 'pytest') {
    if (!configFile) return undefined;
    if (configFile === 'pytest.ini' || configFile === 'conftest.py') return configFile;

    const content = await ctx.readFile(configFile);
    if (!content) return undefined;

    if (configFile === 'pyproject.toml') {
      return /\[tool\.pytest(?:\.|\])/i.test(content) ? configFile : undefined;
    }

    if (configFile === 'setup.cfg') {
      return /\[tool:pytest\]/i.test(content) ? configFile : undefined;
    }

    return undefined;
  }

  if (configFile) return configFile;

  if (signal.framework === 'jest') {
    const pkg = await ctx.readFile('package.json');
    if (!pkg) return undefined;

    try {
      const parsed = JSON.parse(pkg);
      return parsed.jest || parsed.devDependencies?.jest || parsed.dependencies?.jest ? 'package.json' : undefined;
    } catch {
      return undefined;
    }
  }

  if (signal.framework === 'vitest') {
    const pkg = await ctx.readFile('package.json');
    if (!pkg) return undefined;

    try {
      const parsed = JSON.parse(pkg);
      return parsed.devDependencies?.vitest || parsed.dependencies?.vitest ? 'package.json' : undefined;
    } catch {
      return undefined;
    }
  }

  return undefined;
}

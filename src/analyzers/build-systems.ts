import type { AnalyzerContext, BuildSystemInfo, Finding } from '../types.js';

interface BuildSignal {
  name: string;
  configFiles: string[];
  defaultCommands: Finding<string>[];
}

const BUILD_SIGNALS: BuildSignal[] = [
  {
    name: 'npm scripts',
    configFiles: ['package.json'],
    defaultCommands: [
      { value: 'npm run build', confidence: 'medium', source: 'package.json' },
    ],
  },
  {
    name: 'Make',
    configFiles: ['Makefile', 'makefile', 'GNUmakefile'],
    defaultCommands: [
      { value: 'make', confidence: 'medium', source: 'Makefile' },
    ],
  },
  {
    name: 'CMake',
    configFiles: ['CMakeLists.txt'],
    defaultCommands: [
      { value: 'cmake --build .', confidence: 'medium', source: 'CMakeLists.txt' },
    ],
  },
  {
    name: 'Cargo',
    configFiles: ['Cargo.toml'],
    defaultCommands: [
      { value: 'cargo build', confidence: 'high', source: 'Cargo.toml' },
    ],
  },
  {
    name: 'Go',
    configFiles: ['go.mod'],
    defaultCommands: [
      { value: 'go build ./...', confidence: 'high', source: 'go.mod' },
    ],
  },
  {
    name: 'Maven',
    configFiles: ['pom.xml'],
    defaultCommands: [
      { value: 'mvn compile', confidence: 'high', source: 'pom.xml' },
    ],
  },
  {
    name: 'Gradle',
    configFiles: ['build.gradle', 'build.gradle.kts'],
    defaultCommands: [
      { value: './gradlew build', confidence: 'high', source: 'build.gradle' },
    ],
  },
  {
    name: 'Mix',
    configFiles: ['mix.exs'],
    defaultCommands: [
      { value: 'mix compile', confidence: 'high', source: 'mix.exs' },
    ],
  },
  {
    name: 'Bazel',
    configFiles: ['BUILD', 'BUILD.bazel', 'WORKSPACE', 'WORKSPACE.bazel'],
    defaultCommands: [
      { value: 'bazel build //...', confidence: 'medium', source: 'WORKSPACE' },
    ],
  },
];

export async function analyzeBuildSystems(ctx: AnalyzerContext): Promise<BuildSystemInfo[]> {
  const results: BuildSystemInfo[] = [];

  for (const signal of BUILD_SIGNALS) {
    const found = signal.configFiles.find(f => ctx.fileExists(f));
    if (!found) continue;

    const commands = [...signal.defaultCommands];

    // Try to extract actual build scripts from package.json
    if (signal.name === 'npm scripts') {
      const content = await ctx.readFile('package.json');
      if (content) {
        try {
          const pkg = JSON.parse(content);
          const scripts = pkg.scripts ?? {};
          const buildCommands: Finding<string>[] = [];

          if (scripts.build) {
            buildCommands.push({
              value: `npm run build`,
              confidence: 'high',
              source: 'package.json scripts.build',
              note: `Runs: ${scripts.build}`,
            });
          }
          if (scripts.compile) {
            buildCommands.push({
              value: `npm run compile`,
              confidence: 'high',
              source: 'package.json scripts.compile',
            });
          }

          if (buildCommands.length > 0) {
            commands.length = 0;
            commands.push(...buildCommands);
          }
        } catch {
          // malformed package.json, keep defaults
        }
      }
    }

    results.push({
      name: signal.name,
      configFile: found,
      buildCommands: commands,
    });
  }

  return results;
}

import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { analyze } from './pipeline.js';
import { generateClaudeMd, generateReportMd, generateReportJson, generateExplainRepo, getAITargetInfo, getAvailableTargets } from './generators/index.js';
import type { AITarget } from './generators/index.js';
import {
  saveAIConfig,
  resetAIConfig,
  maskApiKey,
  isValidProvider,
  runDiagnostics,
  getEffectiveConfig,
  AI_PROVIDERS,
} from './ai/index.js';
import type { AIProviderConfig, AIProviderName } from './ai/index.js';

const VERSION = '1.0.0';

const program = new Command();

program
  .name('repopilot')
  .description('Hybrid repository-intelligence system with evidence packs, contradiction detection, and optional AI synthesis')
  .version(VERSION);

program
  .command('scan')
  .description('Analyze a repository and generate agent-ready workspace files')
  .argument('[path]', 'Path to the repository to analyze', '.')
  .option('-o, --output <dir>', 'Output directory name', '.repopilot')
  .option('--claude-md', 'Also write the agent instruction file to the repo root', false)
  .option('--overwrite', 'Overwrite existing output files', false)
  .option('--json', 'Output only the JSON report to stdout', false)
  .option('--explain', 'Output only the "Explain This Repo" report to stdout', false)
  .option('--quiet', 'Suppress progress output', false)
  .option('--target <ai>', `AI target: ${getAvailableTargets().join(', ')}`, 'claude')
  .option('--ai', 'Enable AI-assisted analysis using configured provider', false)
  .option('--ai-provider <provider>', 'AI provider (openai, anthropic, google, openrouter)')
  .option('--ai-key <key>', 'AI API key (prefer env var REPOPILOT_AI_KEY instead)')
  .option('--ai-model <model>', 'AI model override')
  .action(async (repoPath: string, options: {
    output: string;
    claudeMd: boolean;
    overwrite: boolean;
    json: boolean;
    quiet: boolean;
    target: string;
    ai: boolean;
    aiProvider?: string;
    aiKey?: string;
    aiModel?: string;
    explain: boolean;
  }) => {
    const absRepoPath = path.resolve(repoPath);

    // Validate path
    if (!fs.existsSync(absRepoPath)) {
      console.error(chalk.red(`Error: Path does not exist: ${absRepoPath}`));
      process.exit(1);
    }

    if (!fs.statSync(absRepoPath).isDirectory()) {
      console.error(chalk.red(`Error: Not a directory: ${absRepoPath}`));
      process.exit(1);
    }

    // Validate target
    const validTargets = getAvailableTargets();
    const target = options.target as AITarget;
    if (!validTargets.includes(target)) {
      console.error(chalk.red(`Error: Unknown target "${target}". Available: ${validTargets.join(', ')}`));
      process.exit(1);
    }

    // Resolve AI config
    let aiConfig: AIProviderConfig | undefined;
    if (options.ai || options.aiProvider || options.aiKey) {
      if (options.aiProvider && options.aiKey) {
        // Inline config from CLI flags
        if (!isValidProvider(options.aiProvider)) {
          console.error(chalk.red(`Error: Unknown AI provider "${options.aiProvider}". Available: openai, anthropic, google, openrouter`));
          process.exit(1);
        }
        aiConfig = {
          provider: options.aiProvider as AIProviderName,
          apiKey: options.aiKey,
          model: options.aiModel,
        };
      } else {
        // Use stored or env config
        const effective = getEffectiveConfig();
        if (!effective) {
          console.error(chalk.red('Error: AI mode requested but no configuration found.'));
          console.error(chalk.yellow('Run "repopilot config" to set up AI provider, or pass --ai-provider and --ai-key flags.'));
          process.exit(1);
        }
        aiConfig = effective;
        if (options.aiModel) aiConfig.model = options.aiModel;
      }
    }

    const spinner = options.quiet || options.json || options.explain
      ? null
      : ora({ text: 'Starting analysis...', color: 'cyan' }).start();

    try {
      const result = await analyze(absRepoPath, {
        onProgress: (step) => {
          if (spinner) spinner.text = step;
        },
        aiConfig,
      });

      // Explain-only mode
      if (options.explain) {
        console.log(generateExplainRepo(result));
        return;
      }

      // JSON-only mode
      if (options.json) {
        const json = generateReportJson(result);
        console.log(json);
        return;
      }

      if (spinner) spinner.text = 'Generating output files';

      // Create output directory
      const outputDir = path.join(absRepoPath, options.output);
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }

      // Generate files
      const info = getAITargetInfo(target);
      const agentMd = generateClaudeMd(result, target);
      const reportMd = generateReportMd(result);
      const reportJson = generateReportJson(result);
      const explainRepo = generateExplainRepo(result);

      const files: Array<{ path: string; content: string; label: string }> = [
        { path: path.join(outputDir, info.filename), content: agentMd, label: info.filename },
        { path: path.join(outputDir, 'report.md'), content: reportMd, label: 'report.md' },
        { path: path.join(outputDir, 'report.json'), content: reportJson, label: 'report.json' },
        { path: path.join(outputDir, 'REPO-BRIEF.md'), content: explainRepo, label: 'REPO-BRIEF.md' },
      ];

      // Optionally write instruction file to repo root
      if (options.claudeMd) {
        files.push({
          path: path.join(absRepoPath, info.filename),
          content: agentMd,
          label: `${info.filename} (repo root)`,
        });
      }

      const written: string[] = [];
      const skipped: string[] = [];

      for (const file of files) {
        if (fs.existsSync(file.path) && !options.overwrite) {
          skipped.push(file.label);
        } else {
          fs.writeFileSync(file.path, content(file.content));
          written.push(file.label);
        }
      }

      if (spinner) spinner.succeed('Analysis complete');

      // Print summary
      console.log('');
      console.log(chalk.bold(`  RepoPilot scan: ${result.repoName}`));
      console.log(chalk.dim(`  ${result.fileCount} files, ${result.directoryCount} directories`));
      console.log('');

      if (result.aiAnalysis.enabled) {
        console.log(`  ${chalk.magenta('Mode:')} AI-assisted hybrid (${result.aiAnalysis.provider}/${result.aiAnalysis.model ?? 'default'})`);
      } else {
        console.log(`  ${chalk.cyan('Mode:')} Static analysis only`);
      }

      if (result.evidencePack) {
        console.log(`  ${chalk.cyan('Evidence pack:')} ${result.evidencePack.entries.length} files (~${result.evidencePack.totalTokenEstimate.toLocaleString()} tokens)`);
      }

      if (result.hybridVerdict) {
        const agreement = result.hybridVerdict.agreement ? 'agreement' : chalk.yellow('contradictions detected');
        console.log(`  ${chalk.cyan('Hybrid verdict:')} ${result.hybridVerdict.finalKind} (${agreement})`);
      }

      if (result.repositoryUnderstanding) {
        console.log(`  ${chalk.cyan('Repo kind:')} ${result.repositoryUnderstanding.repositoryKind} (${result.repositoryUnderstanding.architecturalConfidence})`);
      }

      if (result.languages.length > 0) {
        const langs = result.languages.slice(0, 3).map(l => l.name).join(', ');
        console.log(`  ${chalk.cyan('Languages:')} ${langs}`);
      }
      if (result.testSystems.length > 0) {
        const tests = result.testSystems.map(t => t.framework).join(', ');
        console.log(`  ${chalk.cyan('Testing:')} ${tests}`);
      }
      if (result.ci.length > 0) {
        const ciPlatforms = [...new Set(result.ci.map(c => c.platform))].join(', ');
        console.log(`  ${chalk.cyan('CI:')} ${ciPlatforms}`);
      }
      if (result.unknowns.length > 0) {
        console.log(`  ${chalk.yellow('Unknowns:')} ${result.unknowns.length} area(s) need confirmation`);
      }

      console.log('');

      if (written.length > 0) {
        console.log(chalk.green('  Written:'));
        for (const f of written) {
          console.log(chalk.green(`    + ${f}`));
        }
      }
      if (skipped.length > 0) {
        console.log(chalk.yellow('  Skipped (already exists, use --overwrite):'));
        for (const f of skipped) {
          console.log(chalk.yellow(`    ~ ${f}`));
        }
      }

      console.log('');
      console.log(chalk.dim(`  Output: ${path.relative(process.cwd(), outputDir)}/`));
      if (options.claudeMd) {
        console.log(chalk.dim(`  Also: ${info.filename} in repo root`));
      }
      console.log('');

    } catch (error) {
      if (spinner) spinner.fail('Analysis failed');
      if (error instanceof Error) {
        console.error(chalk.red(`Error: ${error.message}`));
      }
      process.exit(1);
    }
  });

// AI configuration commands
program
  .command('config')
  .description('Configure AI provider for AI-assisted analysis')
  .action(async () => {
    console.log('');
    console.log(chalk.bold('  RepoPilot — AI Provider Configuration'));
    console.log('');

    const existing = getEffectiveConfig();
    if (existing) {
      console.log(chalk.dim(`  Current provider: ${existing.provider}`));
      console.log(chalk.dim(`  Current API key: ${maskApiKey(existing.apiKey)}`));
      console.log(chalk.dim(`  Current model: ${existing.model ?? '(default)'}`));
      console.log('');
    }

    console.log('  Available providers:');
    const providers = Object.entries(AI_PROVIDERS);
    for (const [key, info] of providers) {
      console.log(`    ${chalk.cyan(key)}: ${info.label} (default model: ${info.defaultModel})`);
    }
    console.log('');

    // Non-interactive mode: print instructions
    console.log(chalk.yellow('  To configure, use one of these methods:'));
    console.log('');
    console.log('  1. CLI flags:');
    console.log('     repopilot scan --ai --ai-provider openai --ai-key YOUR_KEY');
    console.log('');
    console.log('  2. Environment variables:');
    console.log('     set REPOPILOT_AI_PROVIDER=openai');
    console.log('     set REPOPILOT_AI_KEY=sk-...');
    console.log('     repopilot scan --ai');
    console.log('');
    console.log('  3. Interactive setup via run.bat');
    console.log('');
  });

program
  .command('config:set')
  .description('Set AI provider configuration')
  .requiredOption('--provider <name>', 'AI provider (openai, anthropic, google, openrouter)')
  .requiredOption('--key <key>', 'API key')
  .option('--model <model>', 'Model override')
  .action((options: { provider: string; key: string; model?: string }) => {
    if (!isValidProvider(options.provider)) {
      console.error(chalk.red(`Error: Unknown provider "${options.provider}". Available: openai, anthropic, google, openrouter`));
      process.exit(1);
    }

    saveAIConfig({
      provider: options.provider as AIProviderName,
      apiKey: options.key,
      model: options.model,
    });

    console.log(chalk.green(`AI provider configured: ${options.provider}`));
    console.log(chalk.dim(`API key: ${maskApiKey(options.key)}`));
    console.log(chalk.dim(`Model: ${options.model ?? '(default)'}`));
  });

program
  .command('config:reset')
  .description('Reset AI provider configuration')
  .action(() => {
    if (resetAIConfig()) {
      console.log(chalk.green('AI configuration has been reset.'));
    } else {
      console.log(chalk.yellow('No AI configuration found to reset.'));
    }
  });

program
  .command('doctor')
  .description('Run diagnostics on RepoPilot configuration')
  .action(() => {
    console.log('');
    console.log(chalk.bold('  RepoPilot — Diagnostics'));
    console.log('');

    const diagnostics = runDiagnostics();
    for (const line of diagnostics) {
      console.log(`  ${line}`);
    }

    console.log('');
    console.log(chalk.dim(`  Version: ${VERSION}`));
    console.log(chalk.dim(`  Node: ${process.version}`));
    console.log(chalk.dim(`  Platform: ${process.platform}`));
    console.log('');
  });

// Ensure the content ends with a newline
function content(s: string): string {
  return s.endsWith('\n') ? s : s + '\n';
}

program.parse();

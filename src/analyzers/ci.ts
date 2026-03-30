import { parse } from 'yaml';
import type { AnalyzerContext, CIInfo } from '../types.js';

interface CISignal {
  platform: string;
  configPatterns: string[];
}

const CI_SIGNALS: CISignal[] = [
  { platform: 'GitHub Actions', configPatterns: ['.github/workflows/*.yml', '.github/workflows/*.yaml'] },
  { platform: 'GitLab CI', configPatterns: ['.gitlab-ci.yml'] },
  { platform: 'CircleCI', configPatterns: ['.circleci/config.yml'] },
  { platform: 'Travis CI', configPatterns: ['.travis.yml'] },
  { platform: 'Jenkins', configPatterns: ['Jenkinsfile'] },
  { platform: 'Azure Pipelines', configPatterns: ['azure-pipelines.yml'] },
  { platform: 'Buildkite', configPatterns: ['.buildkite/pipeline.yml', '.buildkite/pipeline.yaml'] },
  { platform: 'Drone CI', configPatterns: ['.drone.yml'] },
  { platform: 'Bitbucket Pipelines', configPatterns: ['bitbucket-pipelines.yml'] },
  { platform: 'Woodpecker CI', configPatterns: ['.woodpecker.yml', '.woodpecker/*.yml'] },
  { platform: 'Taskfile', configPatterns: ['Taskfile.yml', 'Taskfile.yaml'] },
];

const GITHUB_EVENT_LABELS: Record<string, string> = {
  push: 'pushes',
  pull_request: 'pull requests',
  pull_request_target: 'pull request targets',
  workflow_dispatch: 'manual runs',
  schedule: 'scheduled runs',
  release: 'releases',
  workflow_call: 'workflow calls',
  merge_group: 'merge queue',
  issue_comment: 'issue comments',
  create: 'branch or tag creation',
  delete: 'branch or tag deletion',
};

interface TriggerInfo {
  keys: string[];
  summary?: string;
}

export async function analyzeCI(ctx: AnalyzerContext): Promise<CIInfo[]> {
  const results: CIInfo[] = [];

  for (const signal of CI_SIGNALS) {
    for (const pattern of signal.configPatterns) {
      const matches = pattern.includes('*')
        ? ctx.getFilesMatching(pattern)
        : ctx.fileExists(pattern) ? [pattern] : [];

      for (const configFile of matches) {
        const triggerInfo = await extractTriggerInfo(ctx, configFile, signal.platform);
        results.push({
          platform: signal.platform,
          configFile,
          triggerKeys: triggerInfo.keys.length > 0 ? triggerInfo.keys : undefined,
          triggerSummary: triggerInfo.summary,
        });
      }
    }
  }

  return results;
}

async function extractTriggerInfo(ctx: AnalyzerContext, configFile: string, platform: string): Promise<TriggerInfo> {
  const content = await ctx.readFile(configFile);
  if (!content) return { keys: [] };

  if (platform === 'GitHub Actions') {
    return extractGitHubTriggerInfo(content);
  }

  return {
    keys: [],
    summary: 'CI configuration detected.',
  };
}

function extractGitHubTriggerInfo(content: string): TriggerInfo {
  let onConfig: unknown;

  try {
    const parsed = parse(content) as { on?: unknown } | null;
    onConfig = parsed?.on;
  } catch {
    onConfig = undefined;
  }

  const normalized = normalizeOnConfig(onConfig);
  if (normalized.keys.length > 0) {
    return {
      keys: normalized.keys,
      summary: summarizeGitHubEvents(normalized.keys, normalized.details),
    };
  }

  // Fallback: minimal regex extraction if YAML parse fails.
  const fallbackKeys: string[] = [];

  const inlineMatch = content.match(/^on:\s*\[([^\]]+)\]/m);
  if (inlineMatch) {
    for (const part of inlineMatch[1].split(',')) {
      const key = part.trim();
      if (key) fallbackKeys.push(key);
    }
  }

  const singleMatch = content.match(/^on:\s+([\w-]+)\s*$/m);
  if (singleMatch) {
    fallbackKeys.push(singleMatch[1]);
  }

  if (fallbackKeys.length > 0) {
    const unique = [...new Set(fallbackKeys)];
    return {
      keys: unique,
      summary: summarizeGitHubEvents(unique, new Map()),
    };
  }

  return {
    keys: [],
    summary: 'Workflow file detected; trigger extraction was inconclusive.',
  };
}

function normalizeOnConfig(onConfig: unknown): { keys: string[]; details: Map<string, unknown> } {
  const details = new Map<string, unknown>();

  if (!onConfig) return { keys: [], details };

  if (typeof onConfig === 'string') {
    return { keys: [onConfig], details };
  }

  if (Array.isArray(onConfig)) {
    const keys = onConfig
      .filter((item): item is string => typeof item === 'string')
      .map(item => item.trim())
      .filter(Boolean);
    return { keys: [...new Set(keys)], details };
  }

  if (typeof onConfig === 'object') {
    for (const [key, value] of Object.entries(onConfig as Record<string, unknown>)) {
      details.set(key, value);
    }
    const keys = [...details.keys()];
    return { keys, details };
  }

  return { keys: [], details };
}

function summarizeGitHubEvents(keys: string[], details: Map<string, unknown>): string {
  if (keys.length === 0) {
    return 'Workflow file detected; trigger extraction was inconclusive.';
  }

  const descriptions = keys.map(key => summarizeSingleGitHubEvent(key, details.get(key)));

  if (descriptions.length === 1) {
    return `Runs on ${descriptions[0]}.`;
  }

  if (descriptions.length === 2) {
    return `Runs on ${descriptions[0]} and ${descriptions[1]}.`;
  }

  const leading = descriptions.slice(0, -1).join(', ');
  const trailing = descriptions[descriptions.length - 1];
  return `Runs on ${leading}, and ${trailing}.`;
}

function summarizeSingleGitHubEvent(event: string, config: unknown): string {
  const label = GITHUB_EVENT_LABELS[event] ?? humanizeEvent(event);

  if (event === 'push' || event === 'pull_request' || event === 'pull_request_target') {
    const qualifier = summarizeBranchQualifier(config);
    if (qualifier) return `${label} ${qualifier}`;
  }

  if (event === 'schedule' && Array.isArray(config)) {
    return config.length > 0 ? `${label} (${config.length} cron expression${config.length === 1 ? '' : 's'})` : label;
  }

  return label;
}

function summarizeBranchQualifier(config: unknown): string {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return '';

  const objectConfig = config as Record<string, unknown>;
  const branches = asStringArray(objectConfig.branches);
  const branchesIgnore = asStringArray(objectConfig['branches-ignore']);

  if (branches.length > 0) {
    return `for ${formatList(branches)}`;
  }

  if (branchesIgnore.length > 0) {
    return `except ${formatList(branchesIgnore)}`;
  }

  return '';
}

function asStringArray(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  }
  return [];
}

function formatList(values: string[]): string {
  if (values.length === 0) return '';
  if (values.length === 1) return `branch \`${values[0]}\``;
  if (values.length === 2) return `branches \`${values[0]}\` and \`${values[1]}\``;
  const leading = values.slice(0, -1).map(v => `\`${v}\``).join(', ');
  return `branches ${leading}, and \`${values[values.length - 1]}\``;
}

function humanizeEvent(event: string): string {
  return event
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

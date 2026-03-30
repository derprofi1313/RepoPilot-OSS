import type { AnalysisResult, SafeCommand, TrustEntry } from '../types.js';
import { collectNormalizedContradictions } from '../output-normalization.js';
import { renderAgentStrategyBlocks } from './render-helpers.js';

export type AITarget = 'claude' | 'cursor' | 'copilot' | 'codex' | 'windsurf' | 'generic';

export interface AITargetInfo {
  filename: string;
  label: string;
}

const AI_TARGETS: Record<AITarget, AITargetInfo> = {
  claude: { filename: 'CLAUDE.md', label: 'Claude Code' },
  cursor: { filename: '.cursorrules', label: 'Cursor' },
  copilot: { filename: 'COPILOT.md', label: 'GitHub Copilot' },
  codex: { filename: 'AGENTS.md', label: 'OpenAI Codex' },
  windsurf: { filename: '.windsurfrules', label: 'Windsurf' },
  generic: { filename: 'AI-INSTRUCTIONS.md', label: 'AI Agent' },
};

export function getAITargetInfo(target: AITarget): AITargetInfo {
  return AI_TARGETS[target];
}

export function getAvailableTargets(): AITarget[] {
  return Object.keys(AI_TARGETS) as AITarget[];
}

export function generateClaudeMd(result: AnalysisResult, target: AITarget = 'claude'): string {
  switch (target) {
    case 'claude':
      return renderClaudeFormat(result);
    case 'cursor':
    case 'windsurf':
      return renderRulesFormat(result, target);
    case 'copilot':
      return renderCopilotFormat(result);
    case 'codex':
      return renderCodexFormat(result);
    case 'generic':
      return renderGenericFormat(result);
  }
}

function renderClaudeFormat(result: AnalysisResult): string {
  const info = AI_TARGETS.claude;
  const sections: string[] = [];

  sections.push(renderClaudeHeader(result));
  sections.push(renderPurpose(result));
  sections.push(renderCodebaseFocus(result));
  sections.push(renderOperatingRules(result));
  sections.push(renderTrustSemantics(result));
  sections.push(renderValidationAndCommands(result));
  sections.push(renderRiskAndEscalation(result));
  sections.push(renderChangeImpact(result));
  sections.push(renderAgentEditStrategy(result));
  sections.push(renderFooter(result, info));

  return sections.filter(Boolean).join('\n\n');
}

function renderChangeImpact(result: AnalysisResult): string {
  if (!result.repositoryUnderstanding || !result.repositoryUnderstanding.changeImpactMap || result.repositoryUnderstanding.changeImpactMap.length === 0) return '';
  
  const lines = ['## Change Impact', ''];
  for (const item of result.repositoryUnderstanding.changeImpactMap.slice(0, 6)) {
    const reviewNote = item.maintainerReviewAdvised ? ' (maintainer review advised)' : '';
    lines.push(`### ${item.area}${reviewNote}`);
    lines.push(`Risk: ${item.riskLevel}. Affected: ${item.affectedComponents.join(', ')}.`);
    lines.push(`Mitigation: ${item.mitigation}`);
    lines.push('');
  }
  return lines.join('\n');
}

function renderAgentEditStrategy(result: AnalysisResult): string {
  if (!result.repositoryUnderstanding || !result.repositoryUnderstanding.agentEditStrategies || result.repositoryUnderstanding.agentEditStrategies.length === 0) return '';

  return [
    '## Agent Edit Strategy',
    '',
    renderAgentStrategyBlocks(result.repositoryUnderstanding.agentEditStrategies.slice(0, 4)),
  ].join('\n');
}

function renderClaudeHeader(result: AnalysisResult): string {
  return [
    `# ${result.repoName}`,
    '',
    '> Maintainer-first operating manual for Claude Code. Prioritize conservative, reviewable, evidence-backed changes.',
  ].join('\n');
}

function renderPurpose(result: AnalysisResult): string {
  const lines = ['## Repository Purpose', ''];

  if (result.repositoryUnderstanding) {
    lines.push(result.repositoryUnderstanding.repositoryPurpose);
    lines.push('');
    lines.push(`Repository kind: \`${result.repositoryUnderstanding.repositoryKind}\``);
    lines.push(`Architectural confidence: \`${result.repositoryUnderstanding.architecturalConfidence}\``);

    if (result.repositoryUnderstanding.runtimeShape) {
      lines.push(`Runtime shape: \`${result.repositoryUnderstanding.runtimeShape}\``);
    }

    if (result.repositoryUnderstanding.synthesisSource !== 'static') {
      lines.push(`Synthesis: \`${result.repositoryUnderstanding.synthesisSource}\` — AI-assisted content; verify before relying on it.`);
    }

    if (result.repositoryUnderstanding.architecturalConfidence !== 'high') {
      lines.push('');
      lines.push(`Purpose confidence is ${result.repositoryUnderstanding.architecturalConfidence}; confirm intent before broad structural edits.`);
    }

    return lines.join('\n');
  }

  if (result.projectPurpose) {
    lines.push(result.projectPurpose.summary);
    if (result.projectPurpose.confidence !== 'high') {
      lines.push('');
      lines.push(`Purpose confidence is ${result.projectPurpose.confidence}; confirm intent before broad structural edits.`);
    }
    return lines.join('\n');
  }

  if (result.description) {
    lines.push(result.description.value);
    if (result.description.confidence !== 'high') {
      lines.push('');
      lines.push(`Description confidence is ${result.description.confidence}; verify with maintainer context before acting on it.`);
    }
    return lines.join('\n');
  }

  lines.push('No reliable purpose summary was synthesized. Treat repository intent as unknown until maintainer confirmation.');
  return lines.join('\n');
}

function renderCodebaseFocus(result: AnalysisResult): string {
  const lines = ['## Codebase Focus', ''];

  if (!result.repositoryUnderstanding) {
    lines.push('No high-confidence codebase briefing was synthesized. Keep edits small and verify module intent before touching core paths.');
    return lines.join('\n');
  }

  const understanding = result.repositoryUnderstanding;
  lines.push(understanding.codebaseExplanation);

  if (understanding.likelyEntrypoints.length > 0) {
    lines.push('');
    lines.push(`Likely entrypoints: ${understanding.likelyEntrypoints.slice(0, 3).map(entry => `\`${entry}\``).join(', ')}`);
  }

  if (understanding.majorFunctionalAreas.length > 0) {
    lines.push('');
    lines.push(`Edit-focus areas: ${understanding.majorFunctionalAreas.slice(0, 4).join(', ')}.`);
  }

  lines.push('');
  lines.push(`Repository scale: \`${result.repositoryInventory.repositoryScale}\`.`);
  lines.push(`Read strategy: ${result.repositoryInventory.coverageSummary.strategySummary}`);

  if (understanding.repositoryKind === 'fixture' || understanding.repositoryKind === 'test-harness' || understanding.repositoryKind === 'example') {
    lines.push('');
    lines.push('This appears to be a fixture/example target; preserve signal coverage across code, tests, docs, and CI when editing.');
  }

  if (understanding.synthesisSource !== 'static') {
    lines.push('');
    lines.push(`Synthesis source: \`${understanding.synthesisSource}\` — codebase explanation was augmented by AI synthesis. Verify interpretation against actual code before broad edits.`);
  }

  return lines.join('\n');
}

function renderOperatingRules(result: AnalysisResult): string {
  const lines = [
    '## Operating Rules',
    '',
    '- Preserve existing behavior unless the task explicitly requests behavior change.',
    '- Use repository evidence before assumptions; call out uncertainty explicitly.',
    '- Keep diffs tight and reviewable; avoid broad refactors unless requested.',
    '- Match validation depth to change risk and changed paths.',
    '- Stop and request maintainer confirmation when intent or impact is ambiguous.',
    '- Never write API keys into generated outputs, logs, examples, tests, or reports.',
  ];

  if (result.workflow.readFirst.length > 0) {
    lines.push('');
    lines.push('Read first for context:');
    lines.push('');
    for (const file of result.workflow.readFirst.slice(0, 6)) {
      lines.push(`- \`${file}\``);
    }
  }

  return lines.join('\n');
}

function renderTrustSemantics(result: AnalysisResult): string {
  const observed = selectClaudeTrustEntries(result.trust.observedFacts, 'observed');
  const inferred = selectClaudeTrustEntries(result.trust.inferredConclusions, 'inferred');
  const confirmations = selectClaudeTrustEntries(result.trust.maintainerConfirmations, 'confirmation');
  const aiNotes = selectClaudeTrustEntries(result.trust.aiUncertaintyNotes, 'ai');
  const reviewNotes = selectClaudeTrustEntries(result.trust.reviewNotes, 'review');
  const contradictions = collectNormalizedContradictions(result);

  const lines = [
    '## Trust Semantics',
    '',
    'Treat categories differently: observed facts are strongest; inferred conclusions are provisional; maintainer confirmations are blocking unknowns; AI uncertainty notes are model-specific caveats; review notes are non-blocking follow-ups.',
    '',
  ];

  lines.push(renderTrustBucket('### Observed Facts', observed, 'No strong observed facts were recorded.'));
  lines.push('');
  lines.push(renderTrustBucket('### Inferred Conclusions', inferred, 'No inferred conclusions were recorded.'));
  lines.push('');
  lines.push(renderTrustBucket('### Maintainer Confirmations', confirmations, 'No maintainer confirmation items were detected.'));
  lines.push('');
  lines.push(renderTrustBucket('### AI Uncertainty Notes', aiNotes, 'No AI uncertainty notes were recorded.'));
  lines.push('');
  lines.push(renderTrustBucket('### General Review Notes', reviewNotes, 'No general review notes were recorded.'));

  if (contradictions.length > 0) {
    lines.push('');
    lines.push('### Contradictions');
    lines.push('');
    lines.push('Static and AI analysis disagree on some conclusions. Review the maintainer report for details.');
    for (const s of contradictions.slice(0, 5)) {
      lines.push(`- ${s}`);
    }
  }

  return lines.join('\n');
}

function renderTrustBucket(title: string, entries: TrustEntry[], fallback: string): string {
  const lines = [title, ''];
  if (entries.length === 0) {
    lines.push(fallback);
    return lines.join('\n');
  }

  for (const entry of entries.slice(0, 5)) {
    lines.push(`- ${entry.statement}`);
  }

  return lines.join('\n');
}

function selectClaudeTrustEntries(entries: TrustEntry[], category: 'observed' | 'inferred' | 'confirmation' | 'ai' | 'review'): TrustEntry[] {
  if (entries.length === 0) return entries;

  const skippedPrefixes =
    category === 'inferred'
      ? [
          'repository purpose synthesis generated',
          'high-risk paths likely include',
          'validation workflow synthesized',
          'ci trigger interpretation',
        ]
      : [];

  const selected: TrustEntry[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    const normalized = entry.statement.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    if (skippedPrefixes.some(prefix => normalized.startsWith(prefix))) continue;

    seen.add(normalized);
    selected.push(entry);
    if (selected.length >= 5) break;
  }

  if (selected.length > 0) return selected;
  return entries.slice(0, 5);
}

function renderValidationAndCommands(result: AnalysisResult): string {
  const required = result.workflow.validationSteps.filter(step => step.required);
  const optional = result.workflow.validationSteps.filter(step => !step.required);

  const readOnly = result.safeCommands.filter(command => command.risk === 'read-only');
  const workspaceWrite = result.safeCommands.filter(command => command.risk === 'workspace-write');
  const stateful = result.safeCommands.filter(command => command.risk === 'stateful');
  const destructive = result.safeCommands.filter(command => command.risk === 'destructive');

  const lines = [
    '## Validation and Command Policy',
    '',
    'Required validation commands:',
    '',
  ];

  if (required.length === 0) {
    lines.push('- No required commands were synthesized; confirm minimum validation with maintainers.');
  } else {
    for (const step of required) {
      lines.push(`- \`${step.command}\` - ${step.purpose}`);
    }
  }

  if (optional.length > 0) {
    lines.push('');
    lines.push('Optional commands for higher confidence:');
    lines.push('');
    for (const step of optional) {
      lines.push(`- \`${step.command}\` - ${step.purpose}`);
    }
  }

  lines.push('');
  lines.push('Command risk tiers:');
  lines.push('');
  lines.push(renderCommandGroup('Read-only', readOnly, 'Safe for routine verification.'));
  lines.push('');
  lines.push(renderCommandGroup('Workspace-write', workspaceWrite, 'Run only when artifacts or formatting changes are required.'));
  lines.push('');
  lines.push(renderCommandGroup('Stateful', stateful, 'Avoid by default in review-oriented tasks.'));
  lines.push('');
  lines.push(renderCommandGroup('Destructive/high-impact', destructive, 'Do not run without explicit maintainer confirmation.'));

  return lines.join('\n');
}

function renderCommandGroup(title: string, commands: SafeCommand[], guidance: string): string {
  const lines = [`### ${title}`, '', guidance, ''];
  if (commands.length === 0) {
    lines.push('- None detected.');
    return lines.join('\n');
  }

  for (const command of commands.slice(0, 12)) {
    lines.push(`- \`${command.command}\` - ${command.purpose}`);
  }

  return lines.join('\n');
}

function renderRiskAndEscalation(result: AnalysisResult): string {
  const lines = [
    '## Risk and Escalation',
    '',
  ];

  if (result.cautionAreas.length > 0) {
    lines.push('High-risk paths (prefer minimal, well-scoped edits):');
    lines.push('');
    for (const area of result.cautionAreas) {
      lines.push(`- \`${area.path}\` - ${area.reason}`);
    }
    lines.push('');
  }

  if (result.ci.length > 0) {
    lines.push('CI context:');
    lines.push('');
    for (const ci of result.ci) {
      const summary = ci.triggerSummary ?? 'CI config detected; trigger interpretation needs review.';
      lines.push(`- ${ci.platform} (\`${ci.configFile}\`): ${summary}`);
    }
    lines.push('');
    lines.push('CI trigger branches inform validation scope only; they do not define the repository default branch.');
    lines.push('');
  }

  if (result.defaultBranch) {
    const confidenceNote = result.defaultBranch.confidence === 'high'
      ? 'high confidence'
      : `${result.defaultBranch.confidence} confidence`;
    lines.push(`Default branch signal: \`${result.defaultBranch.value}\` (${confidenceNote}; source: ${result.defaultBranch.source}).`);
  } else {
    lines.push('Default branch signal is unavailable; require maintainer confirmation before branch-sensitive changes.');
  }

  lines.push('');
  lines.push('Stop and escalate when:');
  lines.push('');
  lines.push('- Risky paths must change but intended behavior is unclear.');
  lines.push('- A destructive/high-impact command appears necessary.');
  lines.push('- Evidence conflicts across files or confidence remains low.');

  return lines.join('\n');
}

function renderRulesFormat(result: AnalysisResult, target: 'cursor' | 'windsurf'): string {
  const info = AI_TARGETS[target];
  const lines: string[] = [];

  lines.push(`# Project Rules: ${result.repoName}`);
  lines.push('');

  if (result.projectPurpose?.confidence === 'high') {
    lines.push(result.projectPurpose.summary);
    lines.push('');
  } else if (result.description?.confidence === 'high') {
    lines.push(result.description.value);
    lines.push('');
  }

  lines.push('## Rules');
  lines.push('');
  for (const rule of uniquePreservingOrder(result.workflow.changeApproach).slice(0, 8)) {
    lines.push(`- ${rule}`);
  }

  lines.push('');
  lines.push('## Verification');
  lines.push('');

  const required = result.workflow.validationSteps.filter(step => step.required);
  if (required.length === 0) {
    lines.push('- No required checks were synthesized. Confirm minimum checks with a maintainer.');
  } else {
    for (const step of required) {
      lines.push(`- \`${step.command}\``);
    }
  }

  if (result.cautionAreas.length > 0) {
    lines.push('');
    lines.push('## High-Risk Paths');
    lines.push('');
    for (const area of result.cautionAreas) {
      lines.push(`- \`${area.path}\` - ${area.reason}`);
    }
  }

  lines.push('');
  lines.push('---');
  lines.push(`_Generated by RepoPilot OSS v${result.version} for ${info.label}._`);

  return lines.join('\n');
}

function renderCopilotFormat(result: AnalysisResult): string {
  const info = AI_TARGETS.copilot;
  const lines: string[] = [];

  lines.push(`# ${result.repoName}`);
  lines.push('');

  if (result.projectPurpose?.confidence === 'high') {
    lines.push(result.projectPurpose.summary);
    lines.push('');
  } else if (result.description?.confidence === 'high') {
    lines.push(result.description.value);
    lines.push('');
  }

  lines.push('## Project Context');
  lines.push('');
  if (result.primaryLanguage) lines.push(`- Primary language: ${result.primaryLanguage.name}`);
  if (result.testSystems.length > 0) lines.push(`- Testing: ${result.testSystems.map(test => test.framework).join(', ')}`);
  if (result.linting.length > 0) lines.push(`- Linting/formatting: ${result.linting.map(tool => tool.tool).join(', ')}`);

  lines.push('');
  lines.push('## Coding Guidelines');
  lines.push('');
  for (const rule of uniquePreservingOrder(result.workflow.changeApproach).slice(0, 8)) {
    lines.push(`- ${rule}`);
  }

  if (result.cautionAreas.length > 0) {
    lines.push('');
    lines.push('## Caution Areas');
    lines.push('');
    for (const area of result.cautionAreas) {
      lines.push(`- \`${area.path}\` - ${area.reason}`);
    }
  }

  lines.push('');
  lines.push('---');
  lines.push(`_Generated by RepoPilot OSS v${result.version} for ${info.label}._`);

  return lines.join('\n');
}

function renderCodexFormat(result: AnalysisResult): string {
  const info = AI_TARGETS.codex;
  const lines: string[] = [];

  const readOnly = result.safeCommands.filter(command => command.risk === 'read-only');
  const mutating = result.safeCommands.filter(command => command.risk !== 'read-only');

  lines.push(`# ${result.repoName}`);
  lines.push('');

  if (result.projectPurpose?.confidence === 'high') {
    lines.push(result.projectPurpose.summary);
    lines.push('');
  } else if (result.description?.confidence === 'high') {
    lines.push(result.description.value);
    lines.push('');
  }

  lines.push('## Read-Only Commands');
  lines.push('');
  if (readOnly.length === 0) {
    lines.push('- None detected.');
  } else {
    for (const command of readOnly.slice(0, 12)) {
      lines.push(`- \`${command.command}\` - ${command.purpose}`);
    }
  }

  lines.push('');
  lines.push('## Mutating or Stateful Commands');
  lines.push('');
  if (mutating.length === 0) {
    lines.push('- None detected.');
  } else {
    for (const command of mutating.slice(0, 12)) {
      const tag = command.requiresConfirmation ? ' (maintainer confirmation required)' : '';
      lines.push(`- \`${command.command}\` - ${command.purpose}${tag}`);
    }
  }

  lines.push('');
  lines.push('## Verification');
  lines.push('');
  if (result.workflow.validationSteps.length === 0) {
    lines.push('- No validation workflow detected. Confirm expected checks with maintainers.');
  } else {
    result.workflow.validationSteps.forEach((step, index) => {
      const optional = step.required ? '' : ' (optional)';
      lines.push(`${index + 1}. \`${step.command}\` - ${step.purpose}${optional}`);
    });
  }

  if (result.workflow.readFirst.length > 0) {
    lines.push('');
    lines.push('## Context Files');
    lines.push('');
    for (const file of result.workflow.readFirst.slice(0, 8)) {
      lines.push(`- \`${file}\``);
    }
  }

  lines.push('');
  lines.push('---');
  lines.push(`_Generated by RepoPilot OSS v${result.version} for ${info.label}._`);

  return lines.join('\n');
}

function renderGenericFormat(result: AnalysisResult): string {
  const info = AI_TARGETS.generic;
  const lines: string[] = [];

  lines.push(`# ${result.repoName}`);
  lines.push('');

  if (result.projectPurpose) {
    lines.push(result.projectPurpose.summary);
    lines.push('');
  }

  lines.push('## Working Guidelines');
  lines.push('');
  for (const rule of uniquePreservingOrder(result.workflow.changeApproach).slice(0, 8)) {
    lines.push(`- ${rule}`);
  }

  lines.push('');
  lines.push('## Validation Commands');
  lines.push('');
  for (const step of result.workflow.validationSteps) {
    const optional = step.required ? '' : ' (optional)';
    lines.push(`- \`${step.command}\` - ${step.purpose}${optional}`);
  }

  if (result.trust.maintainerConfirmations.length > 0) {
    lines.push('');
    lines.push('## Maintainer Confirmations');
    lines.push('');
    for (const item of result.trust.maintainerConfirmations.slice(0, 8)) {
      lines.push(`- ${item.statement}`);
    }
  }

  lines.push('');
  lines.push('---');
  lines.push(`_Generated by RepoPilot OSS v${result.version} for ${info.label}._`);

  return lines.join('\n');
}

function renderFooter(result: AnalysisResult, info: AITargetInfo): string {
  return [
    '---',
    `_Generated by [RepoPilot OSS](https://github.com/repopilot/repopilot-oss) v${result.version} for ${info.label} on ${result.analyzedAt}._`,
    '_Review this file and update any repository-specific policy that static analysis cannot infer._',
  ].join('\n');
}

function uniquePreservingOrder(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of values) {
    const normalized = value.trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }

  return result;
}


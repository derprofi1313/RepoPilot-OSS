import type { AnalysisResult, TrustEntry, VerdictAgreement } from '../types.js';
import { summarizeEvidencePack } from '../ai/evidence-pack.js';
import {
  collectAmbiguityIssues,
  collectGenuineContradictions,
  collectInternalIssues,
  collectNormalizedContradictions,
  collectStructuredContradictions,
  dedupeRepositoryKindCandidates,
  formatEvidenceReferences,
  uniqueStrings,
} from '../output-normalization.js';
import { renderAgentStrategyBlocks } from './render-helpers.js';

/**
 * Maintainer-facing audit report.
 *
 * report.md is intentionally evidence-oriented and separate from CLAUDE.md.
 * Includes hybrid verdict, contradiction detection, evidence pack summary,
 * enhanced architecture briefing, change impact guidance, agent edit strategies,
 * and maintainer review checkpoints.
 */
export function generateReportMd(result: AnalysisResult): string {
  const sections: string[] = [];

  sections.push(generateTitle(result));
  sections.push(generateAnalysisMode(result));
  sections.push(generateQuickReview(result));
  sections.push(generateHybridVerdictSection(result));
  sections.push(generateContradictionsSection(result));
  sections.push(generateProjectPurposeSection(result));
  sections.push(generateKindClassificationSection(result));
  sections.push(generateCodebaseExplanationSection(result));
  sections.push(generateEvidencePackSection(result));
  sections.push(generateInventoryCoverageSection(result));
  sections.push(generateTrustLedgerSection(result));
  sections.push(generateBranchAndCiSection(result));
  sections.push(generateValidationAndCommandSection(result));
  sections.push(generateToolingEvidenceSection(result));
  sections.push(generateChangeImpactSection(result));
  sections.push(generateAgentEditStrategySection(result));
  sections.push(generateMaintainerReviewSection(result));

  return sections.filter(Boolean).join('\n\n');
}

function generateHybridVerdictSection(result: AnalysisResult): string {
  if (!result.hybridVerdict) return '';
  const hv = result.hybridVerdict;
  const contradictionCount = collectNormalizedContradictions(result).length;

  const lines = [
    '## Hybrid Verdict',
    '',
    '| Dimension | Static | AI | Final |',
    '| --- | --- | --- | --- |',
    `| Kind | ${hv.staticKind} | ${hv.aiKind ?? 'n/a'} | **${hv.finalKind}** |`,
    `| Confidence | ${hv.staticConfidence} | ${hv.aiConfidence ?? 'n/a'} | **${hv.mergedConfidence}** |`,
    `| Agreement | | | ${formatAgreementLabel(hv.agreement)} |`,
    '',
    hv.verdictReasoning,
  ];

  lines.push('');
  const isAgreed = hv.agreement === 'agreement' || hv.agreement === 'partial-agreement';
  lines.push(
    isAgreed
      ? 'Next step: static and AI analysis agree on the primary classification. Verify the final confidence against the evidence pack before broad edits.'
      : `Next step: resolve the ${contradictionCount === 1 ? 'contradiction' : 'contradictions'} in the section below before trusting the final classification.`
  );

  if (hv.trustAdjustments.length > 0) {
    lines.push('');
    lines.push('Trust adjustments:');
    for (const adj of hv.trustAdjustments) {
      lines.push(`- ${adj}`);
    }
  }

  if (hv.dimensions && hv.dimensions.length > 0) {
    lines.push('');
    lines.push('### Per-Dimension Verdict');
    lines.push('');
    lines.push('| Dimension | Static | AI | Final | Agreement | Escalation |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const dim of hv.dimensions) {
      lines.push(`| ${dim.dimension} | ${dim.staticConclusion} | ${dim.aiConclusion ?? 'n/a'} | **${dim.finalConclusion}** | ${dim.agreement} | ${dim.escalationRequired ? 'yes' : 'no'} |`);
    }
  }

  if (hv.nearTieDetected) {
    lines.push('');
    lines.push(`**Near-tie detected:** ${hv.nearTieNote ?? 'Multiple kind candidates scored within 0.15 of each other.'}`);
  }

  if (hv.runtimeShape) {
    lines.push('');
    lines.push(`**Runtime shape:** ${hv.runtimeShape}`);
  }

  return lines.join('\n');
}

function generateContradictionsSection(result: AnalysisResult): string {
  const genuine = collectGenuineContradictions(result);
  const ambiguity = collectAmbiguityIssues(result);
  const internal = collectInternalIssues(result);
  const allStructured = collectStructuredContradictions(result);
  const normalizedText = collectNormalizedContradictions(result);
  const trustAdjustments = allStructured.filter(c => c.type === 'trust-adjustment' || c.type === 'model-overreach');

  if (allStructured.length === 0 && normalizedText.length === 0) return '';

  const lines: string[] = [];

  // Genuine contradictions
  if (genuine.length > 0 || normalizedText.length > 0) {
    lines.push('## Contradictions');
    lines.push('');
    lines.push('The following genuine disagreements were detected between static analysis and AI synthesis. These require maintainer review before trusting the merged conclusions.');
    lines.push('');
    for (const item of normalizedText) {
      lines.push(`- ${item}`);
    }
    if (genuine.length > 0) {
      lines.push('');
      lines.push('| Dimension | Static | AI | Final | Severity | Blocks Trust |');
      lines.push('| --- | --- | --- | --- | --- | --- |');
      for (const sc of genuine) {
        lines.push(`| ${sc.dimension} | ${sc.staticClaim} | ${sc.aiClaim} | ${sc.finalClaim} | **${sc.severity}** | ${sc.blocksTrust ? 'yes' : 'no'} |`);
      }
    }
    lines.push('');
  }

  // Ambiguity (near-ties, evidence insufficiency)
  if (ambiguity.length > 0) {
    lines.push('## Ambiguity');
    lines.push('');
    lines.push('The following ambiguity signals were detected. These are not disagreements — they indicate areas where the evidence is inconclusive.');
    lines.push('');
    for (const sc of ambiguity) {
      lines.push(`- **${sc.dimension}** (${sc.type}): ${sc.humanSummary}${sc.resolutionNote ? ` — ${sc.resolutionNote}` : ''}`);
    }
    lines.push('');
  }

  // Trust adjustments
  if (trustAdjustments.length > 0) {
    lines.push('## Trust Adjustments');
    lines.push('');
    for (const sc of trustAdjustments) {
      lines.push(`- **${sc.dimension}** (${sc.type}): ${sc.humanSummary}`);
    }
    lines.push('');
  }

  // Internal issues
  if (internal.length > 0) {
    lines.push('## Internal Analysis Issues');
    lines.push('');
    lines.push('The following internal quality issues were detected. These are pipeline self-checks, not model disagreements.');
    lines.push('');
    for (const sc of internal) {
      lines.push(`- **${sc.dimension}** (${sc.type}): ${sc.humanSummary}`);
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd();
}

function generateKindClassificationSection(result: AnalysisResult): string {
  if (!result.repositoryUnderstanding || !result.repositoryUnderstanding.repositoryKindCandidates || result.repositoryUnderstanding.repositoryKindCandidates.length === 0) return '';

  const u = result.repositoryUnderstanding;
  const candidates = dedupeRepositoryKindCandidates(u.repositoryKindCandidates);
  const alternatives = candidates.filter(candidate => candidate.kind !== u.repositoryKind).slice(0, 2);
  const lines = [
    '## Repository Kind Classification',
    '',
    `Selected kind: **${u.repositoryKind}**`,
  ];

  if (alternatives.length > 0) {
    lines.push(`Top alternatives: ${alternatives.map(candidate => `${candidate.kind} (${candidate.score.toFixed(2)})`).join(', ')}`);
  }

  lines.push('');
  lines.push('| Kind | Score | Status | Summary |');
  lines.push('| --- | --- | --- | --- |');

  for (const candidate of candidates) {
    const status = candidate.kind === u.repositoryKind ? 'selected' : (candidate.rejectionNote ?? 'not selected');
    const reasoning = candidate.reasoning.slice(0, 2).join(' ') || 'No reasoning captured.';
    lines.push(`| ${candidate.kind} | ${candidate.score.toFixed(2)} | ${status} | ${reasoning} |`);
  }

  return lines.join('\n');
}

function generateEvidencePackSection(result: AnalysisResult): string {
  if (!result.evidencePack || result.evidencePack.entries.length === 0) return '';

  const lines = [
    '## Evidence Pack',
    '',
    `The structured repository analysis used an inventory-backed evidence pack of ${result.evidencePack.entries.length} file slice(s).`,
    '',
    summarizeEvidencePack(result.evidencePack),
    '',
    `Selection strategy: ${result.evidencePack.selectionStrategy}`,
  ];

  return lines.join('\n');
}

function generateInventoryCoverageSection(result: AnalysisResult): string {
  const inventory = result.repositoryInventory;
  const coverage = inventory.coverageSummary;
  const lines = [
    '## Repository Inventory and Coverage',
    '',
    `Repository scale: **${inventory.repositoryScale}**`,
    `Files inventoried: **${coverage.filesInventoried}** | Meaningful (text, non-generated): **${inventory.meaningfulFiles}** across **${inventory.totalMeaningfulLines.toLocaleString()}** lines.`,
    `Reading strategy: ${coverage.strategySummary}`,
    '',
    '| Coverage Metric | Value |',
    '| --- | --- |',
    `| Full read feasible | ${coverage.fullReadFeasible ? 'yes' : 'no'} |`,
    `| Files inventoried | ${coverage.filesInventoried} |`,
    `| Meaningful files | ${coverage.meaningfulFiles} |`,
    `| Files selected for reading | ${coverage.filesSelectedForDeepReading} |`,
    `| Files fully read | ${coverage.filesFullyRead} |`,
    `| Files partially read | ${coverage.filesPartiallyRead} |`,
    `| Files summarized | ${coverage.filesSummarized} |`,
    `| Files excluded | ${coverage.filesExcluded} |`,
    `| Files delivered to AI | ${coverage.filesDeliveredToAI} |`,
    `| Chunks prepared | ${coverage.chunksPrepared} |`,
    `| Chunks delivered to AI | ${coverage.chunksDeliveredToAI} |`,
  ];

  if (inventory.readPlan.stageSummaries.length > 0) {
    lines.push('');
    lines.push('| Pass | Files | Chunks | Rationale |');
    lines.push('| --- | --- | --- | --- |');
    for (const stage of inventory.readPlan.stageSummaries) {
      lines.push(`| ${stage.pass} | ${stage.fileCount} | ${stage.chunkCount} | ${stage.rationale} |`);
    }
  }

  const topSelected = inventory.readPlan.items.slice(0, 10);
  if (topSelected.length > 0) {
    lines.push('');
    lines.push('Top selected files:');
    for (const item of topSelected) {
      lines.push(`- \`${item.path}\` [${item.readMode}, importance ${item.importanceScore}] - ${item.reason}`);
    }
  }

  if (coverage.uncoveredHighImportanceFiles.length > 0) {
    lines.push('');
    lines.push('High-importance files still lacking deep coverage:');
    for (const file of coverage.uncoveredHighImportanceFiles.slice(0, 8)) {
      lines.push(`- \`${file}\``);
    }
  }

  return lines.join('\n');
}

function generateChangeImpactSection(result: AnalysisResult): string {
  if (!result.repositoryUnderstanding?.changeImpactMap || result.repositoryUnderstanding.changeImpactMap.length === 0) return '';
  const u = result.repositoryUnderstanding;

  const lines = ['## Change Impact Guidance', ''];
  for (const item of u.changeImpactMap) {
    const reviewNote = item.maintainerReviewAdvised ? ' ⚠️ maintainer review advised' : '';
    lines.push(`### ${item.area} (${item.riskLevel} risk)${reviewNote}`);
    lines.push(`- **Affected:** ${item.affectedComponents.join(', ')}`);
    if (item.relevantTests.length > 0) {
      lines.push(`- **Relevant tests:** ${item.relevantTests.map(t => `\`${t}\``).join(', ')}`);
    }
    if (item.validationCommands.length > 0) {
      lines.push(`- **Validate:** ${item.validationCommands.map(c => `\`${c}\``).join(', ')}`);
    }
    lines.push(`- **Mitigation:** ${item.mitigation}`);
  }
  return lines.join('\n');
}

function generateAgentEditStrategySection(result: AnalysisResult): string {
  if (!result.repositoryUnderstanding?.agentEditStrategies || result.repositoryUnderstanding.agentEditStrategies.length === 0) return '';

  return ['## Agent Edit Strategy', '', renderAgentStrategyBlocks(result.repositoryUnderstanding.agentEditStrategies)].join('\n');
}

function generateMaintainerReviewSection(result: AnalysisResult): string {
  const confirmations = uniqueStrings(result.trust.maintainerConfirmations.map(entry => entry.statement));
  const aiNotes = uniqueStrings(result.trust.aiUncertaintyNotes.map(entry => entry.statement));
  const reviewNotes = uniqueStrings(result.trust.reviewNotes.map(entry => entry.statement));

  if (confirmations.length === 0 && aiNotes.length === 0 && reviewNotes.length === 0) return '';

  const lines = ['## Review Queue', ''];

  if (confirmations.length > 0) {
    lines.push('### Maintainer Confirmations');
    lines.push('');
    lines.push('These are blocking unknowns or high-impact actions that need maintainer confirmation.');
    lines.push('');
    for (const item of confirmations) {
      lines.push(`- [ ] ${item}`);
    }
    lines.push('');
  }

  if (reviewNotes.length > 0) {
    lines.push('### General Review Notes');
    lines.push('');
    for (const item of reviewNotes) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  if (aiNotes.length > 0) {
    lines.push('### AI Uncertainty Notes');
    lines.push('');
    for (const item of aiNotes) {
      lines.push(`- ${item}`);
    }
  }

  return lines.join('\n').trimEnd();
}

function generateTitle(result: AnalysisResult): string {
  const modeLabel = result.aiAnalysis.enabled ? ' (AI-Assisted Hybrid)' : '';
  return [
    `# RepoPilot Maintainer Report: ${result.repoName}${modeLabel}`,
    '',
    `_Generated on ${result.analyzedAt} by RepoPilot OSS v${result.version}_`,
  ].join('\n');
}

function generateAnalysisMode(result: AnalysisResult): string {
  const lines = ['## Analysis Mode', ''];

  if (result.aiAnalysis.enabled) {
    lines.push(`**Mode:** AI-assisted hybrid analysis`);
    lines.push(`**Provider:** ${result.aiAnalysis.provider ?? 'unknown'}`);
    lines.push(`**Model:** ${result.aiAnalysis.model ?? 'default'}`);
    lines.push(`**Synthesis source:** ${result.aiAnalysis.synthesisSource}`);
    lines.push('');
    lines.push('AI-assisted mode augments static analysis with LLM synthesis. AI-generated content is explicitly labeled throughout this report. Treat AI synthesis as interpretation — verify against code before acting on it.');
    if (result.evidencePack) {
      lines.push('');
      lines.push(`Evidence pack: ${result.evidencePack.entries.length} curated files (~${result.evidencePack.totalTokenEstimate.toLocaleString()} tokens).`);
    }
  } else {
    lines.push('**Mode:** Static analysis only');
    lines.push('');
    lines.push('All findings are derived from deterministic file and configuration scanning. No AI provider was used.');
  }

  return lines.join('\n');
}

function generateQuickReview(result: AnalysisResult): string {
  const destructiveCount = result.safeCommands.filter(command => command.risk === 'destructive').length;
  const lowConfidenceInferenceCount = result.trust.inferredConclusions.filter(entry => entry.confidence === 'low').length;

  const defaultBranchStatus = !result.defaultBranch
    ? 'missing'
    : `${result.defaultBranch.value} (${result.defaultBranch.confidence})`;

  const synthesisSource = result.repositoryUnderstanding?.synthesisSource ?? 'static';
  const contradictionCount = collectNormalizedContradictions(result).length;

  const lines = [
    '## Quick Review',
    '',
    '| Checkpoint | Status |',
    '| --- | --- |',
    `| Repository kind | ${result.repositoryUnderstanding?.repositoryKind ?? 'unknown'} |`,
    `| Repository scale | ${result.repositoryInventory.repositoryScale} |`,
    `| Architecture confidence | ${result.repositoryUnderstanding?.architecturalConfidence ?? result.projectPurpose?.confidence ?? 'missing'} |`,
    `| Synthesis source | ${synthesisSource} |`,
    `| Hybrid verdict | ${result.hybridVerdict ? formatAgreementLabel(result.hybridVerdict.agreement) : 'static only'} |`,
    `| Near-tie | ${result.hybridVerdict?.nearTieDetected ? '**yes**' : 'no'} |`,
    `| Contradictions | ${contradictionCount > 0 ? `**${contradictionCount}**` : '0'} |`,
    `| Default branch signal | ${defaultBranchStatus} |`,
    `| Evidence pack | ${result.evidencePack ? `${result.evidencePack.entries.length} files` : 'not generated'} |`,
    `| Read coverage | ${result.repositoryInventory.coverageSummary.filesFullyRead} full / ${result.repositoryInventory.coverageSummary.filesPartiallyRead} partial / ${result.repositoryInventory.coverageSummary.filesSummarized} summary |`,
    `| Maintainer confirmation items | ${result.trust.maintainerConfirmations.length} |`,
    `| AI uncertainty notes | ${result.trust.aiUncertaintyNotes.length} |`,
    `| General review notes | ${result.trust.reviewNotes.length} |`,
    `| Low-confidence inferred conclusions | ${lowConfidenceInferenceCount} |`,
    `| Destructive/high-impact commands | ${destructiveCount} |`,
    '',
    'Review queue:',
    '- [ ] Validate repository-kind and role interpretation against maintainer intent.',
    '- [ ] Validate codebase explanation against actual module responsibilities.',
    '- [ ] Confirm default branch independently from CI trigger branches.',
    '- [ ] Resolve maintainer confirmation items before trusting broad automation.',
    '- [ ] Verify command risk labels for repository-specific exceptions.',
  ];

  if (result.aiAnalysis.enabled) {
    lines.push('- [ ] Review AI-assisted synthesis sections for accuracy and hallucinations.');
    lines.push('- [ ] Verify AI-generated insights match actual codebase behavior.');
  }

  return lines.join('\n');
}

function generateProjectPurposeSection(result: AnalysisResult): string {
  const lines = ['## Project Purpose Synthesis', ''];

  if (result.repositoryUnderstanding) {
    const sourceLabel = getSynthesisSourceLabel(result.repositoryUnderstanding.synthesisSource);

    lines.push(result.repositoryUnderstanding.repositoryPurpose);
    lines.push('');
    lines.push(`Repository role: **${result.repositoryUnderstanding.repositoryRole}**`);
    lines.push(`Repository kind: **${result.repositoryUnderstanding.repositoryKind}**`);
    if (result.repositoryUnderstanding.runtimeShape) {
      lines.push(`Runtime shape: **${result.repositoryUnderstanding.runtimeShape}**`);
    }
    lines.push(`Why it likely exists: ${result.repositoryUnderstanding.whyThisRepoLikelyExists}`);
    lines.push(`Confidence: **${result.repositoryUnderstanding.architecturalConfidence}**`);
    lines.push(`Synthesis: ${sourceLabel}`);

    if (result.repositoryUnderstanding.observedSignals.length > 0) {
      lines.push('');
      lines.push('Observed support:');
      for (const signal of result.repositoryUnderstanding.observedSignals) {
        lines.push(`- ${signal}`);
      }
    }

    if (result.repositoryUnderstanding.synthesizedSignals.length > 0) {
      lines.push('');
      lines.push('Synthesized interpretation:');
      for (const signal of result.repositoryUnderstanding.synthesizedSignals) {
        lines.push(`- ${signal}`);
      }
    }

    // AI-specific insights
    if (result.repositoryUnderstanding.aiKeyInsights && result.repositoryUnderstanding.aiKeyInsights.length > 0) {
      lines.push('');
      lines.push('AI-assisted key insights _(verify against code)_:');
      for (const insight of result.repositoryUnderstanding.aiKeyInsights) {
        lines.push(`- ${insight}`);
      }
    }

    if (result.repositoryUnderstanding.evidence.length > 0) {
      lines.push('');
      lines.push(`Evidence references: ${formatEvidenceReferences(result.repositoryUnderstanding.evidence, result.repositoryInventory, result.evidencePack, ' | ')}`);
    }

    return lines.join('\n');
  }

  if (!result.projectPurpose) {
    lines.push('Purpose synthesis was not possible from available signals.');
    lines.push('');
    lines.push('Maintainer action: provide a concise purpose summary in repository docs.');
    return lines.join('\n');
  }

  lines.push(result.projectPurpose.summary);
  lines.push('');
  lines.push(`Confidence: **${result.projectPurpose.confidence}**`);

  if (result.projectPurpose.uncertaintyNote) {
    lines.push('');
    lines.push(`Uncertainty note: ${result.projectPurpose.uncertaintyNote}`);
  }

  if (result.projectPurpose.observedSignals.length > 0) {
    lines.push('');
    lines.push('Observed support:');
    for (const signal of result.projectPurpose.observedSignals) {
      lines.push(`- ${signal}`);
    }
  }

  if (result.projectPurpose.inferredSignals.length > 0) {
    lines.push('');
    lines.push('Inferred support:');
    for (const signal of result.projectPurpose.inferredSignals) {
      lines.push(`- ${signal}`);
    }
  }

  if (result.projectPurpose.evidence.length > 0) {
    lines.push('');
    lines.push(`Evidence references: ${formatEvidenceReferences(result.projectPurpose.evidence, result.repositoryInventory, result.evidencePack, ' | ')}`);
  }

  return lines.join('\n');
}

function generateCodebaseExplanationSection(result: AnalysisResult): string {
  const lines = ['## Codebase Explanation', ''];

  if (!result.repositoryUnderstanding) {
    lines.push('Codebase explanation could not be synthesized from available signals.');
    return lines.join('\n');
  }

  const sourceLabel = getSynthesisSourceLabel(result.repositoryUnderstanding.synthesisSource);
  lines.push(`_Synthesis: ${sourceLabel}_`);
  lines.push('');
  lines.push(result.repositoryUnderstanding.codebaseExplanation);

  if (result.repositoryUnderstanding.likelyEntrypoints.length > 0) {
    lines.push('');
    lines.push('Likely entrypoints:');
    for (const entrypoint of result.repositoryUnderstanding.likelyEntrypoints) {
      lines.push(`- \`${entrypoint}\``);
    }
  }

  if (result.repositoryUnderstanding.functionalAreas.length > 0) {
    lines.push('');
    lines.push('Major functional areas:');
    for (const area of result.repositoryUnderstanding.functionalAreas.slice(0, 8)) {
      const evidence = area.evidence.length > 0
        ? ` Evidence: ${formatEvidenceReferences(area.evidence.slice(0, 3), result.repositoryInventory, result.evidencePack, ' | ')}`
        : '';
      lines.push(`- **${area.name}** (${area.centrality}, ${area.confidence}): ${trimTrailingPeriod(area.role)}.${evidence}`);
    }
  }

  const entrypointSet = new Set(result.repositoryUnderstanding.likelyEntrypoints.map(e => e.toLowerCase()));
  const centralDeduped = result.repositoryUnderstanding.centralModules.filter(m => !entrypointSet.has(m.toLowerCase()));
  if (centralDeduped.length > 0) {
    lines.push('');
    lines.push(`Central modules/files: ${centralDeduped.map(item => `\`${item}\``).join(', ')}`);
  }

  const listedSet = new Set([...result.repositoryUnderstanding.likelyEntrypoints, ...result.repositoryUnderstanding.centralModules].map(e => e.toLowerCase()));
  const supportingDeduped = result.repositoryUnderstanding.importantSupportingModules.filter(m => !listedSet.has(m.toLowerCase()));
  if (supportingDeduped.length > 0) {
    lines.push('');
    lines.push(`Supporting modules worth reading: ${supportingDeduped.map(item => `\`${item}\``).join(', ')}`);
  }

  // AI architectural observations
  if (result.repositoryUnderstanding.aiArchitecturalObservations && result.repositoryUnderstanding.aiArchitecturalObservations.length > 0) {
    lines.push('');
    lines.push('AI-assisted architectural observations _(verify against code)_:');
    for (const obs of result.repositoryUnderstanding.aiArchitecturalObservations) {
      lines.push(`- ${obs}`);
    }
  }

  // AI risk areas
  if (result.repositoryUnderstanding.aiRiskAreas && result.repositoryUnderstanding.aiRiskAreas.length > 0) {
    lines.push('');
    lines.push('AI-identified risk areas _(verify against code)_:');
    for (const risk of result.repositoryUnderstanding.aiRiskAreas) {
      lines.push(`- ${risk}`);
    }
  }

  return lines.join('\n');
}

function generateTrustLedgerSection(result: AnalysisResult): string {
  const sections: string[] = [];

  sections.push('## Trust Ledger');
  sections.push('');
  sections.push('Observed facts are direct file-backed signals. Inferred conclusions are synthesized interpretations and should be reviewed. Maintainer confirmations, AI uncertainty notes, and general review notes are intentionally separated.');

  if (result.aiAnalysis.enabled) {
    sections.push('AI-assisted synthesis is labeled separately and should be treated as interpretation, not observation.');
  }

  sections.push('');
  sections.push(renderTrustCategory('### Observed Facts', result.trust.observedFacts, 'No observed facts recorded.'));
  sections.push('');
  sections.push(renderTrustCategory('### Inferred Conclusions', result.trust.inferredConclusions, 'No inferred conclusions recorded.'));
  sections.push('');
  sections.push(renderTrustCategory('### Maintainer Confirmations', result.trust.maintainerConfirmations, 'No maintainer confirmation items recorded.'));
  sections.push('');
  sections.push(renderTrustCategory('### AI Uncertainty Notes', result.trust.aiUncertaintyNotes, 'No AI uncertainty notes recorded.'));
  sections.push('');
  sections.push(renderTrustCategory('### General Review Notes', result.trust.reviewNotes, 'No general review notes recorded.'));

  if (result.trust.behaviorRecommendations.length > 0) {
    sections.push('');
    sections.push('### Behavior Recommendations');
    sections.push('');
    for (const entry of result.trust.behaviorRecommendations.slice(0, 6)) {
      sections.push(`- ${entry.statement}`);
    }
  }

  return sections.join('\n');
}

function renderTrustCategory(title: string, entries: TrustEntry[], emptyText: string): string {
  const lines = [title, ''];

  if (entries.length === 0) {
    lines.push(emptyText);
    return lines.join('\n');
  }

  for (const entry of entries) {
    lines.push(`- **${entry.confidence}**: ${entry.statement}`);
    if (entry.evidence.length > 0) {
      lines.push(`  Evidence: ${entry.evidence.join(' | ')}`);
    }
  }

  return lines.join('\n');
}

function generateBranchAndCiSection(result: AnalysisResult): string {
  const lines = [
    '## Branch and CI Context',
    '',
  ];

  if (result.defaultBranch) {
    lines.push(`Default branch signal: \`${result.defaultBranch.value}\` (${result.defaultBranch.confidence}, source: ${result.defaultBranch.source}).`);
  } else {
    lines.push('Default branch signal: **not detected** (requires maintainer confirmation).');
  }

  lines.push('');
  lines.push('Important distinction: CI trigger branches (for example `main` in workflow filters) are validation triggers, not proof of the repository default branch.');

  if (result.ci.length > 0) {
    lines.push('');
    lines.push('CI interpretation:');
    for (const ci of result.ci) {
      const summary = ci.triggerSummary ?? 'CI file detected but trigger interpretation was inconclusive.';
      lines.push(`- **${ci.platform}** (\`${ci.configFile}\`): ${summary}`);
    }
  }

  return lines.join('\n');
}

function generateValidationAndCommandSection(result: AnalysisResult): string {
  const lines = [
    '## Validation and Command Risk',
    '',
  ];

  if (result.workflow.validationSteps.length > 0) {
    lines.push('Validation workflow review:');
    for (const step of result.workflow.validationSteps) {
      const required = step.required ? 'required' : 'optional';
      lines.push(`- \`${step.command}\` - ${step.purpose} (${required}, confidence: ${step.confidence})`);
    }
    lines.push('');
  } else {
    lines.push('No validation workflow was synthesized.');
    lines.push('');
  }

  if (result.safeCommands.length > 0) {
    lines.push('| Command | Risk | Writes Workspace | Requires Maintainer Confirmation | Purpose |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const command of result.safeCommands) {
      lines.push(
        `| \`${command.command}\` | ${command.risk} | ${command.writesToWorkspace ? 'yes' : 'no'} | ${command.requiresConfirmation ? 'yes' : 'no'} | ${command.purpose} |`
      );
    }

    const highImpact = result.safeCommands.filter(command => command.requiresConfirmation);
    if (highImpact.length > 0) {
      lines.push('');
      lines.push('High-impact command notes:');
      for (const command of highImpact) {
        lines.push(`- \`${command.command}\`: ${command.rationale ?? 'No rationale provided'}`);
      }
    }
  }

  return lines.join('\n');
}

function generateToolingEvidenceSection(result: AnalysisResult): string {
  const lines = [
    '## Tooling Evidence',
    '',
  ];

  if (result.packageManagers.length > 0) {
    lines.push(`Package managers: ${result.packageManagers.map(pm => `\`${pm.name}\``).join(', ')}`);
    lines.push(`Evidence: ${result.packageManagers.map(pm => `\`${pm.configFile}\``).join(', ')}`);
    lines.push('');
  }

  if (result.buildSystems.length > 0) {
    lines.push(`Build systems: ${result.buildSystems.map(system => `\`${system.name}\``).join(', ')}`);
    lines.push(`Evidence: ${result.buildSystems.map(system => `\`${system.configFile}\``).join(', ')}`);
    lines.push('');
  }

  if (result.testSystems.length > 0) {
    lines.push(`Test systems: ${result.testSystems.map(system => `\`${system.framework}\``).join(', ')}`);
    lines.push(`Evidence: ${result.testSystems.map(system => `\`${system.configFile ?? 'test directory signals'}\``).join(', ')}`);
    lines.push('');
  }

  if (result.linting.length > 0) {
    lines.push(`Linting/formatting: ${result.linting.map(tool => `\`${tool.tool}\``).join(', ')}`);
    lines.push(`Evidence: ${result.linting.map(tool => `\`${tool.configFile}\``).join(', ')}`);
    lines.push('');
  }

  lines.push(`Files scanned: ${result.fileCount} | Directories: ${result.directoryCount}`);

  return lines.join('\n').trimEnd();
}

function trimTrailingPeriod(value: string): string {
  return value.replace(/\.+\s*$/, '').trim();
}

function getSynthesisSourceLabel(source: string): string {
  switch (source) {
    case 'static': return '**Static analysis only** — all findings are deterministic.';
    case 'ai-assisted': return '**AI-assisted** — findings were generated by an LLM and should be verified.';
    case 'hybrid': return '**Hybrid** — static analysis augmented by AI synthesis. AI-generated content is labeled.';
    default: return source;
  }
}

function formatAgreementLabel(agreement: VerdictAgreement): string {
  switch (agreement) {
    case 'agreement': return 'Yes';
    case 'partial-agreement': return 'Partial';
    case 'ambiguous': return '**Ambiguous — review needed**';
    case 'contradiction': return '**No — contradictions detected**';
    case 'unresolved': return '**Unresolved**';
    case 'maintainer-review-required': return '**Maintainer review required**';
  }
}

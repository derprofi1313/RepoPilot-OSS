import type {
  AnalysisResult,
  Confidence,
  TrustEntry,
  TrustLedger,
} from '../types.js';
import { normalizeContradiction, collectStructuredContradictions } from '../output-normalization.js';

type TrustInput = Omit<AnalysisResult, 'trust'>;

interface EntrySeed {
  statement: string;
  confidence: Confidence;
  evidence: string[];
}

function addEntry(entries: TrustEntry[], seen: Set<string>, seed: EntrySeed): void {
  const key = seed.statement.toLowerCase().trim();
  if (seen.has(key)) return;
  seen.add(key);
  entries.push({
    statement: seed.statement,
    confidence: seed.confidence,
    evidence: [...new Set(seed.evidence.filter(Boolean))],
  });
}

export function synthesizeTrustLedger(result: TrustInput): TrustLedger {
  const observedFacts: TrustEntry[] = [];
  const inferredConclusions: TrustEntry[] = [];
  const behaviorRecommendations: TrustEntry[] = [];
  const maintainerConfirmations: TrustEntry[] = [];
  const aiUncertaintyNotes: TrustEntry[] = [];
  const reviewNotes: TrustEntry[] = [];
  const contradictions: TrustEntry[] = [];

  const observedSeen = new Set<string>();
  const inferredSeen = new Set<string>();
  const behaviorSeen = new Set<string>();
  const confirmationSeen = new Set<string>();
  const aiUncertaintySeen = new Set<string>();
  const reviewSeen = new Set<string>();
  const contradictionSeen = new Set<string>();

  // Observed facts: direct, file-backed signals only.
  if (result.description && result.description.confidence === 'high') {
    addEntry(observedFacts, observedSeen, {
      statement: `Description declared as: ${result.description.value}`,
      confidence: 'high',
      evidence: [result.description.source],
    });
  }

  if (result.primaryLanguage) {
    addEntry(observedFacts, observedSeen, {
      statement: `Primary language by scanned file share: ${result.primaryLanguage.name}.`,
      confidence: 'high',
      evidence: [`${result.primaryLanguage.fileCount} matching source files detected`],
    });
  }

  for (const pm of result.packageManagers) {
    const evidence = pm.lockFile ? [pm.configFile, pm.lockFile] : [pm.configFile];
    addEntry(observedFacts, observedSeen, {
      statement: `Package manager configured: ${pm.name}.`,
      confidence: 'high',
      evidence,
    });
  }

  for (const test of result.testSystems) {
    addEntry(observedFacts, observedSeen, {
      statement: `Test framework detected: ${test.framework}.`,
      confidence: 'high',
      evidence: [test.configFile ?? 'test directory conventions'],
    });
  }

  for (const lint of result.linting) {
    addEntry(observedFacts, observedSeen, {
      statement: `Linting/formatting tool detected: ${lint.tool}.`,
      confidence: 'high',
      evidence: [lint.configFile],
    });
  }

  for (const ci of result.ci) {
    addEntry(observedFacts, observedSeen, {
      statement: `CI platform configured: ${ci.platform}.`,
      confidence: 'high',
      evidence: [ci.configFile],
    });
  }

  if (result.defaultBranch && result.defaultBranch.confidence === 'high') {
    addEntry(observedFacts, observedSeen, {
      statement: `Default branch detected as "${result.defaultBranch.value}".`,
      confidence: 'high',
      evidence: [result.defaultBranch.source],
    });
  }

  // Inferred conclusions: synthesized statements, heuristics, and uncertain findings.
  if (result.description && result.description.confidence !== 'high') {
    addEntry(inferredConclusions, inferredSeen, {
      statement: `Description likely is: ${result.description.value}`,
      confidence: result.description.confidence,
      evidence: [result.description.source],
    });
  }

  if (result.repositoryUnderstanding) {
    addEntry(inferredConclusions, inferredSeen, {
      statement: `Repository classified as "${result.repositoryUnderstanding.repositoryKind}" with role "${result.repositoryUnderstanding.repositoryRole}".`,
      confidence: result.repositoryUnderstanding.architecturalConfidence,
      evidence: ['Repository understanding synthesis', ...result.repositoryUnderstanding.evidence.slice(0, 4)],
    });

    addEntry(inferredConclusions, inferredSeen, {
      statement: `Codebase explanation synthesized with ${result.repositoryUnderstanding.majorFunctionalAreas.length} major functional area(s) and ${result.repositoryUnderstanding.likelyEntrypoints.length} likely entrypoint(s).`,
      confidence: result.repositoryUnderstanding.architecturalConfidence,
      evidence: ['Codebase explanation synthesis', ...result.repositoryUnderstanding.evidence.slice(0, 4)],
    });

    // AI synthesis trust entries — always labeled as inferred, never observed
    if (result.repositoryUnderstanding.synthesisSource === 'hybrid' || result.repositoryUnderstanding.synthesisSource === 'ai-assisted') {
      addEntry(inferredConclusions, inferredSeen, {
        statement: `Repository purpose and codebase explanation were augmented by AI-assisted synthesis (source: ${result.repositoryUnderstanding.synthesisSource}). Treat as interpretation.`,
        confidence: 'medium',
        evidence: ['AI provider synthesis via RepoPilot'],
      });

      if (result.repositoryUnderstanding.aiKeyInsights && result.repositoryUnderstanding.aiKeyInsights.length > 0) {
        addEntry(inferredConclusions, inferredSeen, {
          statement: `AI synthesis produced ${result.repositoryUnderstanding.aiKeyInsights.length} key insight(s) about repository architecture and purpose.`,
          confidence: 'medium',
          evidence: ['AI-assisted synthesis output'],
        });
      }

      const aiNotes = result.repositoryUnderstanding.aiUncertaintyNotes ?? result.repositoryUnderstanding.aiSynthesisNotes ?? [];
      if (aiNotes.length > 0) {
        for (const note of aiNotes.slice(0, 4)) {
          addEntry(aiUncertaintyNotes, aiUncertaintySeen, {
            statement: note,
            confidence: 'low',
            evidence: ['AI-assisted synthesis self-reported uncertainty'],
          });
        }
      }
    }
  }

  if (result.defaultBranch && result.defaultBranch.confidence !== 'high') {
    addEntry(inferredConclusions, inferredSeen, {
      statement: `Default branch is inferred as "${result.defaultBranch.value}" and may require confirmation.`,
      confidence: result.defaultBranch.confidence,
      evidence: [result.defaultBranch.source],
    });
  }

  if (result.contributing.branchStrategy) {
    addEntry(inferredConclusions, inferredSeen, {
      statement: `Branch strategy appears to be ${result.contributing.branchStrategy.value}.`,
      confidence: result.contributing.branchStrategy.confidence,
      evidence: [result.contributing.branchStrategy.source, result.contributing.branchStrategy.note ?? ''],
    });
  }

  for (const ci of result.ci) {
    if (!ci.triggerSummary) continue;
    addEntry(inferredConclusions, inferredSeen, {
      statement: `CI trigger interpretation: ${ci.triggerSummary}`,
      confidence: 'medium',
      evidence: [ci.configFile],
    });
  }

  if (result.ci.length > 0) {
    addEntry(inferredConclusions, inferredSeen, {
      statement: 'CI branch filters do not by themselves define the repository default branch.',
      confidence: 'high',
      evidence: ['CI trigger keys and git default-branch detection are separate signals'],
    });
  }

  if (result.cautionAreas.length > 0) {
    const listed = result.cautionAreas.slice(0, 4).map(area => `"${area.path}"`).join(', ');
    addEntry(inferredConclusions, inferredSeen, {
      statement: `High-risk paths likely include: ${listed}.`,
      confidence: 'high',
      evidence: result.cautionAreas.slice(0, 4).map(area => area.reason),
    });
  }

  if (result.workflow.validationSteps.length > 0) {
    addEntry(inferredConclusions, inferredSeen, {
      statement: `Validation workflow synthesized with ${result.workflow.validationSteps.length} step(s).`,
      confidence: 'medium',
      evidence: ['Derived from detected test, lint, and build signals'],
    });
  }

  const readOnlyCount = result.safeCommands.filter(command => command.risk === 'read-only').length;
  const nonReadOnlyCount = result.safeCommands.length - readOnlyCount;
  if (result.safeCommands.length > 0) {
    addEntry(inferredConclusions, inferredSeen, {
      statement: `Command risk distribution: ${readOnlyCount} read-only vs ${nonReadOnlyCount} mutating/stateful.`,
      confidence: 'medium',
      evidence: ['Command classification heuristics + tool-specific defaults'],
    });
  }

  // Recommendations: compact policy set (avoid duplicating entire workflow lists).
  const recommendationPool = [
    ...result.workflow.changeApproach,
    ...result.workflow.prExpectations,
  ];

  const selectedRecommendations = pickRepresentativeRecommendations(recommendationPool);
  for (const recommendation of selectedRecommendations) {
    addEntry(behaviorRecommendations, behaviorSeen, {
      statement: recommendation,
      confidence: 'high',
      evidence: ['Synthesized from workflow guidance'],
    });
  }

  if (result.workflow.validationSteps.length > 0) {
    addEntry(behaviorRecommendations, behaviorSeen, {
      statement: 'Run required validation commands before considering a change review-ready.',
      confidence: 'high',
      evidence: ['Validation workflow synthesis'],
    });
  }

  // Maintainer confirmations: unresolved uncertainty and high-impact actions.
  const blockingUnknownAreas = new Set(['Default branch', 'Project description', 'Programming languages']);
  for (const unknown of result.unknowns) {
    const target = blockingUnknownAreas.has(unknown.area) ? maintainerConfirmations : reviewNotes;
    const seenSet = blockingUnknownAreas.has(unknown.area) ? confirmationSeen : reviewSeen;
    addEntry(target, seenSet, {
      statement: `${unknown.area}: ${unknown.question}`,
      confidence: 'low',
      evidence: [unknown.suggestion ?? 'No direct signal found during scan'],
    });
  }

  if (result.repositoryUnderstanding && result.repositoryUnderstanding.architecturalConfidence !== 'high') {
    addEntry(reviewNotes, reviewSeen, {
      statement: 'Repository understanding is not high-confidence; verify the architecture summary before broad edits.',
      confidence: 'low',
      evidence: result.repositoryUnderstanding.uncertaintyNotes.length > 0
        ? result.repositoryUnderstanding.uncertaintyNotes
        : ['Architecture confidence is not high'],
    });
  }

  if (result.repositoryUnderstanding?.uncertaintyNotes) {
    for (const note of result.repositoryUnderstanding.uncertaintyNotes) {
      addEntry(reviewNotes, reviewSeen, {
        statement: note,
        confidence: 'low',
        evidence: result.repositoryUnderstanding.evidence.slice(0, 3),
      });
    }
  }

  if (result.repositoryUnderstanding?.maintainerReviewQuestions) {
    for (const note of result.repositoryUnderstanding.maintainerReviewQuestions) {
      addEntry(reviewNotes, reviewSeen, {
        statement: note,
        confidence: 'low',
        evidence: ['Repository understanding review prompts'],
      });
    }
  }

  if (result.repositoryUnderstanding?.reviewNotes) {
    for (const note of result.repositoryUnderstanding.reviewNotes) {
      addEntry(reviewNotes, reviewSeen, {
        statement: note,
        confidence: 'low',
        evidence: result.repositoryUnderstanding.evidence.slice(0, 3),
      });
    }
  }

  if (result.repositoryUnderstanding?.maintainerConfirmations) {
    for (const note of result.repositoryUnderstanding.maintainerConfirmations) {
      addEntry(maintainerConfirmations, confirmationSeen, {
        statement: note,
        confidence: 'low',
        evidence: result.repositoryUnderstanding.evidence.slice(0, 3),
      });
    }
  }

  for (const step of result.workflow.validationSteps) {
    if (step.confidence !== 'low') continue;
    addEntry(reviewNotes, reviewSeen, {
      statement: `Validation step may require correction: ${step.command}`,
      confidence: 'low',
      evidence: ['Step was synthesized with low confidence'],
    });
  }

  for (const command of result.safeCommands) {
    if (!command.requiresConfirmation) continue;
    addEntry(maintainerConfirmations, confirmationSeen, {
      statement: `Explicit maintainer confirmation required before running: ${command.command}`,
      confidence: 'low',
      evidence: [command.rationale ?? `Risk classified as ${command.risk}`],
    });
  }

  const contradictionSources = [
    ...(result.hybridVerdict?.contradictions ?? []),
    ...(result.repositoryUnderstanding?.contradictions ?? []),
  ];
  for (const contradiction of contradictionSources) {
    addEntry(contradictions, contradictionSeen, {
      statement: normalizeContradiction(contradiction),
      confidence: 'low',
      evidence: ['Hybrid contradiction reconciliation'],
    });
  }

  // ── V7: Structured contradictions ──
  // Only genuine contradictions (static-vs-ai) go into the contradictions section.
  // Near-ties, trust adjustments, and other non-genuine items go into reviewNotes.
  const structured = collectStructuredContradictions(result as AnalysisResult);
  for (const sc of structured) {
    const label = `[${sc.dimension}] Static: "${sc.staticClaim}" vs AI: "${sc.aiClaim}" → Final: "${sc.finalClaim}" (severity: ${sc.severity})`;
    if (sc.type === 'static-vs-ai-contradiction') {
      addEntry(contradictions, contradictionSeen, {
        statement: label,
        confidence: 'low',
        evidence: sc.evidence.slice(0, 4),
      });
    } else {
      // Near-ties, model-overreach, trust-adjustments, etc. are review notes, not contradictions
      addEntry(reviewNotes, reviewSeen, {
        statement: label,
        confidence: sc.severity === 'high' ? 'low' : 'medium',
        evidence: sc.evidence.slice(0, 4),
      });
    }
  }

  // ── V7: Categorized maintainer notes ──
  const categorized = result.repositoryUnderstanding?.categorizedNotes ?? [];
  for (const note of categorized) {
    switch (note.category) {
      case 'maintainer-confirmation':
        addEntry(maintainerConfirmations, confirmationSeen, {
          statement: note.statement,
          confidence: note.confidence,
          evidence: note.evidence,
        });
        break;
      case 'review-checkpoint':
      case 'recommended-validation':
        addEntry(reviewNotes, reviewSeen, {
          statement: note.statement,
          confidence: note.confidence,
          evidence: note.evidence,
        });
        break;
      case 'policy-reminder':
        addEntry(behaviorRecommendations, behaviorSeen, {
          statement: note.statement,
          confidence: note.confidence,
          evidence: note.evidence,
        });
        break;
      case 'ai-uncertainty':
        addEntry(aiUncertaintyNotes, aiUncertaintySeen, {
          statement: note.statement,
          confidence: note.confidence,
          evidence: note.evidence,
        });
        break;
    }
  }

  return {
    observedFacts,
    inferredConclusions,
    behaviorRecommendations,
    maintainerConfirmations,
    aiUncertaintyNotes,
    reviewNotes,
    contradictions,
  };
}

function pickRepresentativeRecommendations(recommendations: string[]): string[] {
  const picks: string[] = [];
  const seen = new Set<string>();

  const priorityPatterns: RegExp[] = [
    /evidence|assumption|uncertain/i,
    /small|focused|scope|diff/i,
    /test|validation|lint|type/i,
    /maintainer|confirm|review/i,
    /broad refactor|avoid/i,
  ];

  for (const pattern of priorityPatterns) {
    const match = recommendations.find(recommendation => pattern.test(recommendation) && !seen.has(recommendation.toLowerCase()));
    if (!match) continue;
    seen.add(match.toLowerCase());
    picks.push(match);
    if (picks.length >= 5) return picks;
  }

  for (const recommendation of recommendations) {
    const key = recommendation.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    picks.push(recommendation);
    if (picks.length >= 5) break;
  }

  return picks;
}

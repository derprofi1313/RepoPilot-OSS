import { describe, it, expect } from 'vitest';
import { analyze } from '../../src/pipeline.js';
import {
  generateClaudeMd,
  generateReportMd,
  generateReportJson,
  generateExplainRepo,
} from '../../src/generators/index.js';
import { fixturePath } from '../helpers.js';

// ============================================================
// Evidence Pack
// ============================================================

describe('evidence pack', () => {
  it('builds an evidence pack for a Node project', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.evidencePack).not.toBeNull();
    const pack = result.evidencePack!;

    expect(pack.entries.length).toBeGreaterThan(0);
    expect(pack.entries.length).toBeLessThanOrEqual(24);
    expect(pack.totalTokenEstimate).toBeGreaterThan(0);
    expect(pack.curatedAt).toBeDefined();
    expect(pack.selectionStrategy).toContain('Repository classified as');
    expect(pack.repositoryScale).toBe(result.repositoryInventory.repositoryScale);
  });

  it('evidence pack includes expected categories', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const categories = new Set(result.evidencePack!.entries.map(e => e.category));

    // A Node project should at least have readme and manifest
    expect(categories.has('readme')).toBe(true);
    expect(categories.has('manifest')).toBe(true);
  });

  it('evidence pack entries have required fields', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    for (const entry of result.evidencePack!.entries) {
      expect(entry.path).toBeDefined();
      expect(entry.content.length).toBeGreaterThan(0);
      expect(entry.reason.length).toBeGreaterThan(0);
      expect(entry.category).toBeDefined();
      expect(typeof entry.truncated).toBe('boolean');
      expect(entry.lineCount).toBeGreaterThan(0);
    }
  });

  it('evidence pack respects line limits', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const pack = result.evidencePack!;

    const totalLines = pack.entries.reduce((sum, e) => sum + e.lineCount, 0);
    expect(totalLines).toBeLessThanOrEqual(1800);

    for (const entry of pack.entries) {
      expect(entry.lineCount).toBeLessThanOrEqual(120);
    }
  });

  it('evidence pack captures entrypoints detected by analyzers', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const entryPaths = result.evidencePack!.entries
      .filter(e => e.category === 'entrypoint')
      .map(e => e.path);

    // The node fixture has src/index.ts as an entrypoint
    expect(entryPaths.some(p => p.includes('index.ts'))).toBe(true);
  });

  it('minimal project still gets an evidence pack', async () => {
    const result = await analyze(fixturePath('sample-minimal'));

    expect(result.evidencePack).not.toBeNull();
    expect(result.evidencePack!.entries.length).toBeGreaterThan(0);
  });

  it('Python project evidence pack includes manifest', async () => {
    const result = await analyze(fixturePath('sample-python-project'));

    expect(result.evidencePack).not.toBeNull();
    const manifests = result.evidencePack!.entries.filter(e => e.category === 'manifest');
    expect(manifests.some(m => m.path.includes('pyproject.toml'))).toBe(true);
  });
});

describe('repository inventory', () => {
  it('captures repository scale, staged read plan, and coverage summary', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const inventory = result.repositoryInventory;

    expect(['small', 'medium', 'large']).toContain(inventory.repositoryScale);
    expect(inventory.classifiedFiles.length).toBeGreaterThan(0);
    expect(inventory.readPlan.stageSummaries.length).toBeGreaterThan(0);
    expect(inventory.coverageSummary.filesSelectedForDeepReading).toBeGreaterThan(0);
    expect(inventory.coverageSummary.strategySummary.length).toBeGreaterThan(0);
  });

  it('report.json exposes inventory metadata without chunk content', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));

    expect(json.repositoryInventory).toBeDefined();
    expect(json.repositoryInventory.coverageSummary.filesFullyRead).toBeGreaterThanOrEqual(0);
    expect(json.repositoryInventory.readPlan.stageSummaries.length).toBeGreaterThan(0);
    for (const chunk of json.repositoryInventory.preparedChunks) {
      expect(chunk).not.toHaveProperty('content');
      expect(chunk.id).toBeDefined();
      expect(chunk.filePath).toBeDefined();
    }
  });

  it('repository understanding carries conclusion evidence and section confidence', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const understanding = result.repositoryUnderstanding!;

    expect(understanding.evidenceByConclusion.length).toBeGreaterThan(0);
    expect(understanding.sectionConfidence.repositoryIdentity).toBeDefined();
    expect(understanding.fileCoverageSummary.filesFullyRead).toBeGreaterThanOrEqual(0);
  });
});

// ============================================================
// Static Hybrid Verdict (no AI = null)
// ============================================================

describe('hybrid verdict (static mode)', () => {
  it('hybrid verdict is null when no AI config is provided', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    // In static mode, there's no AI to compare against
    expect(result.hybridVerdict).toBeNull();
  });
});

// ============================================================
// Version and Identity
// ============================================================

describe('version identity', () => {
  it('pipeline produces version 1.0.0', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    expect(result.version).toBe('1.0.0');
  });

  it('report.json contains version 1.0.0', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));
    expect(json.version).toBe('1.0.0');
  });
});

// ============================================================
// Kind Classification with Scored Candidates
// ============================================================

describe('kind classification', () => {
  it('produces repository kind candidates with scores', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.repositoryUnderstanding).not.toBeNull();
    const candidates = result.repositoryUnderstanding!.repositoryKindCandidates;

    expect(candidates.length).toBeGreaterThan(0);
    for (const candidate of candidates) {
      expect(candidate.kind).toBeDefined();
      expect(typeof candidate.score).toBe('number');
      expect(candidate.score).toBeGreaterThanOrEqual(0);
      expect(candidate.reasoning.length).toBeGreaterThan(0);
    }
  });

  it('top kind candidate matches repositoryKind', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const candidates = result.repositoryUnderstanding!.repositoryKindCandidates;

    // Candidates sorted by score — highest should be the chosen kind
    const sorted = [...candidates].sort((a, b) => b.score - a.score);
    expect(sorted[0].kind).toBe(result.repositoryUnderstanding!.repositoryKind);
  });

  it('fixture is not classified as a production product', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    expect(['fixture', 'test-harness', 'example']).toContain(
      result.repositoryUnderstanding!.repositoryKind
    );
  });
});

// ============================================================
// Contradiction Detection
// ============================================================

describe('contradiction detection', () => {
  it('contradictions array exists on repository understanding', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.repositoryUnderstanding).not.toBeNull();
    expect(result.repositoryUnderstanding!.contradictions).toBeInstanceOf(Array);
  });

  it('trust ledger has contradictions section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.trust.contradictions).toBeInstanceOf(Array);
  });
});

// ============================================================
// Change Impact Map
// ============================================================

describe('change impact map', () => {
  it('produces change impact entries', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.repositoryUnderstanding).not.toBeNull();
    const impacts = result.repositoryUnderstanding!.changeImpactMap;

    expect(impacts.length).toBeGreaterThan(0);
    for (const impact of impacts) {
      expect(impact.area).toBeDefined();
      expect(['low', 'medium', 'high']).toContain(impact.riskLevel);
      expect(impact.affectedComponents).toBeInstanceOf(Array);
      expect(impact.relevantTests).toBeInstanceOf(Array);
      expect(impact.validationCommands).toBeInstanceOf(Array);
      expect(typeof impact.mitigation).toBe('string');
      expect(typeof impact.maintainerReviewAdvised).toBe('boolean');
    }
  });

  it('marks high-risk areas for maintainer review', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const impacts = result.repositoryUnderstanding!.changeImpactMap;

    const highRisk = impacts.filter(i => i.riskLevel === 'high');
    for (const impact of highRisk) {
      expect(impact.maintainerReviewAdvised).toBe(true);
    }
  });
});

// ============================================================
// Agent Edit Strategies
// ============================================================

describe('agent edit strategies', () => {
  it('produces agent edit strategy entries', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.repositoryUnderstanding).not.toBeNull();
    const strategies = result.repositoryUnderstanding!.agentEditStrategies;

    expect(strategies.length).toBeGreaterThan(0);
    for (const strategy of strategies) {
      expect(strategy.taskType).toBeDefined();
      expect(strategy.guidance).toBeInstanceOf(Array);
      expect(strategy.guidance.length).toBeGreaterThan(0);
      expect(strategy.readFirst).toBeInstanceOf(Array);
      expect(strategy.validationCommands).toBeInstanceOf(Array);
      expect(strategy.escalationTriggers).toBeInstanceOf(Array);
    }
  });
});

// ============================================================
// Maintainer Review
// ============================================================

describe('maintainer review', () => {
  it('produces maintainer review questions', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.repositoryUnderstanding).not.toBeNull();
    const questions = result.repositoryUnderstanding!.maintainerReviewQuestions;

    expect(questions).toBeInstanceOf(Array);
    expect(questions.length).toBeGreaterThan(0);
    for (const q of questions) {
      expect(q.length).toBeGreaterThan(10);
    }
  });
});

// ============================================================
// Explain This Repo Generator
// ============================================================

describe('explain-this-repo generator', () => {
  it('generates REPO-BRIEF.md content', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('# Explain This Repo: sample-node-project');
    expect(brief).toContain('## What Is This Repository?');
    expect(brief).toContain('## Why Does It Likely Exist?');
  });

  it('includes architecture briefing', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('## Architecture Briefing');
  });

  it('includes functional areas with evidence', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('## Major Functional Areas');
  });

  it('includes entrypoints section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('## Likely Runtime Entrypoints');
  });

  it('includes what to understand before editing', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('## What to Understand Before Editing');
  });

  it('includes change impact section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('## Change Impact Map');
  });

  it('includes agent edit strategies', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('## Agent Edit Strategies');
  });

  it('includes kind classification candidates', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('## Kind Classification');
  });

  it('includes uncertainty notes for under-analyzed projects', async () => {
    const result = await analyze(fixturePath('sample-minimal'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('## General Review Notes');
  });

  it('works for minimal project', async () => {
    const result = await analyze(fixturePath('sample-minimal'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('# Explain This Repo: sample-minimal');
    expect(brief.length).toBeGreaterThan(100);
  });

  it('works for Python project', async () => {
    const result = await analyze(fixturePath('sample-python-project'));
    const brief = generateExplainRepo(result);

    expect(brief).toContain('# Explain This Repo: sample-python-project');
    expect(brief).toContain('Python');
  });
});

// ============================================================
// CLAUDE.md Enhancements
// ============================================================

describe('CLAUDE.md enhancements', () => {
  it('includes change impact section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);

    // Change impact appears in Risk and Escalation section
    expect(claude).toContain('High-risk paths');
  });

  it('includes never-commit-secrets operating rule', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);

    expect(claude).toContain('Never write API keys');
  });

  it('renders agent edit strategies with validation info', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);

    // Strategies show up in Codebase Focus or their own section
    expect(claude).toContain('## Codebase Focus');
  });

  it('preserves all core sections', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);

    expect(claude).toContain('## Repository Purpose');
    expect(claude).toContain('## Codebase Focus');
    expect(claude).toContain('## Operating Rules');
    expect(claude).toContain('## Trust Semantics');
    expect(claude).toContain('## Validation and Command Policy');
    expect(claude).toContain('## Risk and Escalation');
  });
});

// ============================================================
// Report.md Enhancements
// ============================================================

describe('report.md enhancements', () => {
  it('includes evidence pack section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('Evidence Pack');
  });

  it('includes kind classification section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('Kind Classification');
  });

  it('includes change impact section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('Change Impact');
  });

  it('includes agent edit strategy section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('Agent Edit Strateg');
  });

  it('includes maintainer review section', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('Review Queue');
  });

  it('includes uncertainty section for under-analyzed projects', async () => {
    const result = await analyze(fixturePath('sample-minimal'));
    const report = generateReportMd(result);

    expect(report).toContain('General Review Notes');
  });

  it('quick review mentions evidence pack count', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    // Quick review table should have evidence file count
    expect(report).toContain('Evidence pack');
  });

  it('quick review mentions contradiction count', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    expect(report).toContain('Contradictions');
  });
});

// ============================================================
// Report.json Enhancements
// ============================================================

describe('report.json enhancements', () => {
  it('includes evidence pack metadata (no file contents)', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));

    expect(json.evidencePack).toBeDefined();
    expect(json.evidencePack.entryCount).toBeGreaterThan(0);
    expect(json.evidencePack.entries).toBeInstanceOf(Array);

    // Entries should NOT contain file content (privacy/size)
    for (const entry of json.evidencePack.entries) {
      expect(entry).not.toHaveProperty('content');
      expect(entry.path).toBeDefined();
      expect(entry.category).toBeDefined();
      expect(entry.reason).toBeDefined();
    }
  });

  it('includes hybrid verdict (null in static mode)', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));

    expect(json.hybridVerdict).toBeNull();
  });

  it('includes all core structured fields', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));

    expect(json).toHaveProperty('repositoryPurpose');
    expect(json).toHaveProperty('repositoryKind');
    expect(json).toHaveProperty('repositoryRole');
    expect(json).toHaveProperty('codebaseExplanation');
    expect(json).toHaveProperty('majorFunctionalAreas');
    expect(json).toHaveProperty('likelyEntrypoints');
    expect(json).toHaveProperty('centralModules');
    expect(json).toHaveProperty('architecturalConfidence');
    expect(json).toHaveProperty('evidenceReferences');
    expect(json).toHaveProperty('observedSignals');
    expect(json).toHaveProperty('synthesizedSignals');
    expect(json).toHaveProperty('reviewNotes');
    expect(json).toHaveProperty('aiUncertaintyNotes');
  });
});

// ============================================================
// Trust Model Integrity
// ============================================================

describe('trust model integrity', () => {
  it('AI synthesis never appears in observed facts (static mode)', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    for (const entry of result.trust.observedFacts) {
      expect(entry.statement.toLowerCase()).not.toContain('ai-assisted');
      expect(entry.statement.toLowerCase()).not.toContain('ai synthesis');
      expect(entry.statement.toLowerCase()).not.toContain('llm');
    }
  });

  it('evidence pack presence does not taint trust categories', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    // Evidence pack is a tool, not a finding — should not appear in trust entries
    for (const entry of result.trust.observedFacts) {
      expect(entry.statement.toLowerCase()).not.toContain('evidence pack');
    }
    for (const entry of result.trust.inferredConclusions) {
      expect(entry.statement.toLowerCase()).not.toContain('evidence pack');
    }
  });

  it('synthesisSource remains static without AI config', async () => {
    const result = await analyze(fixturePath('sample-node-project'));

    expect(result.aiAnalysis.enabled).toBe(false);
    expect(result.aiAnalysis.synthesisSource).toBe('static');
    expect(result.repositoryUnderstanding!.synthesisSource).toBe('static');
  });
});

// ============================================================
// Evidence Pack Unit Tests
// ============================================================

describe('evidence pack builder', () => {
  it('categories come from a known set', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const validCategories = new Set([
      'readme', 'manifest', 'entrypoint', 'config', 'route-server',
      'ui-component', 'test', 'migration', 'ci-workflow', 'deploy-script',
      'docs', 'code-sample',
    ]);

    for (const entry of result.evidencePack!.entries) {
      expect(validCategories.has(entry.category)).toBe(true);
    }
  });

  it('does not duplicate files across categories', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const paths = result.evidencePack!.entries.map(e => e.path);
    const unique = new Set(paths);

    expect(unique.size).toBe(paths.length);
  });

  it('prioritizes readme over lower-priority categories', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const entries = result.evidencePack!.entries;
    const readmeIndex = entries.findIndex(e => e.category === 'readme');
    const testIndex = entries.findIndex(e => e.category === 'test');

    if (readmeIndex >= 0 && testIndex >= 0) {
      // README should appear before test files (higher priority)
      expect(readmeIndex).toBeLessThan(testIndex);
    }
  });
});

// ============================================================
// Secret Safety
// ============================================================

describe('secret safety', () => {
  it('CLAUDE.md warns against committing API keys', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);

    expect(claude.toLowerCase()).toContain('api key');
  });

  it('no API keys appear in any generated output', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const claude = generateClaudeMd(result);
    const report = generateReportMd(result);
    const json = generateReportJson(result);
    const brief = generateExplainRepo(result);

    const combined = claude + report + json + brief;

    // Common API key patterns should not appear
    expect(combined).not.toMatch(/sk-[a-zA-Z0-9]{20,}/);
    expect(combined).not.toMatch(/sk-ant-[a-zA-Z0-9]{20,}/);
    expect(combined).not.toMatch(/gsk_[a-zA-Z0-9]{20,}/);
  });
});

// ============================================================
// Cross-fixture consistency
// ============================================================

describe('cross-fixture output consistency', () => {
  it('all fixtures produce version 1.0.0', async () => {
    const fixtures = ['sample-node-project', 'sample-python-project', 'sample-minimal'];
    for (const fixture of fixtures) {
      const result = await analyze(fixturePath(fixture));
      expect(result.version).toBe('1.0.0');
    }
  });

  it('all fixtures produce evidence packs', async () => {
    const fixtures = ['sample-node-project', 'sample-python-project', 'sample-minimal'];
    for (const fixture of fixtures) {
      const result = await analyze(fixturePath(fixture));
      expect(result.evidencePack).not.toBeNull();
      expect(result.evidencePack!.entries.length).toBeGreaterThan(0);
    }
  });

  it('all fixtures produce valid explain-repo output', async () => {
    const fixtures = ['sample-node-project', 'sample-python-project', 'sample-minimal'];
    for (const fixture of fixtures) {
      const result = await analyze(fixturePath(fixture));
      const brief = generateExplainRepo(result);
      expect(brief.length).toBeGreaterThan(100);
      expect(brief).toContain(`# Explain This Repo: ${fixture}`);
    }
  });
});

// ============================================================
// Contradiction Deduplication
// ============================================================

describe('contradiction deduplication', () => {
  it('report.md Quick Review contradiction count is deduplicated', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const report = generateReportMd(result);

    // In static mode contradictions should be 0 — the key assertion is
    // that the count matches the deduplicated set, not a naive sum
    const match = report.match(/\| Contradictions \| (\*\*)?(\d+)(\*\*)? \|/);
    expect(match).not.toBeNull();
    const count = parseInt(match![2], 10);

    // Count unique contradictions across all sources
    const allContradictions = new Set<string>();
    if (result.hybridVerdict?.contradictions) {
      for (const c of result.hybridVerdict.contradictions) allContradictions.add(c.toLowerCase().trim());
    }
    if (result.repositoryUnderstanding?.contradictions) {
      for (const c of result.repositoryUnderstanding.contradictions) allContradictions.add(c.toLowerCase().trim());
    }
    for (const entry of result.trust.contradictions) {
      allContradictions.add(entry.statement.toLowerCase().trim());
    }

    expect(count).toBe(allContradictions.size);
  });

  it('report.json contradictions field is deduplicated', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const json = JSON.parse(generateReportJson(result));

    const contradictions: string[] = json.contradictions;
    const lowered = contradictions.map(c => c.toLowerCase().trim());
    const unique = new Set(lowered);
    expect(unique.size).toBe(lowered.length);
  });
});

// ============================================================
// Kind Candidate Uniqueness
// ============================================================

describe('kind candidate uniqueness', () => {
  it('repository kind candidates have unique kinds', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const candidates = result.repositoryUnderstanding!.repositoryKindCandidates;
    const kinds = candidates.map(c => c.kind);
    const uniqueKinds = new Set(kinds);
    expect(uniqueKinds.size).toBe(kinds.length);
  });

  it('top scoring candidate matches selected kind', async () => {
    const result = await analyze(fixturePath('sample-node-project'));
    const candidates = result.repositoryUnderstanding!.repositoryKindCandidates;
    const sorted = [...candidates].sort((a, b) => b.score - a.score);
    expect(sorted[0].kind).toBe(result.repositoryUnderstanding!.repositoryKind);
  });
});

import type { AnalysisResult, UnknownItem } from '../types.js';

/**
 * Identifies gaps in the analysis — things RepoPilot couldn't determine
 * and that a maintainer should confirm. This is central to RepoPilot's
 * philosophy of honest uncertainty.
 */
export function analyzeUnknowns(result: Partial<AnalysisResult>): UnknownItem[] {
  const unknowns: UnknownItem[] = [];

  if (!result.description) {
    unknowns.push({
      area: 'Project description',
      question: 'What is this repository for?',
      suggestion: 'Add a description to package.json, Cargo.toml, pyproject.toml, or the README',
    });
  }

  if (!result.languages || result.languages.length === 0) {
    unknowns.push({
      area: 'Programming languages',
      question: 'No programming languages detected. Is this a code repository?',
    });
  }

  if (!result.testSystems || result.testSystems.length === 0) {
    unknowns.push({
      area: 'Testing',
      question: 'No test framework detected. How should changes be tested?',
      suggestion: 'Add a test framework and document the test command',
    });
  }

  if (!result.buildSystems || result.buildSystems.length === 0) {
    unknowns.push({
      area: 'Build system',
      question: 'No build system detected. How is this project built?',
      suggestion: 'If this is an interpreted language project, this may be expected',
    });
  }

  if (!result.ci || result.ci.length === 0) {
    unknowns.push({
      area: 'Continuous integration',
      question: 'No CI configuration detected. How are changes validated before merging?',
    });
  }

  if (!result.linting || result.linting.length === 0) {
    unknowns.push({
      area: 'Code quality',
      question: 'No linting or formatting tools detected. Are there code style requirements?',
    });
  }

  if (!result.release) {
    unknowns.push({
      area: 'Release process',
      question: 'No release process detected. How are new versions published?',
    });
  }

  if (result.contributing && !result.contributing.hasContributingGuide) {
    unknowns.push({
      area: 'Contribution guidelines',
      question: 'No CONTRIBUTING.md found. Are there specific contribution requirements?',
    });
  }

  if (!result.defaultBranch) {
    unknowns.push({
      area: 'Default branch',
      question: 'Could not determine the default branch. What branch should PRs target?',
    });
  }

  // Flag low-confidence findings
  if (result.description && result.description.confidence === 'low') {
    unknowns.push({
      area: 'Project description',
      question: 'The detected project description has low confidence. Is this accurate?',
      suggestion: `Current guess: "${result.description.value}"`,
    });
  }

  if (result.defaultBranch && result.defaultBranch.confidence === 'low') {
    unknowns.push({
      area: 'Default branch',
      question: `Is "${result.defaultBranch.value}" the correct default branch?`,
    });
  }

  return unknowns;
}

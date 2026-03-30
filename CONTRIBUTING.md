# Contributing to RepoPilot OSS

Thank you for your interest in contributing. This guide will help you get started.

## Development Setup

```sh
git clone https://github.com/repopilot/repopilot-oss.git
cd repopilot-oss
npm install
npm run build
npm test
```

## Project Structure

```
src/
  cli.ts              CLI entry point
  index.ts            Programmatic API
  pipeline.ts         Analysis pipeline orchestration
  scanner.ts          File tree scanner
  types.ts            Shared TypeScript types
  analyzers/          One file per analysis domain
  generators/         Output artifact generators
tests/
  fixtures/           Sample repos for testing
  analyzers/          Unit tests for each analyzer
  integration/        End-to-end pipeline and generator tests
```

## Running Tests

```sh
npm test              # run all tests
npx vitest            # watch mode
npx vitest run -t "languages"  # run specific test
```

## Adding a New Analyzer

1. Create a new file in `src/analyzers/`
2. Export a function that takes `AnalyzerContext` and returns findings
3. Wire it into `src/pipeline.ts`
4. Add it to the barrel export in `src/analyzers/index.ts`
5. Update generators if the new data should appear in output
6. Add tests with appropriate fixtures

## Adding a New Generator

1. Create a new file in `src/generators/`
2. Export a function that takes `AnalysisResult` and returns a string
3. Wire it into the CLI output in `src/cli.ts`
4. Add integration tests

## Code Style

- TypeScript strict mode
- No unnecessary dependencies
- Confidence levels on all findings that involve inference
- Tests for all analyzers

## Pull Requests

- Keep PRs focused on a single change
- Include tests for new functionality
- Run `npm test` and `npx tsc --noEmit` before submitting
- Write clear commit messages

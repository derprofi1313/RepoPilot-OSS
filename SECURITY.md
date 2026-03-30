# Security Policy

## Reporting Vulnerabilities

If you discover a security vulnerability in RepoPilot OSS, please report it responsibly.

**Do not open a public issue for security vulnerabilities.**

Instead, please email the maintainers or use GitHub's private vulnerability reporting feature.

## Scope

RepoPilot handles sensitive data in the following areas:

- **API keys** for AI providers (OpenAI, Anthropic, Google Gemini, OpenRouter)
- **Repository contents** sent to AI providers during AI-assisted analysis
- **Generated reports** that may include repository structure details

## Security Design

- API keys are stored locally in `~/.repopilot-config/` and never committed to version control.
- API keys are masked in all user-facing output (logs, diagnostics, error messages).
- Error messages are sanitized to strip API key patterns before display.
- Generated reports contain no API keys or credentials.
- The Windows launcher uses secure string handling for API key input.
- Environment variables take precedence over stored configuration for CI-safe usage.
- `.env`, `.env.*`, and `ai-config.json` are gitignored by default.

## Best Practices

- Use environment variables for API keys in CI/CD pipelines.
- Rotate API keys if you suspect they have been exposed.
- Review generated `CLAUDE.md` and `report.md` files before committing them to ensure no sensitive information was inadvertently included.

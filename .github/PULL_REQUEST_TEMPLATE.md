## Summary

<!-- What changes, and which repository-analysis workflow improves? -->

## Verification

- [ ] `npm test`
- [ ] `npm run lint`
- [ ] `npm run typecheck`
- [ ] `npm run build`
- [ ] `npm audit --audit-level=high`
- [ ] New behavior has focused regression coverage

## Trust review

- [ ] Provider credentials remain redacted from errors, reports, and logs
- [ ] Untrusted repository content cannot become executable instructions
- [ ] Generated output distinguishes evidence from inference
- [ ] Documentation reflects changed analyzers, providers, or CLI behavior

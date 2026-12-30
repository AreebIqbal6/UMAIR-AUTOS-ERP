## Summary

## Security & Verification Checklist
- [ ] All server routes enforce `requireAuthenticatedOperator`, `requireRoles`, and Zod input validation
- [ ] No cost/profit/secret fields leaked to client `counter` / unprivileged sessions
- [ ] No hardcoded credentials, signing keys, `.env` files, or unsanitized spreadsheet cells
- [ ] `npm run version:check`, `npm run verify`, and `npm audit --omit=dev --audit-level=high` pass with exit code `0`
- [ ] Version bump completed via `npm run bump` when releasing a client update

## Summary

## Security & Verification Checklist
- [ ] All server routes enforce `requireAuthenticatedOperator`, `requireRoles`, and Zod input validation
- [ ] No cost/profit/secret fields leaked to client `cashier` / unprivileged sessions
- [ ] No hardcoded credentials, `.env` files, or unsanitized spreadsheet cells
- [ ] `npm run verify` and `npm audit --audit-level=high` pass with exit code `0`

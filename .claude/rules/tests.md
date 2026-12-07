---
paths:
  - "test/**"
  - "e2e/**"
  - "bin/**"
---

# Tests

- `test/integration`: through real routes (`Redmine::IntegrationTest`), core fixtures only, no mocks of the plugin's own code.
- `e2e/`: Playwright through the browser, against the demo data of `test/e2e_seed.rb`. Assert what the user and the server see (shown values, journals, a second session's view), not internals.
- A test that guards a limit must fail without that limit.

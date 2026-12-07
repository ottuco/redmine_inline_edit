---
paths:
  - "init.rb"
  - "app/**"
  - "lib/**"
  - "config/**"
  - "assets/**"
---

# Plugin code

- Must run on Redmine 6.1 (Rails 7.2) and 7.0 (Rails 8.1). No Redmine 7-only APIs, no core patches, no tables.
- Redmine's own edit form on the ticket page is the single source of truth. The editor writes into the form's fields and Save submits the whole form, so the server sees what the Edit form sends. Never build a request of your own from selected fields: workflow rules, required and read-only fields and conflict checks depend on the full form.
- Plain JavaScript in `assets/javascripts/inline_edit.js`, no build step and no new libraries (Redmine's jQuery and jsToolBar are optional extras). User-facing text goes in `config/locales/en.yml` and reaches the page through the hook's config.

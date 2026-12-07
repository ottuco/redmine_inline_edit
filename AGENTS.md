# Inline edit for Redmine

A Redmine plugin (id `inline_edit`, folder `plugins/inline_edit`) that lets people edit several ticket fields on the ticket page and save them, with a note, in one request. Users and admins read `README.md`; this file is for people and coding agents changing the code.

## Layout

- `init.rb`: registration, version, settings defaults; loads the hook.
- `lib/inline_edit/hooks.rb`: adds the script, stylesheet and config to the ticket page for people who may edit its fields.
- `assets/javascripts/inline_edit.js`: the editor. `assets/stylesheets/inline_edit.css`: its look.
- `app/views/settings/_inline_edit.html.erb`: the settings form. `config/locales/en.yml`: all text.
- `test/integration/`: Rails tests. `test/e2e_seed.rb` and `e2e/`: browser tests.

## Commands

All in Docker against a stock Redmine release; nothing is installed on the host.

- `bin/test 6.1` and `bin/test 7.0`: integration tests plus a production boot check. `TEST=integration/<file>.rb` runs one file.
- `bin/e2e 6.1` and `bin/e2e 7.0`: Playwright tests. `KEEP=1` leaves the demo app on http://127.0.0.1:3002.

## Rules

The rules live in `.claude/rules/`, one file per topic. A file's `paths` frontmatter lists the files it applies to; a file without `paths` applies everywhere. Read the matching rule files before changing code.

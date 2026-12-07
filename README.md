# Inline edit for Redmine

[![CI](https://github.com/ottuco/redmine_inline_edit/actions/workflows/ci.yml/badge.svg)](https://github.com/ottuco/redmine_inline_edit/actions/workflows/ci.yml)

A Redmine plugin that lets you change several fields of a ticket right on the ticket page, add a note, and save it all in one go, without opening the Edit form and without a page reload. Redmine 6.1 or newer (tested on 6.1 and 7.0). MIT licensed. Made by [Ottu](https://ottu.com) for its own Redmine and shared as is.

## What it does

- Each field in the ticket's attribute block gets a pencil: status, priority, assignee, category, target version, start and due dates, % done, estimated time and the custom fields of the block, plus the subject and the description. Click the value or the pencil to change it.
- Changed fields show their new value (`→ Feedback`) and a bar under the block lists how many are unsaved, with a note box, **Save** and **Discard**. Nothing is sent until you press Save.
- **Save sends everything in one request.** A status change, a new assignee and a note land together, as one history entry. That matters when a rule needs them together, for example a workflow that requires a field for a status, or a plugin that refuses a status without a new assignee or a note.
- **A refused save changes nothing.** The error shows in the bar and your changes stay, so you fix the one thing and save again. If someone else changed the ticket meanwhile, nothing is overwritten.
- Leaving the page with unsaved changes asks first. Escape or Cancel undoes the field you are editing; Discard drops all of them.

How: the ticket page already contains Redmine's own edit form, hidden. The plugin fills that form and submits it, so the server receives exactly what the Edit form would send. Workflows, required and read-only fields per status, allowed values, permissions, validations, other plugins' checks and the conflict check all apply unchanged. Changing the status redraws the form for the new status the way the Edit form does, so a field that becomes read-only loses its pencil.

The editor appears only on the ticket page and only for people who may edit the ticket's fields. It adds no tables, routes or core patches: one view hook, one script, one stylesheet.

Known gaps:

- The description can be edited inline only when the ticket has one (an empty description has no block on the page); use the Edit form to add the first one.
- Custom fields shown full width under the attribute block (long text, or any field set to full width) have no pencil yet; use the Edit form for them.
- Fields that are not in the attribute block (tracker, project, parent task, private flag, watchers), files and time logging stay with the Edit form.

## Install

1. Put the plugin in `plugins/inline_edit` in the Redmine directory (the folder name must be `inline_edit`), owned by the user Redmine runs as:

       cd /path/to/redmine/plugins
       git clone --branch v1.0.0 https://github.com/ottuco/redmine_inline_edit.git inline_edit

   or download the release zip from the [Releases](https://github.com/ottuco/redmine_inline_edit/releases) page and unpack it as `plugins/inline_edit`.
2. Restart Redmine.
3. Check Administration > Plugins lists "Inline edit 1.0.0".

Other inline editors (for example redmine_issue_dynamic_edit) add their own pencils to the same block; use one of them, not both.

## Set up

Administration > Plugins > Inline edit > Configure:

| Setting | Meaning |
|---|---|
| Fields not edited inline | Comma-separated field names to leave alone: `status_id`, `priority_id`, `assigned_to_id`, `category_id`, `fixed_version_id`, `start_date`, `due_date`, `done_ratio`, `estimated_hours`, `subject`, `description`, `cf_<id>` |

## Upgrade

Move the old folder outside `plugins/` (a leftover folder there would be loaded too), put the new release in `plugins/inline_edit`, restart. What changed: `CHANGELOG.md`.

## Uninstall

Remove `plugins/inline_edit` and restart. Optionally delete the settings row: `RAILS_ENV=production bundle exec rails runner "Setting.where(name: 'plugin_inline_edit').delete_all"`.

## Development

Everything runs in Docker; nothing is installed on the host. The scripts download a stock Redmine release (checksum-verified) and add this plugin.

    bin/test 6.1        # Rails integration tests + production boot check, Redmine 6.1 (default)
    bin/test 7.0
    bin/e2e 6.1         # Playwright browser tests against demo data (test/e2e_seed.rb)
    bin/e2e 7.0
    bin/e2e 6.1 KEEP=1  # leave the demo app on http://127.0.0.1:3002 (users sara and karim)

## Contributing and security

Issues and pull requests are welcome; please run the four commands above first. Security problems: see `SECURITY.md`.

## License

MIT, see `LICENSE`.

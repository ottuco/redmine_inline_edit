# Inline edit for Redmine

[![CI](https://github.com/ottuco/redmine_inline_edit/actions/workflows/ci.yml/badge.svg)](https://github.com/ottuco/redmine_inline_edit/actions/workflows/ci.yml)

A Redmine plugin that lets you edit a ticket right on its page, Jira style: press **Quick edit** (or click any field) and the ticket's details turn into an edit panel, with **Save changes** and **Cancel** on top. Every field, the subject and the description are edited in place and saved, with an optional note, in one go, without a page reload. Redmine 6.1 or newer (tested on 6.1 and 7.0). MIT licensed. Made by [Ottu](https://ottu.com) for its own Redmine and shared as is.

![Quick edit: the ticket becomes editable in place; a refused save, then status, assignee and note saved together, without a page refresh](docs/quick-edit-demo.gif)

## What it does

- **Quick edit button and click-to-edit.** A Quick edit button sits at the top right of the ticket's details (on a phone, above them); clicking any field's value also opens the panel, with that field focused.
- **Everything in place.** Status, priority, assignee, category, target version, start and due dates, % done, estimated time, the custom fields of the block, the subject and the description (Markdown or Textile toolbar with Edit and Preview tabs) become controls where they are shown. A ticket without a description gets a box to write one.
- **Tags too.** With a tag plugin that adds a Tags row and a select2 tag field to the ticket (RedmineUP Tags, with its row given the `tags` class), the tags are edited in the panel with the same search and "type a new tag" box as on the Edit form. Any other field that a plugin turned into a select2 widget keeps that widget in the panel.
- **The buttons stay in reach.** The panel's head (change count, Cancel, Save changes, and any error) stays pinned at the top of the window while you scroll; on a phone it is a bar at the bottom of the screen.
- **You see what will change.** A changed field gets an amber mark and a "was ..." line with its old value.
- **Save sends everything in one request.** A status change, a new assignee and a note land together, as one history entry. That matters when a rule needs them together, for example a workflow that requires a field for a status, or a plugin that refuses a status without a new assignee or a note.
- **A refused save changes nothing.** The error shows in the panel's head and your changes stay, so you fix the one thing and save again. If someone else changed the ticket meanwhile, nothing is overwritten.
- Esc cancels (asking first when something changed), Ctrl+Enter (Cmd+Enter on a Mac) saves, and leaving the page with unsaved changes asks first.
- **Quick status buttons.** First in the ticket's top action bar (before Edit, Log time, Watch...), one or two buttons move the ticket to its usual next status in one click (for example **→ Resolved** on an Assigned ticket), and a **Move to…** menu lists the other statuses you may set. You choose the steps (see Set up); a button shows only when the workflow lets you make that move. A click saves only the status, without a reload, as one history entry. A refused move (a required field, a note another plugin asks for, someone else's change) saves nothing and opens Quick edit with the new status already picked and the reason on top. With Redmine's own Edit form open, a button sets the status in that form instead, so what you typed there is kept and sent with its Submit.
- **New tickets without a reload.** On the new-ticket page, Create sends the form in the background: a refused ticket shows its errors on top of the form as you left it; an accepted one opens as usual.

How: the ticket page already contains Redmine's own edit form, hidden. The plugin fills that form and submits it, so the server receives exactly what the Edit form would send. Workflows, required and read-only fields per status, allowed values, permissions, validations, other plugins' checks and the conflict check all apply unchanged. Changing the status redraws the form for the new status the way the Edit form does, so a field that becomes read-only turns back into plain text.

The editor appears only on the ticket page and only for people who may edit the ticket's fields (and, for new tickets, on the new-ticket page). It adds no tables, routes or core patches: one view hook, one script, one stylesheet.

Known gaps:

- Custom fields shown full width under the attribute block (long text, or any field set to full width) are not in the panel yet; use the Edit form for them.
- Fields that are not in the attribute block (tracker, project, parent task, private flag, watchers), files and time logging stay with the Edit form.
- A note saved from the panel is always public (no private-notes check box).

## Install

1. Put the plugin in `plugins/inline_edit` in the Redmine directory (the folder name must be `inline_edit`), owned by the user Redmine runs as:

       cd /path/to/redmine/plugins
       git clone --branch v1.3.2 https://github.com/ottuco/redmine_inline_edit.git inline_edit

   or download the release zip from the [Releases](https://github.com/ottuco/redmine_inline_edit/releases) page and unpack it as `plugins/inline_edit`.
2. Restart Redmine.
3. Check Administration > Plugins lists "Inline edit 1.3.2".

Other inline editors (for example redmine_issue_dynamic_edit) change the same block; remove them before installing this one.

## Set up

Administration > Plugins > Inline edit > Configure:

| Setting | Meaning |
|---|---|
| Fields not edited inline | Comma-separated field names to leave alone: `status_id`, `priority_id`, `assigned_to_id`, `category_id`, `fixed_version_id`, `start_date`, `due_date`, `done_ratio`, `estimated_hours`, `tag_list`, `subject`, `description`, `cf_<id>` |
| Quick status steps | One per line, `From status → To status` (`->` works too), by status name, case and spaces ignored. Up to two per status; later lines for the same status are ignored. Names that match no status are listed under the box as not found. Lines that are not a pair of two different statuses, or past the two per status, are listed as not understood. A renamed status stops its step until the line is fixed. Empty: no buttons and no menu. Leaving `status_id` out of inline editing also removes them |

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

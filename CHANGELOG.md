# Changelog

## 1.3.2

- The quick status buttons move to the ticket's top action bar, before Edit, Log time and the rest: a status move is an action on the ticket, and there it covers no field. Quick edit stays at the top right of the fields.
- After a save, links that another plugin's script adds to the action bars (a Reply link, say) no longer appear twice: the bars are redrawn with the rest of the page before that script runs again.
- After a save, the Edit form is no longer lost when a script had moved it into the history (newest first).

## 1.3.1

- Tests only: the quick-step browser tests also pass where other plugins add statuses and status rules (a host app running them with its own seed).

## 1.3.0

- Quick status buttons: the main next step(s) of the ticket's status as one-click buttons next to Quick edit, and a Move to… menu with the other statuses you may set. Steps are a new setting ("Quick status steps", one `From → To` per line, up to two per status); a button shows only when the workflow allows the move. One click saves the status alone, without a reload; a refused move saves nothing and opens Quick edit with the status picked and the reason shown.
- The settings page lists step names that match no status and lines it does not understand.

## 1.2.0

- Tags: a Tags row (class `tags`, form field `issue[tag_list]`, as RedmineUP Tags adds) is edited in the panel.
- A field that another plugin turned into a select2 widget (search, "type a new tag") gets the same widget in the panel.
- Multi-value lists keep the chosen values, not option positions: reordered options and new values (a new tag) save right.

## 1.1.2

- Focused fields get a thin, crisp blue edge instead of a dark ring; controls have square-ish 3px corners.
- A field the theme shows inline (the status badge) takes the full width in the panel, like the others.
- README: a demo GIF.

## 1.1.1

- Sharper look: the button is called Quick edit (no clash with Redmine's Edit), buttons ignore the theme's shadows and press effects, the panel is a white card, the change count is a chip, Cancel and Save show their keys (Esc, Ctrl/Cmd+Enter), errors are an inline notice, and every control has the same size.
- Phones: Quick edit is a full-width button; in edit mode Cancel and Save sit in a bar at the bottom of the screen.

## 1.1.0

- Jira-style edit mode replaces the per-field popovers: an Edit button (or a click on any field) turns the ticket's details into an edit panel, with Save changes and Cancel pinned on top and errors shown there.
- Subject and description are edited in place; the description has the text toolbar with Edit and Preview tabs, and a ticket without a description gets a box to write one.
- Changed fields are marked and show their old value.
- Esc cancels, Ctrl/Cmd+Enter saves.
- The new-ticket page sends the form without a page reload and shows refusals on top of the form.

## 1.0.0

First release: edit status, priority, assignee, category, version, dates, done ratio, estimated time, custom fields, subject and description on the ticket page, then save them all, with an optional note, in one request without a page reload. Uses Redmine's own edit form, so workflows, required and read-only fields, validations and conflict checks apply as on the Edit form. Redmine 6.1 and 7.0.

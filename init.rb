# frozen_string_literal: true

Redmine::Plugin.register :inline_edit do
  name 'Inline edit'
  author 'Ottu'
  url 'https://github.com/ottuco/redmine_inline_edit'
  author_url 'https://ottu.com'
  description 'Edit a ticket in place, Jira style: every field, the subject and the description, saved with a note in one go.'
  version '1.3.0'
  requires_redmine version_or_higher: '6.1.0'
  settings default: { 'excluded_fields' => '', 'quick_steps' => '' }, partial: 'settings/inline_edit'
end

# Redmine runs this file inside Rails' prepare callbacks; lib/ is autoloaded, and naming the class
# loads it, which registers the hook listener.
InlineEdit::Hooks

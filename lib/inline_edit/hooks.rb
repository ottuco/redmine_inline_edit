# frozen_string_literal: true

module InlineEdit
  # Adds the inline editor to the ticket page of anyone who may edit the ticket's fields. Everything
  # else happens in the browser: the editor fills Redmine's own edit form (rendered hidden on the same
  # page) and submits it, so the server sees exactly what the Edit form would send.
  class Hooks < Redmine::Hook::ViewListener
    TEXT_KEYS = %w[pending note save discard none edited not_saved conflict reload done cancel edit yes no].freeze

    def view_layouts_base_html_head(context = {})
      issue = editable_issue(context)
      return '' unless issue

      config = {
        excluded: excluded_fields,
        previewUrl: preview_issue_path(project_id: issue.project, issue_id: issue),
        helpUrl: help_wiki_syntax_path,
        text: TEXT_KEYS.to_h { |k| [k, l("inline_edit.#{k}")] }
      }
      javascript_tag("window.InlineEdit = #{ERB::Util.json_escape(config.to_json)};") +
        stylesheet_link_tag('inline_edit', plugin: 'inline_edit') +
        javascript_include_tag('inline_edit', plugin: 'inline_edit', defer: true)
    end

    private

    def editable_issue(context)
      controller = context[:controller]
      return unless controller.is_a?(IssuesController) && controller.action_name == 'show'

      issue = controller.instance_variable_get(:@issue)
      issue if issue&.persisted? && issue.attributes_editable?
    end

    def excluded_fields
      Setting.plugin_inline_edit['excluded_fields'].to_s.split(/[\s,]+/).reject(&:blank?)
    end
  end
end

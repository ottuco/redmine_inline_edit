# frozen_string_literal: true

module InlineEdit
  # Adds the editor to the ticket page of anyone who may edit the ticket's fields, and the no-reload submit to the
  # new-ticket page. Everything else happens in the browser: on the ticket page the editor fills Redmine's own edit
  # form (rendered hidden on the same page) and submits it, so the server sees exactly what the Edit form would send.
  class Hooks < Redmine::Hook::ViewListener
    TEXT_KEYS = %w[
      edit editing no_changes changes_one changes_other was save_changes saved cancel confirm_cancel note
      note_hint none not_saved conflict reload yes no move_to move_to_label
    ].freeze

    def view_layouts_base_html_head(context = {})
      controller = context[:controller]
      return '' unless controller.is_a?(IssuesController)

      config =
        case controller.action_name
        when 'show' then ticket_config(controller)
        when 'new', 'create' then new_config(controller)
        end
      return '' unless config

      javascript_tag("window.InlineEdit = #{ERB::Util.json_escape(config.to_json)};") +
        stylesheet_link_tag('inline_edit', plugin: 'inline_edit') +
        javascript_include_tag('inline_edit', plugin: 'inline_edit', defer: true)
    end

    private

    def ticket_config(controller)
      issue = controller.instance_variable_get(:@issue)
      return unless issue&.persisted? && issue.attributes_editable?

      {
        mode: 'ticket',
        excluded: excluded_fields,
        quickSteps: quick_steps,
        previewUrl: preview_issue_path(project_id: issue.project, issue_id: issue),
        helpUrl: help_wiki_syntax_path,
        text: TEXT_KEYS.to_h { |k| [k, l("inline_edit.#{k}")] }.merge('description' => l(:field_description))
      }
    end

    def new_config(controller)
      issue = controller.instance_variable_get(:@issue)
      return unless issue&.new_record?

      { mode: 'new', text: TEXT_KEYS.to_h { |k| [k, l("inline_edit.#{k}")] } }
    end

    def quick_steps
      return {} if excluded_fields.include?('status_id')

      QuickSteps.parse(Setting.plugin_inline_edit['quick_steps'])[:steps]
    end

    def excluded_fields
      Setting.plugin_inline_edit['excluded_fields'].to_s.split(/[\s,]+/).reject(&:blank?)
    end
  end
end

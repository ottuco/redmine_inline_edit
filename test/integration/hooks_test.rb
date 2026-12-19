# frozen_string_literal: true

require File.expand_path('../test_helper', __dir__)

# The editor is added to the ticket page, only for people who may edit the ticket's fields, and the no-reload
# submit to the new-ticket page.
class InlineEditHooksTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :user_preferences, :members, :member_roles, :roles,
           :enabled_modules, :issue_statuses, :trackers, :projects_trackers, :issues, :enumerations,
           :workflows, :issue_categories, :versions, :journals, :journal_details, :custom_fields,
           :custom_values, :custom_fields_projects, :custom_fields_trackers

  SCRIPT = 'script[src*="inline_edit"]'

  def setup
    super
    Setting.plugin_inline_edit = { 'excluded_fields' => '', 'quick_steps' => '' }
  end

  def test_ticket_page_has_the_editor_for_someone_who_can_edit
    log_user('jsmith', 'jsmith')
    get '/issues/1'

    assert_response :success
    assert_select SCRIPT, 1
    assert_select 'link[href*="inline_edit"]', 1
    assert_includes response.body, 'window.InlineEdit'
  end

  def test_no_editor_without_permission_to_edit
    Role.find(1).remove_permission!(:edit_issues) # jsmith is a Manager (role 1) on project 1
    log_user('jsmith', 'jsmith')
    get '/issues/1'

    assert_response :success
    assert_select SCRIPT, 0
  end

  def test_no_editor_for_anonymous
    get '/issues/1' # project 1 is public

    assert_response :success
    assert_select SCRIPT, 0
  end

  def test_new_ticket_page_gets_the_no_reload_submit
    log_user('jsmith', 'jsmith')
    get '/projects/ecookbook/issues/new'

    assert_response :success
    assert_select SCRIPT, 1
    assert_includes response.body, '"mode":"new"'
  end

  def test_no_editor_on_other_pages
    log_user('jsmith', 'jsmith')
    ['/issues/1/edit', '/projects/ecookbook/issues'].each do |path|
      get path
      assert_response :success
      assert_select SCRIPT, 0, "no editor on #{path}"
    end
  end

  def test_excluded_fields_reach_the_page
    Setting.plugin_inline_edit = { 'excluded_fields' => 'description, cf_2' }
    log_user('jsmith', 'jsmith')
    get '/issues/1'

    assert_includes response.body, '"excluded":["description","cf_2"]'
  end

  def test_settings_are_saved
    log_user('admin', 'admin')
    post '/settings/plugin/inline_edit', params: { settings: { excluded_fields: 'subject' } }

    assert_equal 'subject', Setting.plugin_inline_edit['excluded_fields']
  end
  # Fixture statuses: 1 New, 2 Assigned, 3 Resolved, 4 Feedback, 5 Closed.
  def quick_steps(text, excluded = '')
    Setting.plugin_inline_edit = { 'excluded_fields' => excluded, 'quick_steps' => text }
  end

  def test_quick_steps_reach_the_page
    quick_steps("New \u2192 Assigned\nNew -> Resolved\nNew \u2192 Closed\nAssigned \u2192 Resolved")
    log_user('jsmith', 'jsmith')
    get '/issues/1'

    assert_includes response.body, '"quickSteps":{"1":[2,3],"2":[3]}'
  end

  def test_steps_match_names_loosely
    quick_steps("  new\u2192 ASSIGNED  ")
    log_user('jsmith', 'jsmith')
    get '/issues/1'

    assert_includes response.body, '"quickSteps":{"1":[2]}'
  end

  def test_no_steps_when_setting_is_empty
    log_user('jsmith', 'jsmith')
    get '/issues/1'

    assert_includes response.body, '"quickSteps":{}'
  end

  def test_no_steps_when_status_is_excluded
    quick_steps("New \u2192 Assigned", 'status_id')
    log_user('jsmith', 'jsmith')
    get '/issues/1'

    assert_includes response.body, '"quickSteps":{}'
  end

  def test_unknown_status_names_are_listed_on_the_settings_page
    quick_steps("New \u2192 Relesed\nBogus \u2192 Closed")
    log_user('admin', 'admin')
    get '/settings/plugin/inline_edit'

    assert_response :success
    assert_select '.ie-unknown-steps', text: /Relesed.*Bogus/m
  end

  def test_quick_steps_setting_is_saved
    log_user('admin', 'admin')
    post '/settings/plugin/inline_edit', params: { settings: { excluded_fields: '', quick_steps: "New \u2192 Assigned" } }

    assert_equal "New \u2192 Assigned", Setting.plugin_inline_edit['quick_steps']
  end
  def test_lines_that_are_not_understood_are_listed_on_the_settings_page
    quick_steps("New \u2013 Assigned\nNew \u2192 Assigned \u2192 Resolved\nNew \u2192 New")
    log_user('admin', 'admin')
    get '/settings/plugin/inline_edit'

    assert_select '.ie-bad-steps', text: /New \u2013 Assigned.*Assigned \u2192 Resolved.*New \u2192 New/m
  end
end

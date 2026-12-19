# frozen_string_literal: true

# Demo data for the Playwright end-to-end tests (e2e/), loaded by bin/test SERVER=1 SEED=e2e on top of
# Redmine's fixtures. Fictional people in a throwaway database: the password below exists nowhere else.
# Safe to run twice.
#
# It refuses to run anywhere but a development SQLite database started for the tests (E2E_SEED=1), since
# it creates users with a known password and changes workflows.
unless Rails.env.development? && ActiveRecord::Base.connection.adapter_name.match?(/sqlite/i) && ENV['E2E_SEED'] == '1'
  abort 'e2e_seed.rb refused: it only runs in development on SQLite with E2E_SEED=1 (bin/test SEED=e2e)'
end

module InlineEditE2eSeed
  PASSWORD = 'demo-pass-123' # test credential, fictional, demo DB only

  module_function

  def run
    ActionMailer::Base.perform_deliveries = false
    trackers = Tracker.where(name: ['Bug', 'Feature request']).sorted.to_a
    statuses = IssueStatus.where(name: %w[New Assigned Resolved Feedback Closed]).to_a
    by_name = statuses.index_by(&:name)

    role = Role.find_or_initialize_by(name: 'Editor')
    role.permissions = %i[view_issues add_issues edit_issues add_issue_notes]
    role.issues_visibility = 'all'
    role.assignable = true
    role.save!

    trackers.product(statuses, statuses).each do |tracker, from, to|
      next if from == to

      WorkflowTransition.find_or_create_by!(role_id: role.id, tracker_id: tracker.id, old_status_id: from.id, new_status_id: to.id)
    end
    # Quick status steps: the editor may not move a ticket from Feedback to Closed, so that step shows no button.
    WorkflowTransition.where(role_id: role.id, old_status_id: by_name['Feedback'].id,
                             new_status_id: by_name['Closed'].id).delete_all
    Setting.plugin_inline_edit = {
      'excluded_fields' => '',
      'quick_steps' => "New \u2192 Assigned\nNew \u2192 Resolved\nAssigned \u2192 Resolved\nFeedback \u2192 Closed"
    }
    # Workflow field rules, to show that the editor follows them: Resolved needs an estimated time, and
    # the priority of a Closed ticket is read-only.
    trackers.each do |tracker|
      rule(role, tracker, by_name['Resolved'], 'estimated_hours', 'required')
      rule(role, tracker, by_name['Closed'], 'priority_id', 'readonly')
    end

    platforms = IssueCustomField.find_by(name: 'Platforms') || IssueCustomField.new(name: 'Platforms')
    platforms.assign_attributes(field_format: 'list', possible_values: %w[iOS Android Web], multiple: true,
                                edit_tag_style: 'check_box', is_for_all: true, visible: true)
    platforms.trackers = trackers
    platforms.save!

    channel = IssueCustomField.find_by(name: 'Channel') || IssueCustomField.new(name: 'Channel')
    channel.assign_attributes(field_format: 'list', possible_values: %w[Email Phone Chat], multiple: false,
                              edit_tag_style: 'check_box', is_for_all: true, visible: true)
    channel.trackers = trackers
    channel.save!

    components = IssueCustomField.find_by(name: 'Components') || IssueCustomField.new(name: 'Components')
    components.assign_attributes(field_format: 'list', possible_values: %w[API Checkout Dashboard], multiple: true,
                                 edit_tag_style: '', is_for_all: true, visible: true)
    components.trackers = trackers
    components.save!

    project = Project.find_by(identifier: 'inline-demo') || Project.new
    project.assign_attributes(name: 'Inline Demo', identifier: 'inline-demo', is_public: false,
                              description: 'Demo project for the inline edit end-to-end tests')
    project.enabled_module_names = %w[issue_tracking]
    project.trackers = trackers
    project.save!

    %w[sara karim].each { |login| member(project, person(login), role) }
    puts "e2e seed ok: project #{project.identifier}, users sara and karim"
  end

  def rule(role, tracker, status, field, value)
    WorkflowPermission.find_or_initialize_by(role_id: role.id, tracker_id: tracker.id, old_status_id: status.id,
                                             field_name: field).update!(rule: value)
  end

  def person(login)
    names = { 'sara' => %w[Sara Khan], 'karim' => %w[Karim Aziz] }[login]
    user = User.find_by(login: login) || User.new
    user.assign_attributes(login: login, firstname: names[0], lastname: names[1], mail: "#{login}@demo.invalid",
                           language: 'en', status: User::STATUS_ACTIVE)
    user.password = user.password_confirmation = PASSWORD
    user.must_change_passwd = false
    user.save!
    user
  end

  def member(project, user, role)
    member = Member.find_by(project_id: project.id, user_id: user.id)
    member ? member.role_ids = [role.id] : Member.create!(project: project, user: user, role_ids: [role.id])
  end
end

InlineEditE2eSeed.run

# frozen_string_literal: true

module InlineEdit
  # The "Quick status steps" setting: one "From → To" pair per line (status names, "->" works too), at most two
  # per From status. A step's button shows only when Redmine's workflow lets the person make that move.
  module QuickSteps
    MAX_PER_STATUS = 2
    ARROW = /\s*(?:→|->)\s*/

    module_function

    # -> { steps: { from_id => [to_id, ...] }, unknown: [name, ...] }
    def parse(text)
      by_name = IssueStatus.all.index_by { |s| key(s.name) }
      steps = Hash.new { |h, k| h[k] = [] }
      unknown = []
      text.to_s.each_line do |line|
        names = line.split(ARROW)
        next unless names.size == 2 && names.none?(&:blank?)

        from, to = names.map { |n| by_name[key(n)] }
        names.zip([from, to]).each { |n, s| unknown << n.squish unless s }
        next unless from && to && from != to

        list = steps[from.id]
        list << to.id unless list.include?(to.id) || list.size >= MAX_PER_STATUS
      end
      { steps: steps.to_h, unknown: unknown.uniq }
    end

    def key(name)
      name.to_s.squish.downcase
    end
  end
end

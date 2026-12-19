# frozen_string_literal: true

module InlineEdit
  # The "Quick status steps" setting: one "From → To" pair per line (status names, "->" works too), at most two
  # per From status. A step's button shows only when Redmine's workflow lets the person make that move.
  module QuickSteps
    MAX_PER_STATUS = 2
    ARROW = /\s*(?:→|->)\s*/

    module_function

    # -> { steps: { from_id => [to_id, ...] }, unknown: [name, ...], bad: [line, ...] }
    # bad: lines that are not one "From → To" pair, move to the same status, or are past the two per status.
    def parse(text)
      by_name = IssueStatus.all.index_by { |s| key(s.name) }
      steps = Hash.new { |h, k| h[k] = [] }
      unknown = []
      bad = []
      text.to_s.each_line do |line|
        next if line.blank?

        names = line.strip.split(ARROW)
        unless names.size == 2 && names.none?(&:blank?)
          bad << line.squish
          next
        end

        from, to = names.map { |n| by_name[key(n)] }
        names.zip([from, to]).each { |n, s| unknown << n.squish unless s }
        next unless from && to

        list = steps[from.id]
        if from == to || list.size >= MAX_PER_STATUS
          bad << line.squish
        else
          list << to.id unless list.include?(to.id)
        end
      end
      { steps: steps.to_h, unknown: unknown.uniq, bad: bad }
    end

    def key(name)
      name.to_s.squish.downcase
    end
  end
end

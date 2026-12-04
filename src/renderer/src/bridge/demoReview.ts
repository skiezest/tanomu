import type { ScopBridge } from '@shared/bridge'
import type { DiffGuide } from '@shared/diff-guide'
import type { ChangedFile, FileDiff, ReviewChanges, ReviewEvent } from '@shared/review'
import { lineDiff } from './demoLineDiff'

/**
 * The review area in the browser: a sample change (a paywall copy experiment in
 * an iOS app) served as real diffs. It is live like the desktop app's: when a
 * task's agent is sent review comments, the demo applies a fix to the commented
 * lines a moment later and pushes the new file list, so comments turn
 * "addressed" and the changed lines flash.
 */

export interface SampleFile {
  path: string
  oldPath?: string
  before: string
  after: string
  binary?: boolean
  generated?: boolean
}

const PAYWALL_VIEW_BEFORE = `import SwiftUI

struct PaywallView: View {
    @StateObject private var model = PaywallViewModel()
    @Environment(\\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 24) {
            Text("Go Pro")
                .font(.largeTitle.bold())
            Text("Unlock every feature.")
                .foregroundStyle(.secondary)

            ForEach(model.plans) { plan in
                PlanRow(plan: plan, selected: plan == model.selected)
                    .onTapGesture { model.selected = plan }
            }

            Button("Continue") {
                Task { await model.purchase() }
            }
            .buttonStyle(.borderedProminent)

            Button("Not now") { dismiss() }
                .font(.footnote)
        }
        .padding(24)
    }
}
`

const PAYWALL_VIEW_AFTER = `import SwiftUI

struct PaywallView: View {
    @StateObject private var model = PaywallViewModel()
    @Environment(\\.dismiss) private var dismiss
    let copy: PaywallCopy

    var body: some View {
        VStack(spacing: 20) {
            Image("paywall-hero")
                .resizable()
                .scaledToFit()
                .frame(maxHeight: 180)

            Text(copy.headline)
                .font(.largeTitle.bold())
                .multilineTextAlignment(.center)
            Text(copy.subheadline)
                .foregroundStyle(.secondary)

            ForEach(model.plans) { plan in
                PlanCard(plan: plan, selected: plan == model.selected, badge: copy.badge(for: plan))
                    .onTapGesture { model.selected = plan }
            }

            Button(copy.cta) {
                Task { await model.purchase() }
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)

            Text("Cancel anytime. \\(model.selected?.price ?? "") per year after the trial.")
                .font(.caption)
                .foregroundStyle(.tertiary)

            Button("Not now") { dismiss() }
                .font(.footnote)
        }
        .padding(24)
        .task { model.track(.paywallShown(variant: copy.variant)) }
    }
}
`

const COPY_AFTER = `import Foundation

/// The paywall's words, per experiment arm. Assigned once per install.
struct PaywallCopy: Equatable {
    enum Variant: String, CaseIterable { case control, outcome, trial }

    let variant: Variant
    let headline: String
    let subheadline: String
    let cta: String

    static func make(_ variant: Variant) -> PaywallCopy {
        switch variant {
        case .control:
            return PaywallCopy(variant: variant, headline: "Go Pro", subheadline: "Unlock every feature.", cta: "Continue")
        case .outcome:
            return PaywallCopy(variant: variant, headline: "Build habits that stick", subheadline: "People on Pro keep a streak 2× longer.", cta: "Start my streak")
        case .trial:
            return PaywallCopy(variant: variant, headline: "Try Pro free for 7 days", subheadline: "Then $29.99/year. Cancel anytime.", cta: "Start free trial")
        }
    }

    func badge(for plan: Plan) -> String? {
        plan.period == .year ? "Save 40%" : nil
    }
}
`

const MODEL_BEFORE = `import StoreKit

@MainActor
final class PaywallViewModel: ObservableObject {
    @Published var plans: [Plan] = []
    @Published var selected: Plan?

    func load() async {
        plans = await Store.shared.plans()
        selected = plans.first
    }

    func purchase() async {
        guard let plan = selected else { return }
        try? await Store.shared.buy(plan)
    }
}
`

const MODEL_AFTER = `import StoreKit

@MainActor
final class PaywallViewModel: ObservableObject {
    @Published var plans: [Plan] = []
    @Published var selected: Plan?
    @Published var purchaseError: String?

    func load() async {
        plans = await Store.shared.plans()
        selected = plans.first { $0.period == .year } ?? plans.first
    }

    func purchase() async {
        guard let plan = selected else { return }
        try? await Store.shared.buy(plan)
        track(.purchaseTapped(plan: plan.id))
    }

    func track(_ event: Analytics.Event) {
        Analytics.shared.log(event)
    }
}
`

const PLAN_BEFORE = `import SwiftUI

struct PlanRow: View {
    let plan: Plan
    let selected: Bool

    var body: some View {
        HStack {
            Text(plan.title)
            Spacer()
            Text(plan.price)
        }
        .padding()
        .background(selected ? Color.primary.opacity(0.1) : .clear)
    }
}
`

const PLAN_AFTER = `import SwiftUI

struct PlanCard: View {
    let plan: Plan
    let selected: Bool
    var badge: String? = nil

    var body: some View {
        HStack {
            Text(plan.title)
            if let badge { Text(badge).font(.caption.bold()) }
            Spacer()
            Text(plan.price)
        }
        .padding()
        .background(selected ? Color.primary.opacity(0.1) : .clear)
    }
}
`

const TESTS_AFTER = `import XCTest
@testable import App

final class PaywallCopyTests: XCTestCase {
    func testEveryVariantHasCopy() {
        for variant in PaywallCopy.Variant.allCases {
            let copy = PaywallCopy.make(variant)
            XCTAssertFalse(copy.headline.isEmpty)
            XCTAssertFalse(copy.cta.isEmpty)
        }
    }

    func testControlKeepsTodaysWords() {
        XCTAssertEqual(PaywallCopy.make(.control).headline, "Go Pro")
    }
}
`

const STRINGS_BEFORE = `"paywall.title" = "Go Pro";
"paywall.subtitle" = "Unlock every feature.";
"paywall.continue" = "Continue";
"paywall.notNow" = "Not now";
`

const STRINGS_AFTER = `"paywall.title" = "Go Pro";
"paywall.subtitle" = "Unlock every feature.";
"paywall.continue" = "Continue";
"paywall.notNow" = "Not now";
"paywall.outcome.title" = "Build habits that stick";
"paywall.outcome.cta" = "Start my streak";
"paywall.trial.title" = "Try Pro free for 7 days";
"paywall.trial.cta" = "Start free trial";
"paywall.fineprint" = "Cancel anytime. %@ per year after the trial.";
`

function sampleFiles(): SampleFile[] {
  return [
    { path: 'App/Sources/Paywall/PaywallView.swift', before: PAYWALL_VIEW_BEFORE, after: PAYWALL_VIEW_AFTER },
    { path: 'App/Sources/Paywall/PaywallCopy.swift', before: '', after: COPY_AFTER },
    { path: 'App/Sources/Paywall/PaywallViewModel.swift', before: MODEL_BEFORE, after: MODEL_AFTER },
    { path: 'App/Sources/Paywall/PlanCard.swift', oldPath: 'App/Sources/Paywall/PlanRow.swift', before: PLAN_BEFORE, after: PLAN_AFTER },
    { path: 'App/Resources/en.lproj/Localizable.strings', before: STRINGS_BEFORE, after: STRINGS_AFTER },
    { path: 'App/Resources/Assets.xcassets/paywall-hero.imageset/hero@3x.png', before: '', after: '', binary: true },
    { path: 'App/Tests/PaywallTests/PaywallCopyTests.swift', before: '', after: TESTS_AFTER },
  ]
}

/**
 * Fixes the demo agent makes for comments on lines it recognises; any other
 * commented line gets a small edit, so the comment still reads as addressed.
 */
const FIXES: [RegExp, (line: string) => string][] = [
  [/Text\("Cancel anytime/, (line) => line.replace(/Text\(".*"\)/, 'Text(copy.finePrint(price: model.selected?.localizedPrice))')],
  [/try\? await Store\.shared\.buy/, (line) => line.replace('try? await Store.shared.buy(plan)', 'do { try await Store.shared.buy(plan) } catch { purchaseError = error.localizedDescription }')],
  [/"Then \$29\.99\/year/, (line) => line.replace('"Then $29.99/year. Cancel anytime."', 'String(localized: "paywall.trial.subtitle")')],
  [/Save 40%/, (line) => line.replace('"Save 40%"', 'plan.savingsLabel')],
]

/** Lines start..end (1-based) of `text` after the demo agent's fix. */
function fixLines(text: string, start: number, end: number): string {
  const lines = text.split('\n')
  let fixed = false
  for (let n = start; n <= end && n <= lines.length; n++) {
    const known = FIXES.find(([pattern]) => pattern.test(lines[n - 1]))
    if (known) {
      lines[n - 1] = known[1](lines[n - 1])
      fixed = true
    }
  }
  if (!fixed && lines[start - 1] !== undefined) lines[start - 1] += ' // reviewed'
  return lines.join('\n')
}

/** A task's own sample change; tasks without one get the paywall change. */
export type SampleChangeFor = (taskId: string) => { branch: string; files: SampleFile[] } | undefined

export function createWebReview(changeFor?: SampleChangeFor): ScopBridge['review'] & { applyComments(taskId: string, prompt: string, inReview?: boolean): void } {
  const listeners = new Set<(event: ReviewEvent) => void>()
  const states = new Map<string, { files: SampleFile[]; branch: string; version: number }>()

  const stateFor = (taskId: string) => {
    let state = states.get(taskId)
    if (!state) {
      const own = changeFor?.(taskId)
      state = own ? { files: own.files.map((file) => ({ ...file })), branch: own.branch, version: 0 } : { files: sampleFiles(), branch: 'scop/scp-6-paywall-copy-experiment', version: 0 }
      states.set(taskId, state)
    }
    return state
  }

  const changes = (taskId: string): ReviewChanges => {
    const { files, branch, version } = stateFor(taskId)
    return {
      base: 'main',
      mergeBase: 'demo',
      branch,
      at: Date.now(),
      files: files
        .map((file): ChangedFile => {
          let additions = 0
          let deletions = 0
          for (const hunk of file.binary ? [] : lineDiff(file.before, file.after)) {
            for (const line of hunk.lines) {
              if (line.kind === 'add') additions++
              else if (line.kind === 'del') deletions++
            }
          }
          return {
            path: file.path,
            oldPath: file.oldPath,
            status: file.oldPath ? 'renamed' : file.before ? 'modified' : 'added',
            additions,
            deletions,
            binary: !!file.binary,
            large: false,
            generated: !!file.generated,
            signature: `${version}:${file.after.length}:${hash(file.after)}`,
          }
        })
        .sort((a, b) => a.path.localeCompare(b.path)),
    }
  }

  const emit = (event: ReviewEvent) => listeners.forEach((listener) => listener(event))

  return {
    // A commit range (a diff material) in the demo: a stable part of the sample, as if it were one PR of a stack.
    changes: async (target) => {
      if (!target.head) return changes(target.taskId)
      const all = changes(`${target.taskId}:range`)
      const part = all.files.filter((file) => parseInt(hash(`${target.head}:${file.path}`), 36) % 2 === 0)
      return { ...all, base: target.base ?? 'main', branch: target.head, files: part.length ? part : all.files.slice(0, 1) }
    },

    async fileDiff(target, _against, wanted): Promise<FileDiff> {
      const key = target.head ? `${target.taskId}:range` : target.taskId
      const file = stateFor(key).files.find((f) => f.path === wanted.path)
      if (!file) return { path: wanted.path, status: wanted.status, binary: false, hunks: [] }
      const status = changes(key).files.find((f) => f.path === file.path)!.status
      return { path: file.path, oldPath: file.oldPath, status, binary: !!file.binary, hunks: file.binary ? [] : lineDiff(file.before, file.after) }
    },

    watch: async () => undefined,
    unwatch: async () => undefined,
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    /** The demo agent "addresses" each comment in the prompt: edits its lines, then the worktree "changes". */
    applyComments(taskId, prompt, inReview) {
      const batch = batchItems(prompt)
      // Comments asking for a change (questions only get an answer), or the lines a change asked for in the conversation names.
      const targets: (readonly [unknown, string, string, string | undefined])[] = batch.filter((c) => !c.question && !c.removed).map((c) => [c.ref, c.path, String(c.start), String(c.end)] as const)
      if (!batch.length && inReview && !/\?\s*$/.test(prompt.trim())) targets.push(...[...prompt.matchAll(/`([^`\s]+\.[a-z]+):(\d+)(?:-(\d+))?`(?! \(removed)/g)].map((m) => [m[0], m[1], m[2], m[3]] as const))
      if (!targets.length) return
      window.setTimeout(() => {
        const state = stateFor(taskId)
        for (const [, path, start, end] of targets) {
          const file = state.files.find((f) => f.path === path)
          if (!file || file.binary) continue
          file.after = fixLines(file.after, Number(start), Number(end ?? start))
        }
        state.version++
        emit({ type: 'changed', taskId, changes: changes(taskId) })
      }, 2600)
    },
  }
}

/** A comment in a review batch (see review/comments.ts reviewPrompt), as the demo agent reads it. */
export interface BatchItem {
  ref: string
  path: string
  start: number
  end: number
  removed: boolean
  /** The newest thing you said in its thread asks something. */
  question: boolean
}

export function batchItems(prompt: string): BatchItem[] {
  const items: BatchItem[] = []
  for (const block of prompt.split(/\n\n(?=\*\*C\d+ · `)/)) {
    const head = /^\*\*(C\d+) · `([^`]+):(\d+)(?:-(\d+))?`\*\*(.*)$/m.exec(block)
    if (!head) continue
    const last = block.split('\n').filter((line) => line.startsWith('> ')).at(-1)?.slice(2) ?? ''
    items.push({ ref: head[1], path: head[2], start: Number(head[3]), end: Number(head[4] ?? head[3]), removed: head[5].includes('(removed'), question: /\?\s*$/.test(last) || /^(why|what|how|where|when|which|who|is|are|does|do|can|could|should|would)\b/i.test(last) })
  }
  return items
}

function hash(text: string): string {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** What the demo agent writes when asked to explain the paywall diff: real lines of the sample files. */
export function demoGuide(): DiffGuide {
  const P = 'App/Sources/Paywall/'
  return {
    createdAt: new Date().toISOString(),
    files: [
      { path: `${P}PaywallCopy.swift`, summary: 'New: the three experiment arms and their words, chosen once per install.', weight: 'key' },
      { path: `${P}PaywallViewModel.swift`, summary: 'Purchase flow now logs the tap and keeps the yearly plan selected first.', weight: 'key' },
      { path: `${P}PaywallView.swift`, summary: 'Reads its words from PaywallCopy instead of hard-coded strings, and shows the plan badge.', weight: 'normal' },
      { path: `${P}PlanCard.swift`, summary: 'PlanRow renamed to PlanCard, with a badge slot. No behaviour change.', weight: 'skim' },
      { path: 'App/Resources/en.lproj/Localizable.strings', summary: 'Strings for the new arms.', weight: 'skim' },
      { path: 'App/Tests/PaywallTests/PaywallCopyTests.swift', summary: 'Covers each arm’s copy and the yearly badge.', weight: 'normal' },
    ],
    notes: [
      { path: `${P}PaywallCopy.swift`, line: 5, side: 'new', kind: 'why', title: 'An enum, not a string', text: 'The arm comes from the experiment flag as a string; parsing it into `Variant` once means a typo in the flag falls back to `control` instead of showing an empty paywall.' },
      { path: `${P}PaywallCopy.swift`, line: 12, endLine: 20, side: 'new', kind: 'explain', text: 'One place builds the words for each arm. The view never branches on the variant itself, so adding an arm is one `case` here plus its strings.' },
      { path: `${P}PaywallCopy.swift`, line: 24, side: 'new', kind: 'check', text: '“Save 40%” is a fixed string. It is right for today’s prices ($4.99/month vs $29.99/year) but won’t follow a price change.' },
      { path: `${P}PaywallViewModel.swift`, line: 16, endLine: 17, side: 'new', kind: 'risk', title: 'Failed purchases are counted as taps', text: '`try?` swallows the error, and the tap is logged either way, so a failed or cancelled purchase still reports `purchaseTapped`. `purchaseError` is never set, so the user sees nothing either.' },
      { path: `${P}PaywallViewModel.swift`, line: 11, side: 'new', kind: 'explain', text: 'The yearly plan is selected first when there is one; that is what the badge and the trial copy assume.' },
      { path: `${P}PaywallView.swift`, line: 32, side: 'new', kind: 'check', text: 'The fine print says “per year” whatever plan is selected. With the monthly plan picked it reads “$4.99 per year”.' },
      { path: `${P}PaywallView.swift`, line: 40, side: 'new', kind: 'explain', text: 'The exposure event fires when the paywall appears, tagged with the arm, which is what the experiment’s analysis reads.' },
    ],
  }
}

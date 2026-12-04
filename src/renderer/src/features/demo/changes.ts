import type { SampleFile } from '@/bridge/demoReview'

/** A demo task's change, served by the in-page review bridge as real diffs. */
export interface DemoChange {
  branch: string
  files: SampleFile[]
}

const PANTRY_STORE_BEFORE = `import Foundation
import Observation

@Observable
final class PantryStore {
    private(set) var items: [PantryItem] = []
    private let database: KettleDatabase

    init(database: KettleDatabase) {
        self.database = database
        items = database.pantryItems()
    }

    func update(_ item: PantryItem, quantity: Double) {
        guard let index = items.firstIndex(of: item) else { return }
        items[index].quantity = quantity
        database.save(items[index])
    }

    var runningLow: [PantryItem] {
        items.filter { $0.quantity <= $0.lowThreshold }
    }
}
`

const PANTRY_STORE_AFTER = `import Foundation
import Observation
import WidgetKit

@Observable
final class PantryStore {
    private(set) var items: [PantryItem] = []
    private let database: KettleDatabase
    private let snapshot: WidgetSnapshotWriter

    init(database: KettleDatabase, snapshot: WidgetSnapshotWriter = .appGroup) {
        self.database = database
        self.snapshot = snapshot
        items = database.pantryItems()
    }

    func update(_ item: PantryItem, quantity: Double) {
        guard let index = items.firstIndex(of: item) else { return }
        items[index].quantity = quantity
        database.save(items[index])
        publishLowStock()
    }

    var runningLow: [PantryItem] {
        items
            .filter { $0.quantity <= $0.lowThreshold }
            .sorted { $0.quantity / $0.lowThreshold < $1.quantity / $1.lowThreshold }
    }

    /// Widgets read this snapshot from the App Group; they never open the database.
    private func publishLowStock() {
        snapshot.write(PantrySnapshot(items: runningLow.prefix(3).map(PantrySnapshot.Item.init), total: runningLow.count))
        WidgetCenter.shared.reloadTimelines(ofKind: PantryWidget.kind)
    }
}
`

const PANTRY_WIDGET = `import SwiftUI
import WidgetKit

struct PantryWidget: Widget {
    static let kind = "PantryWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Self.kind, provider: PantryProvider()) { entry in
            PantryWidgetView(entry: entry)
                .containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName(String(localized: "widget.pantry.name"))
        .description(String(localized: "widget.pantry.description"))
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

struct PantryWidgetView: View {
    let entry: PantryEntry
    @Environment(\\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .systemSmall:
            VStack(alignment: .leading, spacing: Spacing.xs) {
                Label("widget.pantry.title", systemImage: "basket")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Color.paprika)
                Spacer()
                Text(entry.snapshot.total, format: .number)
                    .font(.largeTitle.bold())
                Text("widget.pantry.runningLow")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        case .systemMedium, .accessoryRectangular:
            PantryList(items: entry.snapshot.items)
        @unknown default:
            PantryList(items: entry.snapshot.items)
        }
    }
}
`

const PANTRY_ENTRY = `import WidgetKit

struct PantryEntry: TimelineEntry {
    let date: Date
    let snapshot: PantrySnapshot
}

struct PantryProvider: TimelineProvider {
    func placeholder(in context: Context) -> PantryEntry {
        PantryEntry(date: .now, snapshot: .preview)
    }

    func getSnapshot(in context: Context, completion: @escaping (PantryEntry) -> Void) {
        completion(PantryEntry(date: .now, snapshot: WidgetSnapshotReader.appGroup.pantry() ?? .preview))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<PantryEntry>) -> Void) {
        let entry = PantryEntry(date: .now, snapshot: WidgetSnapshotReader.appGroup.pantry() ?? .empty)
        // The app reloads the timeline when stock changes; this is only a safety net.
        completion(Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(6 * 60 * 60))))
    }
}
`

const BUNDLE_BEFORE = `import SwiftUI
import WidgetKit

@main
struct KettleWidgetsBundle: WidgetBundle {
    var body: some Widget {
        TonightWidget()
        TimerLiveActivity()
    }
}
`

const BUNDLE_AFTER = `import SwiftUI
import WidgetKit

@main
struct KettleWidgetsBundle: WidgetBundle {
    var body: some Widget {
        TonightWidget()
        PantryWidget()
        TimerLiveActivity()
    }
}
`

const SCHEDULER_BEFORE = `import Foundation
import UserNotifications

final class TimerScheduler {
    private var timers: [UUID: Timer] = [:]
    private let store: TimerStore

    init(store: TimerStore) {
        self.store = store
    }

    func start(_ step: CookingStep) {
        let timer = Timer.scheduledTimer(withTimeInterval: step.duration, repeats: false) { [unowned self] _ in
            self.finish(step)
        }
        timers[step.id] = timer
        store.running[step.id] = Date().addingTimeInterval(step.duration)
    }

    private func finish(_ step: CookingStep) {
        timers[step.id] = nil
        store.running.removeValue(forKey: step.id)
        store.finished.append(step)
    }
}
`

const SCHEDULER_AFTER = `import Foundation
import UserNotifications

final class TimerScheduler {
    private var timers: [UUID: Timer] = [:]
    private let store: TimerStore
    private let notifications: UNUserNotificationCenter

    init(store: TimerStore, notifications: UNUserNotificationCenter = .current()) {
        self.store = store
        self.notifications = notifications
    }

    func start(_ step: CookingStep) {
        let endsAt = Date().addingTimeInterval(step.duration)
        let timer = Timer.scheduledTimer(withTimeInterval: step.duration, repeats: false) { [weak self] _ in
            self?.finish(step.id)
        }
        timers[step.id] = timer
        store.setEnd(endsAt, for: step.id)
        scheduleNotification(for: step, at: endsAt)
    }

    /// Called on launch: timers that ended while the app was suspended finish now, once.
    func reconcile(now: Date = .now) {
        for (id, endsAt) in store.running where endsAt <= now {
            finish(id)
        }
    }

    private func finish(_ id: UUID) {
        timers.removeValue(forKey: id)?.invalidate()
        guard let step = store.removeRunning(id) else { return }
        store.finished.append(step)
    }

    private func scheduleNotification(for step: CookingStep, at date: Date) {
        let content = UNMutableNotificationContent()
        content.title = step.recipeTitle
        content.body = String(localized: "timer.done \\(step.title)")
        content.interruptionLevel = .timeSensitive
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, date.timeIntervalSinceNow), repeats: false)
        notifications.add(UNNotificationRequest(identifier: step.id.uuidString, content: content, trigger: trigger))
    }
}
`

const STORE_BEFORE = `import Foundation

final class TimerStore {
    var running: [UUID: Date] = [:]
    var finished: [CookingStep] = []
}
`

const STORE_AFTER = `import Foundation

/// Running timers live in the App Group so they survive the app being killed.
final class TimerStore {
    private let defaults: UserDefaults
    private(set) var running: [UUID: Date]
    private var steps: [UUID: CookingStep] = [:]
    var finished: [CookingStep] = []

    init(defaults: UserDefaults = .appGroup) {
        self.defaults = defaults
        running = (defaults.dictionary(forKey: "timers.running") as? [String: Date] ?? [:])
            .reduce(into: [:]) { result, pair in
                if let id = UUID(uuidString: pair.key) { result[id] = pair.value }
            }
    }

    func setEnd(_ date: Date, for id: UUID) {
        running[id] = date
        persist()
    }

    /// Returns nil when the timer already finished, so a step is never finished twice.
    func removeRunning(_ id: UUID) -> CookingStep? {
        guard running.removeValue(forKey: id) != nil else { return nil }
        persist()
        return steps.removeValue(forKey: id)
    }

    private func persist() {
        defaults.set(Dictionary(uniqueKeysWithValues: running.map { ($0.key.uuidString, $0.value) }), forKey: "timers.running")
    }
}
`

const SCHEDULER_TESTS = `import Testing
@testable import Kettle

@Suite struct TimerSchedulerTests {
    @Test func timerThatEndedInBackgroundFinishesOnce() {
        let store = TimerStore(defaults: .ephemeral())
        let scheduler = TimerScheduler(store: store, notifications: .stub)
        let step = CookingStep.fixture(duration: 60)
        scheduler.start(step)

        scheduler.reconcile(now: .now.addingTimeInterval(120))
        scheduler.reconcile(now: .now.addingTimeInterval(240))

        #expect(store.finished.map(\\.id) == [step.id])
        #expect(store.running.isEmpty)
    }

    @Test func runningTimersSurviveARelaunch() {
        let defaults = UserDefaults.ephemeral()
        TimerStore(defaults: defaults).setEnd(.now.addingTimeInterval(300), for: CookingStep.fixture().id)

        #expect(TimerStore(defaults: defaults).running.count == 1)
    }
}
`

const ROW_BEFORE = `import SwiftUI

struct IngredientRow: View {
    let ingredient: Ingredient
    let scale: Double

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Spacing.s) {
            Text("\\(ingredient.quantity * scale, specifier: "%.1f") \\(ingredient.unit.symbol)")
                .font(.body.monospacedDigit())
                .frame(width: 72, alignment: .leading)
            Text(ingredient.item)
            if let note = ingredient.note {
                Text(note).foregroundStyle(.secondary)
            }
        }
    }
}
`

const ROW_AFTER = `import SwiftUI

struct IngredientRow: View {
    let ingredient: Ingredient
    let scale: Double
    @AppStorage("units.system") private var system: UnitSystem = .automatic

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Spacing.s) {
            Text(UnitConverter.display(ingredient.quantity * scale, ingredient.unit, in: system.resolved))
                .font(.body.monospacedDigit())
                .frame(width: 84, alignment: .leading)
            Text(ingredient.item)
            if let note = ingredient.note {
                Text(note).foregroundStyle(.secondary)
            }
        }
    }
}
`

const CONVERTER = `import Foundation

enum UnitSystem: String, CaseIterable {
    case automatic, metric, usCustomary

    var resolved: UnitSystem {
        switch self {
        case .automatic: Locale.current.measurementSystem == .us ? .usCustomary : .metric
        case .metric, .usCustomary: self
        }
    }
}

enum UnitConverter {
    /// Converts for display only; recipes keep the units they were written in.
    static func display(_ quantity: Double, _ unit: RecipeUnit, in system: UnitSystem) -> String {
        let measurement = convert(quantity, unit, to: system)
        return format(measurement.value, measurement.unit)
    }

    static func convert(_ quantity: Double, _ unit: RecipeUnit, to system: UnitSystem) -> (value: Double, unit: RecipeUnit) {
        switch (unit.kind, system) {
        case (.mass, .usCustomary) where unit.isMetric:
            let ounces = Measurement(value: quantity, unit: unit.mass).converted(to: .ounces).value
            return ounces >= 16 ? (ounces / 16, .pound) : (ounces, .ounce)
        case (.volume, .usCustomary) where unit.isMetric:
            return cups(fromMillilitres: Measurement(value: quantity, unit: unit.volume).converted(to: .milliliters).value)
        case (.mass, .metric) where !unit.isMetric:
            let grams = Measurement(value: quantity, unit: unit.mass).converted(to: .grams).value
            return grams >= 1000 ? (grams / 1000, .kilogram) : (grams.rounded(), .gram)
        case (.volume, .metric) where !unit.isMetric:
            return (Measurement(value: quantity, unit: unit.volume).converted(to: .milliliters).value.rounded(), .millilitre)
        default:
            return (quantity, unit)
        }
    }

    /// Small amounts read better as spoons than as fractions of a cup.
    private static func cups(fromMillilitres ml: Double) -> (Double, RecipeUnit) {
        if ml < 15 { return (ml / 4.93, .teaspoon) }
        if ml < 60 { return (ml / 14.79, .tablespoon) }
        return (ml / 236.6, .cup)
    }

    static func format(_ value: Double, _ unit: RecipeUnit) -> String {
        "\\(Fraction.nearest(value, denominators: unit.isMetric ? [1] : [2, 3, 4])) \\(unit.symbol)"
    }
}
`

const SETTINGS_BEFORE = `import SwiftUI

struct CookingSettings: View {
    @AppStorage("cooking.keepAwake") private var keepAwake = true

    var body: some View {
        Form {
            Toggle("settings.keepAwake", isOn: $keepAwake)
        }
        .navigationTitle("settings.cooking")
    }
}
`

const SETTINGS_AFTER = `import SwiftUI

struct CookingSettings: View {
    @AppStorage("cooking.keepAwake") private var keepAwake = true
    @AppStorage("units.system") private var units: UnitSystem = .automatic

    var body: some View {
        Form {
            Toggle("settings.keepAwake", isOn: $keepAwake)
            Picker("settings.units", selection: $units) {
                Text("settings.units.automatic").tag(UnitSystem.automatic)
                Text("settings.units.metric").tag(UnitSystem.metric)
                Text("settings.units.us").tag(UnitSystem.usCustomary)
            }
        }
        .navigationTitle("settings.cooking")
    }
}
`

const ONBOARDING_BEFORE = `import SwiftUI

struct OnboardingView: View {
    let onFinish: () -> Void

    var body: some View {
        VStack(spacing: Spacing.l) {
            Image("onboarding-hero")
            Text("Every recipe, one kitchen")
                .font(.largeTitle.bold())
            Text("Save recipes from anywhere, plan your week and cook hands free.")
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            Button("Import your first recipe", action: onFinish)
                .buttonStyle(.kettlePrimary)
        }
        .padding(Spacing.l)
    }
}
`

const ONBOARDING_AFTER = `import SwiftUI

struct OnboardingView: View {
    let onFinish: () -> Void

    var body: some View {
        VStack(spacing: Spacing.l) {
            Image("onboarding-hero")
            Text("onboarding.title")
                .font(.largeTitle.bold())
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.8)
            Text("onboarding.subtitle")
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            Button("onboarding.cta", action: onFinish)
                .buttonStyle(.kettlePrimary)
        }
        .padding(Spacing.l)
    }
}
`

const STRINGS_BEFORE = `{
  "sourceLanguage" : "en",
  "strings" : {
    "settings.cooking" : {
      "localizations" : {
        "de" : { "stringUnit" : { "state" : "translated", "value" : "Kochen" } },
        "es" : { "stringUnit" : { "state" : "translated", "value" : "Cocina" } }
      }
    }
  },
  "version" : "1.0"
}
`

const STRINGS_AFTER = `{
  "sourceLanguage" : "en",
  "strings" : {
    "onboarding.cta" : {
      "comment" : "Button on the first onboarding screen",
      "localizations" : {
        "en" : { "stringUnit" : { "state" : "translated", "value" : "Import your first recipe" } },
        "de" : { "stringUnit" : { "state" : "translated", "value" : "Erstes Rezept importieren" } },
        "es" : { "stringUnit" : { "state" : "translated", "value" : "Importa tu primera receta" } }
      }
    },
    "onboarding.subtitle" : {
      "localizations" : {
        "en" : { "stringUnit" : { "state" : "translated", "value" : "Save recipes from anywhere, plan your week and cook hands free." } },
        "de" : { "stringUnit" : { "state" : "translated", "value" : "Speichere Rezepte von überall, plane deine Woche und koche freihändig." } },
        "es" : { "stringUnit" : { "state" : "translated", "value" : "Guarda recetas de cualquier sitio, planifica tu semana y cocina sin manos." } }
      }
    },
    "onboarding.title" : {
      "localizations" : {
        "en" : { "stringUnit" : { "state" : "translated", "value" : "Every recipe, one kitchen" } },
        "de" : { "stringUnit" : { "state" : "translated", "value" : "Alle Rezepte, eine Küche" } },
        "es" : { "stringUnit" : { "state" : "translated", "value" : "Todas tus recetas, una cocina" } }
      }
    },
    "settings.cooking" : {
      "localizations" : {
        "de" : { "stringUnit" : { "state" : "translated", "value" : "Kochen" } },
        "es" : { "stringUnit" : { "state" : "translated", "value" : "Cocina" } }
      }
    }
  },
  "version" : "1.0"
}
`

const HERO_BEFORE = `---
import Layout from '../layouts/Layout.astro'
---

<Layout title="Kettle">
  <section class="hero">
    <h1>Recipes, sorted.</h1>
    <p>Kettle keeps your recipes in one place.</p>
    <a class="button" href="https://apps.apple.com/app/kettle">Download</a>
  </section>
</Layout>
`

const HERO_AFTER = `---
import Layout from '../layouts/Layout.astro'
import PhoneFrame from '../components/PhoneFrame.astro'
---

<Layout title="Kettle: plan the week, cook hands free">
  <section class="hero">
    <div class="hero__copy">
      <h1>Tuesday dinner, sorted.</h1>
      <p>Save recipes from any site, plan the week in a minute, and follow along with timers on your Lock Screen.</p>
      <a class="button" href="https://apps.apple.com/app/kettle">Download for iPhone</a>
    </div>
    <div class="hero__phones">
      <PhoneFrame src="/shots/planner.png" alt="The weekly planner" />
      <PhoneFrame src="/shots/timer.png" alt="Timers on the Lock Screen" tilt />
    </div>
  </section>
</Layout>
`

export const DEMO_CHANGES: Record<string, DemoChange> = {
  pantryWidget: {
    branch: 'kettle/ktl-38-pantry-widget',
    files: [
      { path: 'App/Features/Pantry/PantryStore.swift', before: PANTRY_STORE_BEFORE, after: PANTRY_STORE_AFTER },
      { path: 'KettleWidgets/Pantry/PantryWidget.swift', before: '', after: PANTRY_WIDGET },
      { path: 'KettleWidgets/Pantry/PantryEntry.swift', before: '', after: PANTRY_ENTRY },
      { path: 'KettleWidgets/KettleWidgetsBundle.swift', before: BUNDLE_BEFORE, after: BUNDLE_AFTER },
    ],
  },
  timerCrash: {
    branch: 'kettle/ktl-43-background-timer-crash',
    files: [
      { path: 'App/Features/Timers/TimerScheduler.swift', before: SCHEDULER_BEFORE, after: SCHEDULER_AFTER },
      { path: 'App/Features/Timers/TimerStore.swift', before: STORE_BEFORE, after: STORE_AFTER },
      { path: 'Tests/TimerTests/TimerSchedulerTests.swift', before: '', after: SCHEDULER_TESTS },
    ],
  },
  units: {
    branch: 'kettle/ktl-46-unit-conversion',
    files: [
      { path: 'App/Core/Units/UnitConverter.swift', before: '', after: CONVERTER },
      { path: 'App/Features/Recipe/IngredientRow.swift', before: ROW_BEFORE, after: ROW_AFTER },
      { path: 'App/Features/Settings/CookingSettings.swift', before: SETTINGS_BEFORE, after: SETTINGS_AFTER },
    ],
  },
  onboardingStrings: {
    branch: 'kettle/ktl-44-localize-onboarding',
    files: [
      { path: 'App/Features/Onboarding/OnboardingView.swift', before: ONBOARDING_BEFORE, after: ONBOARDING_AFTER },
      { path: 'App/Resources/Localizable.xcstrings', before: STRINGS_BEFORE, after: STRINGS_AFTER },
    ],
  },
  landingHero: {
    branch: 'web/web-14-new-hero',
    files: [{ path: 'site/src/pages/index.astro', before: HERO_BEFORE, after: HERO_AFTER }],
  },
}

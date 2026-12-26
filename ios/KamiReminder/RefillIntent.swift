import AppIntents

/// "通知を補充" in the Shortcuts app: a daily automation runs it, without opening the app.
struct RefillIntent: AppIntent {
    static let title: LocalizedStringResource = "通知を補充"
    static let description = IntentDescription("空いた枠に、続きの通知を予約します。")
    static let openAppWhenRun = false
    /// Also while the iPhone is locked: it shows nothing of the reminders.
    static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

    @MainActor
    func perform() async throws -> some IntentResult {
        try await NotificationScheduler.shared.refillFromShortcut()
        return .result()
    }
}

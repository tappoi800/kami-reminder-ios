import Foundation
import UserNotifications

/// Keeps the notifications iOS holds the same as the data file.
@MainActor
final class NotificationScheduler {
    static let shared = NotificationScheduler()

    private static let testID = "test"
    private let center = UNUserNotificationCenter.current()
    private var last: Task<Void, Never>?
    private var problem: String?

    /// One run at a time; each reads the file again, so the last one always leaves the newest state.
    func reschedule() async {
        let previous = last
        let task = Task {
            await previous?.value
            do {
                try await apply()
                problem = nil
            } catch {
                problem = error.localizedDescription
            }
        }
        last = task
        await task.value
    }

    /// For the shortcut: a failure is shown by the Shortcuts app.
    func refillFromShortcut() async throws {
        await reschedule()
        if let problem { throw RefillFailed(errorDescription: problem) }
        try ReminderFile.recordShortcutRefill(Date())
    }

    private struct RefillFailed: LocalizedError {
        let errorDescription: String?
    }

    func requestPermission() async throws -> Bool {
        try await center.requestAuthorization(options: [.alert, .sound])
    }

    func status() async -> [String: Any] {
        let permission: String
        switch await center.notificationSettings().authorizationStatus {
        case .notDetermined: permission = "notDetermined"
        case .denied: permission = "denied"
        default: permission = "granted"
        }
        let reserved = await center.pendingNotificationRequests()
            .filter { $0.identifier != Self.testID && $0.identifier != PlannedNotification.noticeID }.count
        return [
            "permission": permission,
            "reserved": reserved,
            "problem": problem ?? NSNull(),
            "shortcutRefilledAt": ReminderFile.lastShortcutRefill() ?? NSNull(),
        ]
    }

    func sendTest() async throws {
        let content = UNMutableNotificationContent()
        content.title = "テスト通知"
        content.body = "神リマインダーの通知テストです。"
        content.sound = .default
        content.userInfo = ["path": "/diagnostics"]
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 5, repeats: false)
        try await center.add(UNNotificationRequest(identifier: Self.testID, content: content, trigger: trigger))
    }

    private func apply() async throws {
        guard let json = try ReminderFile.read() else { return }
        let data = try ReminderData.decode(json)
        await removeDelivered(notIn: data)
        // Without permission iOS refuses every request; they are made once it is given.
        guard await center.notificationSettings().authorizationStatus != .denied,
              await center.notificationSettings().authorizationStatus != .notDetermined else { return }

        let plan = PlannedNotification.plan(data, now: Date())
        let wanted = Set(plan.map(\.id))
        let extra = await center.pendingNotificationRequests().map(\.identifier)
            .filter { $0 != Self.testID && !wanted.contains($0) }
        center.removePendingNotificationRequests(withIdentifiers: extra)
        for item in plan {
            // The same identifier replaces the one already held (its text may have changed).
            try await center.add(Self.request(item))
        }
        // Done now: a notice that already rang has nothing left to ask.
        center.removeDeliveredNotifications(withIdentifiers: [PlannedNotification.noticeID])
    }

    /// Takes a completed or deleted reminder's notifications off the lock screen.
    private func removeDelivered(notIn data: ReminderData) async {
        let open = Set(data.reminders.filter { $0.completedAt == nil }.map(\.id))
        let gone = await center.deliveredNotifications().map(\.request).filter { request in
            guard let id = request.content.userInfo["reminderID"] as? String else { return false }
            return !open.contains(id)
        }
        center.removeDeliveredNotifications(withIdentifiers: gone.map(\.identifier))
    }

    nonisolated static func request(_ item: PlannedNotification) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = item.title
        content.body = item.body
        content.sound = .default
        content.interruptionLevel = item.timeSensitive ? .timeSensitive : .active
        if let reminderID = item.reminderID {
            content.threadIdentifier = reminderID
            var allowed = CharacterSet.alphanumerics
            allowed.insert(charactersIn: "-_")
            let id = reminderID.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
            content.userInfo = ["path": "/notification/\(id)", "reminderID": reminderID]
        } else {
            content.userInfo = ["path": "/"]
        }
        // A fixed moment, wherever the iPhone is: the reminder's times are Japan time.
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Tokyo")!
        var parts = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: item.date)
        parts.calendar = calendar
        parts.timeZone = calendar.timeZone
        let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
        return UNNotificationRequest(identifier: item.id, content: content, trigger: trigger)
    }
}

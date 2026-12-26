import Foundation

/// The parts of the data file that notifications need. Written by src/local/reminderStore.ts: change both together.
struct ReminderData: Decodable {
    struct Reminder: Decodable {
        let id: String
        let completedAt: String?
        let notifications: [Notification]
    }

    struct Notification: Decodable {
        let id: String
        let kind: String
        let scheduledAt: Date
        let title: String
        let body: String
        /// None in a file saved by version 0.1.0, until the page renews it.
        let timeSensitive: Bool?
    }

    let notificationsEnabled: Bool
    let reminders: [Reminder]

    static func decode(_ json: String) throws -> ReminderData {
        let format = ISO8601DateFormatter()
        format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let text = try container.decode(String.self)
            guard let date = format.date(from: text) else {
                throw DecodingError.dataCorruptedError(in: container, debugDescription: "Not a date: \(text)")
            }
            return date
        }
        return try decoder.decode(ReminderData.self, from: Data(json.utf8))
    }
}

struct PlannedNotification: Equatable {
    let id: String
    /// None for the notice that asks to open the app.
    let reminderID: String?
    let date: Date
    let title: String
    let body: String
    /// Breaks through a Focus, if the iPhone's settings let it.
    let timeSensitive: Bool

    /// iOS keeps 64 for an app; one is left for the test notification.
    static let limit = 63
    /// How many of them may go to "at the time" notifications first.
    static let atTimeLimit = 32
    static let noticeID = "refill"

    /// The notifications to reserve now, earliest first. When they do not all fit, each reminder's
    /// "at the time" one comes first, so that a far reminder is never silent if the app is not opened.
    static func plan(_ data: ReminderData, now: Date) -> [PlannedNotification] {
        guard data.notificationsEnabled else { return [] }
        let coming = data.reminders
            .filter { $0.completedAt == nil }
            .flatMap { reminder in reminder.notifications.map { (reminder.id, $0) } }
            .filter { $0.1.scheduledAt > now }
            .sorted { ($0.1.scheduledAt, $0.1.id) < ($1.1.scheduledAt, $1.1.id) }
        let first = coming.filter { $0.1.kind == "at_time" }.prefix(atTimeLimit)
        let firstIDs = Set(first.map(\.1.id))
        let others = coming.filter { !firstIDs.contains($0.1.id) }
        // One place goes to the notice, only when something is left out.
        let places = coming.count > limit ? limit - 1 : limit
        let rest = others.prefix(places - first.count)
        var plan = (first + rest).map {
            PlannedNotification(
                id: $0.1.id, reminderID: $0.0, date: $0.1.scheduledAt,
                title: $0.1.title, body: $0.1.body, timeSensitive: $0.1.timeSensitive ?? false)
        }
        if let leftOut = others.dropFirst(rest.count).first?.1.scheduledAt, let next = coming.first?.1.scheduledAt {
            plan.append(PlannedNotification(
                id: noticeID,
                reminderID: nil,
                date: noticeDate(leftOut: leftOut, next: next),
                title: "通知の補充",
                body: "アプリを開くと続きの通知を予約します。",
                timeSensitive: false
            ))
        }
        return plan.sorted { ($0.date, $0.id) < ($1.date, $1.id) }
    }

    /// An hour before the first notification that has no place, or 21:00 the evening before when that is at night.
    /// Never before the next notification has rung: until then no place is free, and opening the app changes nothing.
    static func noticeDate(leftOut: Date, next: Date) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Tokyo")!
        let earliest = next.addingTimeInterval(60)
        let hourBefore = leftOut.addingTimeInterval(-60 * 60)
        let hour = calendar.component(.hour, from: hourBefore)
        if hour < 8 || hour >= 22 {
            let day = hour < 8 ? calendar.date(byAdding: .day, value: -1, to: hourBefore)! : hourBefore
            let evening = calendar.date(bySettingHour: 21, minute: 0, second: 0, of: day)!
            if evening >= earliest { return evening }
        }
        return max(hourBefore, earliest)
    }
}

enum ReminderFile {
    static func url(_ name: String = "reminders.json") throws -> URL {
        try FileManager.default
            .url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent(name)
    }

    static func read() throws -> String? {
        let url = try url()
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try String(contentsOf: url, encoding: .utf8)
    }

    static func write(_ json: String) throws {
        try Data(json.utf8).write(to: url(), options: .atomic)
    }

    /// When the shortcut last refilled the notifications (ISO 8601), to see that its automation works.
    static func lastShortcutRefill() -> String? {
        try? String(contentsOf: url("shortcut-refill.txt"), encoding: .utf8)
    }

    static func recordShortcutRefill(_ date: Date) throws {
        try Data(ISO8601DateFormatter().string(from: date).utf8).write(to: url("shortcut-refill.txt"), options: .atomic)
    }
}

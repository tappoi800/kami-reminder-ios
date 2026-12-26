import UserNotifications
import XCTest
@testable import KamiReminder

final class PlanTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func notification(_ id: String, _ minutes: Double, kind: String = "minutes_10") -> ReminderData.Notification {
        .init(id: id, kind: kind, scheduledAt: now.addingTimeInterval(minutes * 60), title: id, body: id)
    }

    private func reminder(_ id: String, completedAt: String? = nil, _ items: [ReminderData.Notification]) -> ReminderData.Reminder {
        .init(id: id, completedAt: completedAt, notifications: items)
    }

    func testPlansOnlyComingNotificationsOfOpenReminders() {
        let data = ReminderData(notificationsEnabled: true, reminders: [
            reminder("a", [notification("later", 20), notification("past", -1), notification("now", 0), notification("soon", 5)]),
            reminder("done", completedAt: "2026-01-01T00:00:00.000Z", [notification("done", 5)]),
        ])
        XCTAssertEqual(PlannedNotification.plan(data, now: now).map(\.id), ["soon", "later"])
    }

    func testPlansNothingWhenTurnedOff() {
        let data = ReminderData(notificationsEnabled: false, reminders: [reminder("a", [notification("soon", 5)])])
        XCTAssertEqual(PlannedNotification.plan(data, now: now), [])
    }

    func testKeepsTheAtTimeNotificationOfFarRemindersWithinTheLimit() {
        let near = (0..<10).map { r in
            reminder("near\(r)", (0..<12).map { notification("near\(r)-\($0)", Double(r * 100 + $0 + 1)) })
        }
        let far = reminder("far", [notification("far-10", 99_990), notification("far-at", 100_000, kind: "at_time")])
        let plan = PlannedNotification.plan(ReminderData(notificationsEnabled: true, reminders: near + [far]), now: now)
        XCTAssertEqual(plan.count, PlannedNotification.limit)
        XCTAssertEqual(plan.last?.id, "far-at")
        XCTAssertEqual(plan.first?.id, "near0-0")
        XCTAssertFalse(plan.contains { $0.id == "far-10" })
    }

    func testReadsThePageDataAndReservesTheExactMoment() throws {
        let json = """
        {"version":1,"notificationsEnabled":true,"reminders":[{"id":"r1","content":"歯医者","scheduledAt":"2099-07-13T01:00:00.000Z",\
        "createdAt":"2026-07-12T00:00:00.000Z","updatedAt":"2026-07-12T00:00:00.000Z","completedAt":null,\
        "notifications":[{"id":"n1","kind":"at_time","scheduledAt":"2099-07-13T01:00:00.000Z","title":"歯医者","body":"予定時刻になりました。"}]}]}
        """
        let plan = PlannedNotification.plan(try ReminderData.decode(json), now: now)
        let request = NotificationScheduler.request(try XCTUnwrap(plan.first))
        XCTAssertEqual(request.identifier, "n1")
        XCTAssertEqual(request.content.title, "歯医者")
        XCTAssertEqual(request.content.body, "予定時刻になりました。")
        XCTAssertEqual(request.content.userInfo["path"] as? String, "/notification/r1")
        let trigger = try XCTUnwrap(request.trigger as? UNCalendarNotificationTrigger)
        XCTAssertEqual(trigger.nextTriggerDate(), ISO8601DateFormatter().date(from: "2099-07-13T01:00:00Z"))
    }

    func testServesScriptsWithATypeModulesAccept() {
        XCTAssertEqual(WebFiles.contentType("js"), "text/javascript; charset=utf-8")
        XCTAssertEqual(WebFiles.contentType("svg"), "image/svg+xml")
    }
}

import UserNotifications
import XCTest
@testable import KamiReminder

final class PlanTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func notification(_ id: String, _ minutes: Double, kind: String = "minutes_10") -> ReminderData.Notification {
        .init(id: id, kind: kind, scheduledAt: now.addingTimeInterval(minutes * 60), title: id, body: id, timeSensitive: nil)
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

    func testReadsTheFileOfVersion010() throws {
        let json = """
        {"version":1,"notificationsEnabled":true,"reminders":[{"id":"r1","completedAt":null,\
        "notifications":[{"id":"n1","kind":"hours_3","scheduledAt":"2099-07-13T01:00:00.000Z","title":"歯医者","body":"本文"}]}]}
        """
        let item = try XCTUnwrap(PlannedNotification.plan(try ReminderData.decode(json), now: now).first)
        XCTAssertEqual(NotificationScheduler.request(item).content.interruptionLevel, .active)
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

    func testAsksToOpenTheAppOnlyWhenSomethingIsLeftOut() {
        let fits = ReminderData(notificationsEnabled: true, reminders: [
            reminder("a", (0..<PlannedNotification.limit).map { notification("n\($0)", Double($0 + 1)) }),
        ])
        XCTAssertFalse(PlannedNotification.plan(fits, now: now).contains { $0.id == PlannedNotification.noticeID })

        // Every two hours: the 63rd has no place.
        let tooMany = ReminderData(notificationsEnabled: true, reminders: [
            reminder("a", (1...70).map { notification("n\($0)", Double($0 * 120)) }),
        ])
        let plan = PlannedNotification.plan(tooMany, now: now)
        XCTAssertEqual(plan.count, PlannedNotification.limit)
        let notice = plan.first { $0.id == PlannedNotification.noticeID }
        XCTAssertEqual(notice?.date, PlannedNotification.noticeDate(
            leftOut: now.addingTimeInterval(63 * 7200), next: now.addingTimeInterval(7200)))
        XCTAssertFalse(plan.contains { $0.id == "n63" })
        XCTAssertEqual(notice.map { NotificationScheduler.request($0).content.userInfo["path"] as? String }, "/")
    }

    func testNoticeAvoidsTheNightAndWaitsForAFreePlace() {
        func at(_ text: String) -> Date { ISO8601DateFormatter().date(from: text + ":00+09:00")! }
        let early = at("2027-01-01T00:00")
        // By day: an hour before.
        XCTAssertEqual(PlannedNotification.noticeDate(leftOut: at("2027-01-10T15:00"), next: early), at("2027-01-10T14:00"))
        // Early morning and late evening: 21:00 the evening before.
        XCTAssertEqual(PlannedNotification.noticeDate(leftOut: at("2027-01-10T06:00"), next: early), at("2027-01-09T21:00"))
        XCTAssertEqual(PlannedNotification.noticeDate(leftOut: at("2027-01-10T23:30"), next: early), at("2027-01-10T21:00"))
        // Nothing has rung by then: just after the next one.
        XCTAssertEqual(PlannedNotification.noticeDate(leftOut: at("2027-01-10T15:00"), next: at("2027-01-10T14:30")), at("2027-01-10T14:31"))
    }

    @MainActor
    func testShortcutRefillLeavesItsTime() async throws {
        let before = Date()
        _ = try await RefillIntent().perform()
        let last = try XCTUnwrap(ReminderFile.lastShortcutRefill().flatMap { ISO8601DateFormatter().date(from: $0) })
        XCTAssertGreaterThanOrEqual(last.timeIntervalSince(before), -1)
    }

    func testReadsThePageDataAndReservesTheExactMoment() throws {
        let json = """
        {"version":1,"notificationsEnabled":true,"reminders":[{"id":"r1","content":"歯医者","scheduledAt":"2099-07-13T01:00:00.000Z",\
        "createdAt":"2026-07-12T00:00:00.000Z","updatedAt":"2026-07-12T00:00:00.000Z","completedAt":null,\
        "notifications":[{"id":"n1","kind":"at_time","scheduledAt":"2099-07-13T01:00:00.000Z","title":"予定時刻です","body":"歯医者","timeSensitive":true}]}]}
        """
        let plan = PlannedNotification.plan(try ReminderData.decode(json), now: now)
        let request = NotificationScheduler.request(try XCTUnwrap(plan.first))
        XCTAssertEqual(request.identifier, "n1")
        XCTAssertEqual(request.content.title, "予定時刻です")
        XCTAssertEqual(request.content.body, "歯医者")
        XCTAssertEqual(request.content.interruptionLevel, .timeSensitive)
        XCTAssertEqual(request.content.userInfo["path"] as? String, "/notification/r1")
        let trigger = try XCTUnwrap(request.trigger as? UNCalendarNotificationTrigger)
        XCTAssertEqual(trigger.nextTriggerDate(), ISO8601DateFormatter().date(from: "2099-07-13T01:00:00Z"))
    }

    func testServesScriptsWithATypeModulesAccept() {
        XCTAssertEqual(WebFiles.contentType("js"), "text/javascript; charset=utf-8")
        XCTAssertEqual(WebFiles.contentType("svg"), "image/svg+xml")
    }
}

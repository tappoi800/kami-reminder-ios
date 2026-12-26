import XCTest

/// The whole way through the real app: page, bridge, data file, iOS notifications.
final class AppTests: XCTestCase {
    private let app = XCUIApplication()
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    /// A reminder's card is one button named with its time and text.
    private var card: XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "dentist")).firstMatch
    }

    override func setUp() {
        continueAfterFailure = false
    }

    func testReminderIsKeptAndItsNotificationsAreReserved() {
        app.launch()
        XCTAssertTrue(app.staticTexts["これからの予定はありません"].waitForExistence(timeout: 60))
        shot("1-empty")

        app.buttons["予定を追加"].firstMatch.tap()
        let content = app.textViews.firstMatch
        XCTAssertTrue(content.waitForExistence(timeout: 10))
        content.tap()
        content.typeText("dentist")
        let date = app.textFields.firstMatch
        date.tap()
        date.typeText("2099/7/20 10:00")
        shot("2-form")
        // The page's own button behind the form has the same name: the form's is the last one.
        let save = app.buttons.matching(identifier: "予定を追加")
        save.element(boundBy: save.count - 1).tap()

        // Asked after the first reminder: its last button allows.
        let alert = springboard.alerts.firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 20))
        shot("3-permission")
        alert.buttons.element(boundBy: alert.buttons.count - 1).tap()
        XCTAssertTrue(card.waitForExistence(timeout: 10))

        // Saved: still there in a new run of the app.
        app.terminate()
        app.launch()
        XCTAssertTrue(card.waitForExistence(timeout: 60))
        shot("4-list")

        app.buttons["通知設定・診断"].tap()
        // 7, 3, 2, 1 days before; 6:00; 3, 2, 1 hours, 30, 10, 5 minutes before; at the time.
        XCTAssertTrue(app.staticTexts["12件"].waitForExistence(timeout: 20))
        shot("5-notifications")

        app.buttons["テスト通知を送信"].tap()
        XCUIDevice.shared.press(.home)
        openTestNotification()
        XCTAssertTrue(app.staticTexts["予約済みの通知"].waitForExistence(timeout: 30))
    }

    /// The banner has no fixed name across iOS versions: any element that carries the text.
    private func openTestNotification() {
        let text = NSPredicate(format: "label CONTAINS %@", "テスト通知")
        let banner = springboard.descendants(matching: .any).matching(text).firstMatch
        if !banner.waitForExistence(timeout: 40) {
            // Shown and gone between two looks: it stays in the notification center.
            springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.0))
                .press(forDuration: 0.1, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.8)))
        }
        shot("6-notification")
        XCTAssertTrue(banner.waitForExistence(timeout: 20))
        banner.tap()
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}

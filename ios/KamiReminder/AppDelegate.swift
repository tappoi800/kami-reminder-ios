import BackgroundTasks
import UIKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    static let refreshTask = "com.tappoi800.kamireminder.refresh"

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        // Before launch ends, or the tap that opened the app is lost.
        UNUserNotificationCenter.current().delegate = self
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshTask, using: nil) { task in
            Self.planRefresh()
            let work = Task {
                await NotificationScheduler.shared.reschedule()
                task.setTaskCompleted(success: !Task.isCancelled)
            }
            task.expirationHandler = { work.cancel() }
        }
        return true
    }

    /// Lets iOS wake the app now and then, to reserve notifications that did not fit in the 64.
    static func planRefresh() {
        let request = BGAppRefreshTaskRequest(identifier: refreshTask)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 6 * 60 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }
}

extension AppDelegate: UNUserNotificationCenterDelegate {
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    @MainActor
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard let path = response.notification.request.content.userInfo["path"] as? String else { return }
        OpenRequest.shared.ask(for: path)
    }
}

/// The page a tapped notification asks for, kept until the web page takes it: the page may not be loaded yet.
@MainActor
final class OpenRequest {
    static let shared = OpenRequest()
    var onAsk: (() -> Void)?
    private var path: String?

    func ask(for path: String) {
        self.path = path
        onAsk?()
    }

    func take() -> String? {
        defer { path = nil }
        return path
    }
}

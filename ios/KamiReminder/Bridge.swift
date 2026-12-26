import UIKit
import WebKit

/// Answers the page's calls (src/local/bridge.ts).
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    private struct BadCall: LocalizedError {
        var errorDescription: String? { "不明な呼び出しです" }
    }

    @MainActor
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) async -> (Any?, String?) {
        do {
            guard let body = message.body as? [String: Any], let method = body["method"] as? String else { throw BadCall() }
            return (try await answer(method, json: body["json"] as? String), nil)
        } catch {
            return (nil, error.localizedDescription)
        }
    }

    @MainActor
    private func answer(_ method: String, json: String?) async throws -> Any {
        let scheduler = NotificationScheduler.shared
        switch method {
        case "load":
            return try ReminderFile.read() ?? NSNull()
        case "save":
            guard let json else { throw BadCall() }
            try ReminderFile.write(json)
            await scheduler.reschedule()
            return true
        case "status":
            return await scheduler.status()
        case "requestPermission":
            return try await scheduler.requestPermission()
        case "sendTest":
            try await scheduler.sendTest()
            return true
        case "openSettings":
            if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                await UIApplication.shared.open(url)
            }
            return true
        case "takeOpenPath":
            return OpenRequest.shared.take() ?? NSNull()
        default:
            throw BadCall()
        }
    }
}

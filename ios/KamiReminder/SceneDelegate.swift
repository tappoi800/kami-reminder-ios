import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = WebViewController()
        window.makeKeyAndVisible()
        self.window = window
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        Task { @MainActor in
            await NotificationScheduler.shared.reschedule()
            (window?.rootViewController as? WebViewController)?.send("kami:active")
        }
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        AppDelegate.planRefresh()
    }
}

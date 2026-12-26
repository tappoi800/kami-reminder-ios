import UIKit
import WebKit

/// Shows the bundled web page (dist/web) full screen.
final class WebViewController: UIViewController {
    private var webView: WKWebView!

    override func loadView() {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(WebFiles(), forURLScheme: WebFiles.scheme)
        configuration.userContentController.addScriptMessageHandler(Bridge(), contentWorld: .page, name: "kami")
        webView = WKWebView(frame: .zero, configuration: configuration)
        // The page keeps clear of the notch and the home bar itself (safe-area-inset in styles.css).
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.navigationDelegate = self
        view = webView
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        OpenRequest.shared.onAsk = { [weak self] in self?.send("kami:open") }
        loadPage()
    }

    func send(_ event: String) {
        webView.evaluateJavaScript("window.dispatchEvent(new Event('\(event)'))")
    }

    private func loadPage() {
        webView.load(URLRequest(url: WebFiles.home))
    }
}

extension WebViewController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
        navigationAction.request.url?.scheme == WebFiles.scheme ? .allow : .cancel
    }

    /// iOS may end the page's process in the background: without this the app stays blank.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loadPage()
    }
}

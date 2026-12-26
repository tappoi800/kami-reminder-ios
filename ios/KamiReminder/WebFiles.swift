import UniformTypeIdentifiers
import WebKit

/// Serves the app's folder "web" as kami://app/. Paths without a file (/reminders/…) give the page itself.
final class WebFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "kami"
    static let home = URL(string: "kami://app/")!

    private let root = Bundle.main.bundleURL.appendingPathComponent("web", isDirectory: true).standardizedFileURL

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var file = root.appendingPathComponent(url.path).standardizedFileURL
        if url.pathExtension.isEmpty || !file.path.hasPrefix(root.path + "/") {
            file = root.appendingPathComponent("index.html")
        }
        do {
            let data = try Data(contentsOf: file)
            let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
                "Content-Type": Self.contentType(file.pathExtension),
                "Content-Length": String(data.count),
                "Cache-Control": "no-store",
            ])!
            task.didReceive(response)
            task.didReceive(data)
            task.didFinish()
        } catch {
            task.didFailWithError(error)
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    static func contentType(_ pathExtension: String) -> String {
        switch pathExtension {
        case "html": return "text/html; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        default: return UTType(filenameExtension: pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        }
    }
}

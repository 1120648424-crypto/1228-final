import AppKit
import WebKit

// A transparent snapshot window can be entirely occluded by other apps.
// Model the presentation state of this test surface explicitly. WebKit still
// dispatches its own visibility changes and runs the unmodified page clocks.
@MainActor
final class SnapshotSurface: NSWindow {
    private var presented = true
    override var occlusionState: NSWindow.OcclusionState {
        presented ? [.visible] : []
    }

    func present(_ visible: Bool) {
        presented = visible
        NotificationCenter.default.post(name: NSWindow.didChangeOcclusionStateNotification, object: self)
    }
}

// This runner owns its invisible view. No Safari/Chrome session is used.
@main @MainActor
final class Audit: NSObject, NSApplicationDelegate, WKNavigationDelegate,
                   WKUIDelegate, WKScriptMessageHandlerWithReply {
    let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath, isDirectory: true)
    let mode = CommandLine.arguments[1]
    let port = Int(CommandLine.arguments[2]) ?? -1
    let width = 1280, height = 800
    var window: SnapshotSurface!
    var web: WKWebView!
    var entry: URL!
    var store: WKContentRuleListStore!
    var finishing = false
    var reopened = false

    static func main() {
        guard CommandLine.arguments.count == 3 else { exit(64) }
        let app = NSApplication.shared
        let owner = Audit()
        app.delegate = owner
        withExtendedLifetime(owner) { app.run() }
    }

    func log(_ fields: [String: Any]) {
        if let data = try? JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys, .withoutEscapingSlashes]) {
            FileHandle.standardOutput.write(data + Data([10]))
        }
    }

    func stop(_ reason: String, ok: Bool = false) {
        if finishing { return }
        finishing = true
        log(["event":"done", "reason":reason, "ok":ok])
        web?.stopLoading()
        window?.orderOut(nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { exit(ok ? 0 : 1) }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard (mode == "file" && port == 0) || (mode == "http" && (1024...65535).contains(port)) else { exit(64) }
        NSApp.setActivationPolicy(.accessory)
        let local = mode == "http"
        entry = local ? URL(string: "http://127.0.0.1:\(port)/")! : root.appendingPathComponent("Stand.html")
        let rect = NSRect(x: 0, y: 0, width: width, height: height)
        window = SnapshotSurface(contentRect: rect, styleMask: [.borderless], backing: .buffered, defer: false)
        window.alphaValue = 0
        window.ignoresMouseEvents = true
        window.isExcludedFromWindowsMenu = true
        window.isRestorable = false
        window.isReleasedWhenClosed = false
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsAirPlayForMediaPlayback = false
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.inactiveSchedulingPolicy = .none
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "standTest")
        guard let source = try? String(contentsOf: root.appendingPathComponent("inspect.js"), encoding: .utf8) else { exit(2) }
        config.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: rect, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.allowsBackForwardNavigationGestures = false
        window.contentView = web
        window.orderBack(nil)
        log(["event":"init", "mode":mode, "persistent":config.websiteDataStore.isPersistent,
             "windowAlpha":window.alphaValue, "foreground":NSApp.isActive])
        var rules = [[String: Any]]()
        func add(_ filter: String, _ action: String) {
            rules.append(["trigger":["url-filter":filter], "action":["type":action]])
        }
        add(".*", "block")
        for scheme in ["^data:", "^blob:", "^about:"] { add(scheme, "ignore-previous-rules") }
        add(local ? "^http://127\\.0\\.0\\.1:\(port)/" : "^file:", "ignore-previous-rules")
        let text = String(decoding: try! JSONSerialization.data(withJSONObject: rules), as: UTF8.self)
        store = WKContentRuleListStore(url: root.appendingPathComponent(mode + "-rules", isDirectory: true))
        store.compileContentRuleList(forIdentifier: "LocalOnly", encodedContentRuleList: text) { [weak self] list, error in
            guard let self else { return }
            guard let list else { self.stop("Could not install local-only filter"); return }
            self.web.configuration.userContentController.add(list)
            if local { self.web.load(URLRequest(url: self.entry)) }
            else { self.web.loadFileURL(self.entry, allowingReadAccessTo: self.entry) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 115) { [weak self] in self?.stop("timeout") }
    }

    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard !action.shouldPerformDownload, let url = action.request.url, action.targetFrame?.isMainFrame == true else {
            decisionHandler(.cancel); return
        }
        let same = mode == "http" ? url == entry : url.isFileURL && url.standardizedFileURL == entry.standardizedFileURL
        decisionHandler(same ? .allow : .cancel)
    }
    func webView(_ view: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) { decisionHandler(.deny) }
    func webView(_ view: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) { completionHandler(nil) }
    func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { stop("Navigation failed") }
    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { stop("Load failed") }
    func webViewWebContentProcessDidTerminate(_ view: WKWebView) { stop("WebKit process terminated") }

    // Native polling leaves the application's clocks and player untouched.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.webView === web, message.frameInfo.isMainFrame,
              let line = message.body as? String, line.utf8.count <= 15000,
              let row = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
              let event = row["event"] as? String else { replyHandler(nil, "invalid request"); return }
        if event == "state" {
            replyHandler(reopened,nil)
        } else if event == "reopen", !reopened {
            reopened = true
            replyHandler(true,nil)
            DispatchQueue.main.asyncAfter(deadline:.now()+0.1) { [weak self] in
                guard let self else { return }
                if self.mode == "file" { self.web.loadFileURL(self.entry, allowingReadAccessTo: self.entry) }
                else { self.web.load(URLRequest(url:self.entry)) }
            }
        } else if event == "present", let visible = row["visible"] as? Bool {
            window.present(visible)
            replyHandler(true, nil)
        } else if event == "resize", let portrait = row["portrait"] as? Bool {
            let size = portrait ? CGSize(width:390,height:844) : CGSize(width:width,height:height)
            window.setContentSize(size)
            replyHandler(true,nil)
        } else if event == "delay", let ms = row["ms"] as? Int, (8...1000).contains(ms) {
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(ms)/1000) { replyHandler(true, nil) }
        } else if event == "snapshot", let name = row["name"] as? String,
                  name.range(of: "^[a-z0-9-]{1,32}$", options: .regularExpression) != nil {
            let cfg = WKSnapshotConfiguration()
            cfg.afterScreenUpdates = true
            cfg.snapshotWidth = NSNumber(value: Double(web.bounds.width))
            web.takeSnapshot(with: cfg) { [weak self] image, error in
                guard let self, let cg = image?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
                    replyHandler(nil, "WKSnapshot unavailable"); return
                }
                let bitmap = NSBitmapImageRep(cgImage: cg)
                let path = self.root.appendingPathComponent(self.mode + "-" + name + ".png")
                guard let png = bitmap.representation(using: .png, properties: [:]) else { replyHandler(nil, "PNG failed"); return }
                do { try png.write(to: path, options: .withoutOverwriting) }
                catch { replyHandler(nil, "Cannot save snapshot"); return }
                let points = row["points"] as? [[Double]] ?? []
                let colours = points.prefix(500).map { p -> [Int] in
                    guard p.count == 2, (0..<1).contains(p[0]), (0..<1).contains(p[1]),
                          let c = bitmap.colorAt(x: Int(p[0] * Double(cg.width)), y: Int(p[1] * Double(cg.height)))?.usingColorSpace(.sRGB)
                    else { return [0,0,0] }
                    return [c.redComponent, c.greenComponent, c.blueComponent].map { Int(255 * max(0, min(1, $0))) }
                }
                replyHandler(colours, nil)
            }
        } else {
            log(row)
            replyHandler(true, nil)
            if event == "finished" { stop("complete", ok: true) }
            if event == "failed" { stop("check failed") }
        }
    }
}

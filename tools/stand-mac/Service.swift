import AppKit
import SwiftUI
import SystemConfiguration

private struct Notice: Decodable {
    let kind: String
    let ip: String?
    let port: Int?
}

enum ServiceState: String { case starting, ready, noNode, failed, stopping, stopped }
enum WiFiState { case off, starting, on, stopping, unavailable, changed }

@MainActor
final class StandService: ObservableObject {
    // A browser stores the viewer's preferences and bookmarks per origin.
    private static let preferredPort = 4289
    private static let embeddedRuntime = Bundle.main.bundleURL
        .appendingPathComponent("Contents/Helpers/node").resolvingSymlinksInPath()
    var usingEmbeddedRuntime: Bool { child?.executableURL == Self.embeddedRuntime }
    @Published private(set) var state: ServiceState = .starting
    @Published private(set) var sharing: WiFiState = .off
    @Published private(set) var local: URL?
    @Published private(set) var wifi: URL?
    @Published private(set) var browserFailed = false
    @Published private(set) var copied = ""
    private var child: Process?
    private var input: Pipe?
    private var watchdog: DispatchWorkItem?
    private var clearCopy: DispatchWorkItem?
    private var candidates = [URL]()
    private let checking: Bool
    var onReady: ((URL) -> Void)?
    var onEnd: ((ServiceState) -> Void)?
    var running: Bool { child != nil }
    var temporaryAddress: Bool { local.map { $0.port != Self.preferredPort } ?? false }
    var shared: Bool { sharing == .on || sharing == .starting || sharing == .stopping }

    init(checking: Bool) { self.checking = checking }

    #if STAND_PREVIEW
    // Synthetic data only. The preview target never requests network access.
    func previewWiFi() {
        guard checking else { return }
        wifi = URL(string:"http://192.168.100.205:51848/")
        sharing = .on
    }
    #endif

    var headline: String {
        switch state {
        case .starting: return "正在准备观赛厅"
        case .ready: return "看台已就绪"
        case .noNode: return "本机观赛已就绪"
        case .failed: return "本机服务启动失败"
        case .stopping: return "正在关闭看台"
        case .stopped: return "看台已关闭"
        }
    }

    var guidance: String {
        switch state {
        case .noNode: return "点「本机观赛」直接看视频、选座和保存书签。开房请重新解压完整应用，或选用本机的 Node.js 24 及以上版本。"
        case .failed: return "请检查看台是否已完整解压，并确认这台 Mac 允许本机连接后重试。"
        case .starting: return "正在检查观赛页面和本机连接，准备好后会自动打开浏览器。"
        case .ready:
            if browserFailed { return "请复制上方地址，在这台 Mac 的浏览器中打开。" }
            if temporaryAddress { return "常用地址正忙，本次记录单独保存。下次恢复常用地址后，可查看原书签。" }
            return "观赛期间请保留此窗口。下次用同一浏览器打开看台，即可找回书签。"
        case .stopping, .stopped: return "本次连接和观赛房间将随窗口一同关闭。"
        }
    }

    func start(selected: URL? = nil) {
        guard child == nil else { return }
        state = .starting
        browserFailed = false
        sharing = .off
        copied = ""
        let known = [
            Self.embeddedRuntime.path,
            "/opt/homebrew/bin/node", "/usr/local/bin/node",
            "/opt/homebrew/opt/node@24/bin/node", "/usr/local/opt/node@24/bin/node"
        ]
        let paths: [String]
        if let selected { paths = [selected.path] }
        else if let override = ProcessInfo.processInfo.environment["STAND_NODE"] { paths = [override] }
        else { paths = known }
        candidates = paths.compactMap { path -> URL? in
            guard path.hasPrefix("/"), (path as NSString).lastPathComponent == "node",
                  FileManager.default.isExecutableFile(atPath: path) else { return nil }
            let target = URL(fileURLWithPath: path).resolvingSymlinksInPath()
            guard (try? target.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile) == true else { return nil }
            return target
        }
        launchNext()
    }

    // No shell, inherited Node options, proxy configuration, credentials, or
    // local log files. Both the executable and its arguments are passed directly.
    private func launchNext(retryWithNetwork: URL? = nil) {
        guard let service = Bundle.main.resourceURL?.appendingPathComponent("Service", isDirectory: true),
              FileManager.default.fileExists(atPath: service.appendingPathComponent("server.mjs").path)
        else { finish(.failed); return }
        var retry = retryWithNetwork
        while retry != nil || !candidates.isEmpty {
            let task = Process(), output = Pipe(), stdin = Pipe()
            let binary = retry ?? candidates.removeFirst()
            let allowNetwork = retry != nil || binary == Self.embeddedRuntime
            retry = nil
            task.executableURL = binary
            task.currentDirectoryURL = service
            var flags = ["--permission", "--allow-fs-read=."]
            if allowNetwork { flags.append("--allow-net") }
            task.arguments = flags + ["launcher/controller.mjs"]
            task.environment = [
                "PATH": "/usr/bin:/bin", "HOST": "127.0.0.1", "PORT": String(Self.preferredPort),
                "STAND_LOCAL": "1", "STAND_MANAGED": "1", "STAND_SHARE": checking ? "disabled" : "prompt"
            ]
            task.standardInput = stdin
            task.standardOutput = output
            task.standardError = FileHandle.nullDevice
            task.terminationHandler = { [weak self] proc in
                DispatchQueue.main.async { self?.didExit(proc) }
            }
            do { try task.run() } catch { continue }
            child = task
            input = stdin
            let timeout = DispatchWorkItem { [weak self, weak task] in
                guard let self, let task, self.child === task, self.state == .starting else { return }
                self.stop(failed: true)
            }
            watchdog = timeout
            DispatchQueue.main.asyncAfter(deadline: .now() + 12, execute: timeout)
            DispatchQueue.global(qos: .userInitiated).async { [weak self, weak task] in
                let handle = output.fileHandleForReading
                var buffer = Data()
                while true {
                    let chunk = handle.availableData
                    if chunk.isEmpty { break }
                    buffer.append(chunk)
                    if buffer.count > 4096 { break }
                    while let newline = buffer.firstIndex(of: 10) {
                        let line = buffer.prefix(upTo: newline)
                        let notice = try? JSONDecoder().decode(Notice.self, from: line)
                        buffer.removeSubrange(...newline)
                        guard let notice else { continue }
                        DispatchQueue.main.async { [weak self, weak task] in
                            guard let self, let task, self.child === task, task.isRunning else { return }
                            self.handle(notice)
                        }
                    }
                }
            }
            return
        }
        finish(.noNode)
    }

    private func handle(_ notice: Notice) {
        if notice.kind == "ready" && state == .starting {
            guard let port = notice.port, (1024...65535).contains(port),
                  let url = URL(string: "http://127.0.0.1:\(port)/")
            else { stop(failed: true); return }
            watchdog?.cancel()
            watchdog = nil
            local = url
            state = .ready
            open()
            onReady?(url)
            return
        }
        guard state == .ready, !checking else { return }
        switch notice.kind {
        case "shared":
            guard sharing == .starting, let ip = notice.ip, let port = notice.port,
                  (1024...65535).contains(port), Self.privateIP(ip),
                  let url = URL(string: "http://\(ip):\(port)/")
            else { stopSharing(); return }
            wifi = url
            sharing = .on
        case "changed", "private", "unavailable":
            wifi = nil
            copied = ""
            sharing = notice.kind == "changed" ? .changed : notice.kind == "private" ? .off : .unavailable
        default: break
        }
    }

    static func privateIP(_ text: String) -> Bool {
        let parts = text.split(separator: ".", omittingEmptySubsequences: false)
        let octets = parts.compactMap { UInt8($0) }
        guard octets.count == 4, octets.map({String($0)}).joined(separator: ".") == text else { return false }
        return octets[0] == 10 || (octets[0] == 172 && (16...31).contains(octets[1]))
            || (octets[0] == 192 && octets[1] == 168)
    }

    func openOffline() {
        guard !checking, let localPage = Bundle.main.url(forResource:"Hall",withExtension:"html") else { return }
        let workspace = NSWorkspace.shared
        guard let web = URL(string:"https://localhost/"), let browser = workspace.urlForApplication(toOpen:web) else {
            workspace.activateFileViewerSelecting([localPage])
            return
        }
        // Respect the default browser even if HTML files normally open in an editor.
        workspace.open([localPage],withApplicationAt:browser,configuration:NSWorkspace.OpenConfiguration()) { _,error in
            if error != nil {
                DispatchQueue.main.async {
                    NSWorkspace.shared.activateFileViewerSelecting([localPage])
                }
            }
        }
    }

    func open() {
        if !checking && (state == .noNode || state == .failed) { openOffline(); return }
        guard !checking, state == .ready, child?.isRunning == true, let url = local else { return }
        browserFailed = !NSWorkspace.shared.open(url)
    }

    func copy(_ url: URL) {
        guard !checking, state == .ready, url == local || url == wifi || url.absoluteString.hasPrefix((wifi?.absoluteString ?? " ") + "#join=")
        else { return }
        let board = NSPasteboard.general
        board.clearContents()
        guard board.setString(url.absoluteString, forType:.string) else { return }
        clearCopy?.cancel()
        copied = url.absoluteString
        let clear = DispatchWorkItem { [weak self] in self?.copied = "" }
        clearCopy = clear
        DispatchQueue.main.asyncAfter(deadline:.now() + 2, execute:clear)
    }

    func chooseNode() {
        guard !checking, !running else { return }
        let panel = NSOpenPanel()
        panel.message = "请选择你信任的 Node.js 24 或更高版本的 node 可执行文件。仅供本次启动使用。"
        panel.prompt = "选取并启动"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.resolvesAliases = true
        panel.isAccessoryViewDisclosed = true
        if panel.runModal() == .OK, let file = panel.url { start(selected: file) }
    }

    func requestSharing() {
        guard !checking, state == .ready, !shared else { return }
        let prompt = NSAlert()
        prompt.messageText = "允许同一 Wi-Fi 的设备打开看台？"
        prompt.informativeText = "同一私有子网内可连接这台 Mac 的设备都能访问观赛页面。连接采用 HTTP，请只在可信的 Wi-Fi 下分享。停止分享后，本机可继续观赛。"
        prompt.addButton(withTitle: "取消")
        prompt.addButton(withTitle: "开启分享")
        guard prompt.runModal() == .alertSecondButtonReturn, state == .ready else { return }
        // No SSID, location, network probes or external IP service. Pass only
        // Wi-Fi device names to the child after the user's explicit consent.
        let devices = SCNetworkInterfaceCopyAll() as? [SCNetworkInterface] ?? []
        let names = devices.compactMap { device -> String? in
            guard SCNetworkInterfaceGetInterfaceType(device) == kSCNetworkInterfaceTypeIEEE80211,
                  let name = SCNetworkInterfaceGetBSDName(device) as String?,
                  name.range(of: "^en[0-9]{1,3}$",options: .regularExpression) != nil else { return nil }
            return name
        }
        guard !names.isEmpty else { sharing = .unavailable; return }
        sharing = .starting
        write("wifi " + names.joined(separator:","))
    }

    func stopSharing() {
        guard !checking, state == .ready, shared else { return }
        sharing = .stopping
        wifi = nil
        write("private")
    }

    private func write(_ line: String) {
        guard let input, child?.isRunning == true else { return }
        do { try input.fileHandleForWriting.write(contentsOf: Data((line + "\n").utf8)) }
        catch { stop(failed:true) }
    }

    func mayQuit() -> Bool {
        guard !checking, shared, running else { return true }
        let prompt = NSAlert()
        prompt.messageText = "停止分享并退出看台？"
        prompt.informativeText = "本次好友房会结束，正在观赛的朋友将断开连接。"
        prompt.addButton(withTitle: "继续观赛")
        prompt.addButton(withTitle: "停止并退出")
        return prompt.runModal() == .alertSecondButtonReturn
    }

    func stop(failed: Bool = false) {
        guard let task = child, state != .stopping else { return }
        watchdog?.cancel()
        state = .stopping
        sharing = .off
        local = nil
        wifi = nil
        child = nil
        try? input?.fileHandleForWriting.close()
        input = nil
        // AppKit can run its termination delegate inside a modal run loop.
        // Reap this exact child here without relying on a main-queue callback.
        let fallback = DispatchQueue.global(qos:.userInitiated)
        fallback.asyncAfter(deadline:.now() + 1.2) { [weak task] in
            if let task, task.isRunning { task.terminate() }
        }
        fallback.asyncAfter(deadline:.now() + 3) { [weak task] in
            if let task, task.isRunning { kill(task.processIdentifier,SIGKILL) }
        }
        task.waitUntilExit()
        finish(failed ? .failed : .stopped)
    }

    private func didExit(_ task: Process) {
        guard child === task else { return }
        watchdog?.cancel()
        watchdog = nil
        try? input?.fileHandleForWriting.close()
        input = nil
        child = nil
        // An external Node with the newer network permission model reports
        // that capability before binding. Node 24 does not accept --allow-net.
        if state == .starting && task.terminationStatus == 77,
           let binary = task.executableURL, task.arguments?.contains("--allow-net") == false {
            launchNext(retryWithNetwork:binary)
            return
        }
        if state == .starting && [9,64,77,78].contains(task.terminationStatus) {
            launchNext()
            return
        }
        finish(.failed)
    }

    private func finish(_ result: ServiceState) {
        local = nil
        wifi = nil
        sharing = .off
        state = result
        onEnd?(result)
    }
}

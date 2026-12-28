import AppKit
import SwiftUI

@main @MainActor
final class StandApp: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private let checking: Bool
    private let hold: Bool
    let service: StandService
    var window: NSWindow!
    var view: NSHostingView<StandPanel>!
    private var quitting = false

    override init() {
        let args = Array(CommandLine.arguments.dropFirst())
        checking = args.contains("--self-test")
        hold = checking && args.contains("--hold")
        service = StandService(checking:checking)
        super.init()
    }

    static func main() {
        signal(SIGPIPE,SIG_IGN)
        let app = NSApplication.shared
        let owner = StandApp()
        app.delegate = owner
        withExtendedLifetime(owner) { app.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if checking {
            NSApp.setActivationPolicy(.accessory)
            #if STAND_PREVIEW
            prepareWindow()
            #endif
            selfCheck()
        } else {
            NSApp.setActivationPolicy(.regular)
            prepareWindow()
            menu()
            window.makeKeyAndOrderFront(nil)
            NSApp.activate()
            NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(beforeSleep(_:)),
                                                              name:NSWorkspace.willSleepNotification,object:nil)
            service.start()
        }
    }

    private func prepareWindow() {
        window = NSWindow(contentRect:NSRect(origin:.zero,size:StandPanel.size),
                          styleMask:[.titled,.closable,.miniaturizable],backing:.buffered,defer:false)
        window.title = "看台 · 沉浸观赛厅"
        window.appearance = NSAppearance(named:.darkAqua)
        window.backgroundColor = NSColor(srgbRed:0.05,green:0.075,blue:0.133,alpha:1)
        window.isReleasedWhenClosed = false
        window.delegate = self
        view = NSHostingView(rootView:StandPanel(service:service))
        window.contentView = view
        window.center()
    }

    private func menu() {
        let bar = NSMenu()
        func submenu(_ title:String) -> NSMenu {
            let result = NSMenu(title:title)
            bar.addItem(withTitle:title,action:nil,keyEquivalent:"").submenu = result
            return result
        }
        let app = submenu("看台")
        app.addItem(withTitle:"关于看台",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
        app.addItem(.separator())
        app.addItem(withTitle:"打开看台",action:#selector(reopen),keyEquivalent:"o").target = self
        app.addItem(withTitle:"打开单文件版",action:#selector(openOffline),keyEquivalent:"O").target = self
        app.addItem(withTitle:"复制本机地址",action:#selector(copyLocal),keyEquivalent:"C").target = self
        app.addItem(.separator())
        app.addItem(withTitle:"隐藏看台",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        app.addItem(withTitle:"停止并退出看台",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let edit = submenu("编辑")
        edit.addItem(withTitle:"剪切",action:#selector(NSText.cut(_:)),keyEquivalent:"x")
        edit.addItem(withTitle:"复制",action:#selector(NSText.copy(_:)),keyEquivalent:"c")
        edit.addItem(withTitle:"粘贴",action:#selector(NSText.paste(_:)),keyEquivalent:"v")
        edit.addItem(withTitle:"全选",action:#selector(NSText.selectAll(_:)),keyEquivalent:"a")
        let windows = submenu("窗口")
        windows.addItem(withTitle:"最小化",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m")
        windows.addItem(withTitle:"关闭",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        NSApp.mainMenu = bar
        NSApp.windowsMenu = windows
    }

    @objc private func openOffline() { service.openOffline() }
    @objc private func reopen() { service.open() }
    @objc private func beforeSleep(_ note:Notification) { service.stopSharing() }
    @objc private func copyLocal() { if let url = service.local { service.copy(url) } }

    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool) -> Bool {
        if !checking { window.makeKeyAndOrderFront(nil) }
        return true
    }

    func windowShouldClose(_ sender:NSWindow) -> Bool {
        NSApp.terminate(sender)
        return false
    }

    func applicationShouldTerminate(_ sender:NSApplication) -> NSApplication.TerminateReply {
        guard service.running else { return .terminateNow }
        if quitting { return .terminateNow }
        guard service.mayQuit() else { return .terminateCancel }
        quitting = true
        service.onEnd = nil
        service.stop()
        if checking {
            print("{\"state\":\"\(service.state.rawValue)\"}")
            fflush(stdout)
        }
        return .terminateNow
    }

    // Exercise the same signed binary and child ownership path without opening
    // a browser, presenting a window, accessing the pasteboard, or enabling LAN.
    private func selfCheck() {
        service.onEnd = { [weak self] result in
            #if STAND_PREVIEW
            if result == .noNode || result == .failed { self?.capture(result.rawValue) }
            #endif
            print("{\"state\":\"\(result.rawValue)\"}")
            fflush(stdout)
            exit(result == .stopped ? 0 : result == .noNode ? 66 : 70)
        }
        service.onReady = { [weak self] url in
            guard let self else { return }
            print("{\"state\":\"ready\",\"port\":\(url.port!),\"embedded\":\(self.service.usingEmbeddedRuntime)}")
            fflush(stdout)
            #if STAND_PREVIEW
            self.capture("ready")
            self.service.previewWiFi()
            self.capture("wifi")
            #endif
            if !self.hold { NSApp.terminate(nil); return }
            DispatchQueue.global().async {
                _ = FileHandle.standardInput.availableData
                DispatchQueue.main.async { NSApp.terminate(nil) }
            }
            DispatchQueue.main.asyncAfter(deadline:.now()+180) { NSApp.terminate(nil) }
        }
        service.start()
    }
}

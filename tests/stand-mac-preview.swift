import AppKit
import SwiftUI

// Only included with build.sh --preview. Renders this app's own hidden view.
extension StandApp {
    @MainActor func capture(_ name: String) {
        guard let dir = ProcessInfo.processInfo.environment["STAND_SNAPSHOT"],
              dir.hasPrefix("/"), let view else { return }
        let until = Date(timeIntervalSinceNow:0.32)
        while Date() < until { RunLoop.current.run(until:Date(timeIntervalSinceNow:0.015)) }
        view.layoutSubtreeIfNeeded()
        guard view.bounds.size == StandPanel.size,
              let rep = view.bitmapImageRepForCachingDisplay(in:view.bounds) else { exit(71) }
        view.cacheDisplay(in:view.bounds,to:rep)
        guard let bytes = rep.representation(using:.png,properties:[:]), bytes.count > 14000 else { exit(72) }
        let target = URL(fileURLWithPath:dir,isDirectory:true).appendingPathComponent(name+".png")
        do { try bytes.write(to:target,options:.withoutOverwriting) } catch { exit(73) }
    }
}

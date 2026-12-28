import AppKit
import CoreImage.CIFilterBuiltins
import SwiftUI

private let ink = Color(red: 0.050, green: 0.075, blue: 0.133)
private let accent = Color(red: 1, green: 0.706, blue: 0.431)
private let calm = Color(red: 0.701, green: 0.766, blue: 0.87)
private let mint = Color(red: 0.472, green: 0.90, blue: 0.737)
private let line = Color.white.opacity(0.11)

private struct StandButton: ButtonStyle {
    var primary = false
    var compact = false
    @Environment(\.isEnabled) var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size:compact ? 13 : 15,weight:.semibold))
            .padding(.horizontal, compact ? 13 : 17)
            .frame(maxWidth:compact ? nil : .infinity, minHeight:compact ? 33 : 47)
            .foregroundStyle(primary ? ink : .white)
            .background(primary ? accent : .white.opacity(0.095),in:RoundedRectangle(cornerRadius:compact ? 8 : 11))
            .contentShape(Rectangle())
            .opacity(!enabled ? 0.48 : configuration.isPressed ? 0.70 : 1.0)
    }
}

// Match the five stepped seating sections in the web lobby's brand mark.
private struct Mark: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let points: [[CGFloat]] = [[2,3,8,5,25,22],[10,6,16,8,29,26],[18,9,22,8,31,30],
                                    [24,7,30,5,26,29],[32,4,38,2,22,25]]
        for bar in points {
            path.move(to: CGPoint(x:bar[0],y:bar[1]))
            path.addLine(to: CGPoint(x:bar[2],y:bar[3]))
            path.addLine(to: CGPoint(x:bar[2],y:bar[4]))
            path.addLine(to: CGPoint(x:bar[0],y:bar[5]))
            path.closeSubpath()
        }
        return path.applying(CGAffineTransform(scaleX:rect.width/40,y:rect.height/32))
    }
}

private struct InvitePanel: View {
    @ObservedObject var service: StandService
    let address: URL
    @State private var code = ""
    @Environment(\.dismiss) var dismiss
    private var target: URL? {
        let value = code.trimmingCharacters(in:.whitespacesAndNewlines).uppercased()
        if value.isEmpty { return address }
        guard value.range(of:"^[A-Z0-9]{4,16}$",options:.regularExpression) != nil else { return nil }
        return URL(string:address.absoluteString + "#join=" + value)
    }

    private func qr(_ url: URL) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(url.absoluteString.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: .init(scaleX:8,y:8)) else { return nil }
        return CIContext(options:[.useSoftwareRenderer:true]).createCGImage(output,from:output.extent)
    }

    var body: some View {
        VStack(spacing:14) {
            HStack {
                Text("同一 Wi-Fi 扫码加入").font(.system(size:17,weight:.bold))
                Spacer()
                Button { dismiss() } label: { Image(systemName:"xmark.circle.fill").font(.title2) }
                    .buttonStyle(.plain).foregroundStyle(calm).accessibilityLabel("关闭")
            }
            if let target, let image = qr(target) {
                Image(decorative:image,scale:1).resizable().interpolation(.none)
                    .frame(width:173,height:173).padding(23)
                    .background(.white,in:RoundedRectangle(cornerRadius:12))
                    .accessibilityLabel("同网观赛入口二维码")
            } else {
                Text("请输入 4 至 16 位字母或数字").foregroundStyle(accent)
                    .frame(width:255,height:219)
            }
            TextField("邀请码（选填）",text:$code)
                .textFieldStyle(.roundedBorder).font(.system(size:15))
                .accessibilityLabel("好友房邀请码")
            Text("输入网页上的邀请码可直达好友房，留空进入大厅。")
                .font(.system(size:12)).foregroundStyle(calm)
            if let target {
                Text(target.absoluteString).font(.system(size:12,design:.monospaced))
                    .lineLimit(2).textSelection(.enabled).multilineTextAlignment(.center)
                Button { service.copy(target) } label: {
                    Label(service.copied==target.absoluteString ? "已复制" : "复制邀请链接",
                          systemImage:service.copied==target.absoluteString ? "checkmark" : "doc.on.doc")
                }.buttonStyle(StandButton(primary:true))
            }
        }.padding(20).frame(width:355).background(ink).foregroundStyle(.white).preferredColorScheme(.dark)
    }
}

struct StandPanel: View {
    @ObservedObject var service: StandService
    @State private var showCode = false
    static let size = NSSize(width:568,height:399)
    private var live: Bool { service.state == .ready }
    private var waiting: Bool { service.state == .starting || service.state == .stopping }
    private var shareHint: String {
        switch service.sharing {
        case .off: return "默认仅本机可用。开启后，可邀请同一 Wi-Fi 下的朋友加入。"
        case .starting: return "正在准备同网地址…"
        case .stopping: return "正在断开分享，本机可继续观赛。"
        case .on: return service.wifi?.absoluteString ?? ""
        case .changed: return "网络已变化，分享已停止。请连接可信 Wi-Fi 后重新开启。"
        case .unavailable: return "请连接私人 Wi-Fi，并允许本地网络访问后重试。"
        }
    }
    var body: some View {
        VStack(alignment:.leading,spacing:0) {
            header
            VStack(alignment:.leading,spacing:17) {
                if live, let address = service.local {
                    HStack {
                        Text(address.absoluteString).font(.system(size:19,weight:.semibold,design:.monospaced))
                            .textSelection(.enabled).accessibilityLabel("本机地址 \(address.absoluteString)")
                        Spacer()
                        Button { service.copy(address) } label: {
                            Label(service.copied==address.absoluteString ? "已复制" : "复制地址",
                                  systemImage:service.copied==address.absoluteString ? "checkmark" : "doc.on.doc")
                        }.buttonStyle(StandButton(compact:true))
                    }.padding(.leading,17).padding(.trailing,11).frame(height:60)
                        .background(.white.opacity(0.053),in:RoundedRectangle(cornerRadius:12))
                        .overlay(RoundedRectangle(cornerRadius:12).stroke(line))
                    sharingRow
                } else {
                    VStack(alignment:.leading,spacing:12) {
                        Label(service.headline,systemImage: waiting ? "hourglass" : service.state == .noNode ? "play.rectangle" : "exclamationmark.triangle")
                            .font(.system(size:19,weight:.semibold)).foregroundStyle(accent)
                        Text(service.guidance).font(.system(size:14)).foregroundStyle(calm)
                            .lineSpacing(4).fixedSize(horizontal:false,vertical:true)
                        if !waiting {
                            Button { service.chooseNode() } label: {
                                Label("选取 Node.js…",systemImage:"folder")
                            }.buttonStyle(.plain).font(.system(size:13,weight:.semibold)).foregroundStyle(accent)
                        }
                    }.padding(19).frame(maxWidth:.infinity,minHeight:159,alignment:.leading)
                        .background(.white.opacity(0.05),in:RoundedRectangle(cornerRadius:12))
                }
                HStack(spacing:13) {
                    if live {
                        Button { service.open() } label: {
                            Label(service.browserFailed ? "重新打开浏览器" : "打开看台",systemImage:"arrow.up.right.square")
                        }.buttonStyle(StandButton(primary:true))
                    } else {
                        if !waiting {
                            Button { service.openOffline() } label: {
                                Label("本机观赛",systemImage:"play.fill")
                            }.buttonStyle(StandButton(primary:true))
                        }
                        Button { service.start() } label: {
                            Label(service.state == .noNode ? "重新检测" : "重新启动",systemImage:"arrow.clockwise")
                        }.buttonStyle(StandButton()).disabled(waiting)
                    }
                    Button { NSApp.terminate(nil) } label: {
                        Label(service.running ? "停止并退出" : "退出",systemImage:"power")
                    }.buttonStyle(StandButton()).disabled(service.state == .stopping)
                }
                HStack(spacing:6) {
                    Image(systemName:"info.circle")
                    Text(live ? service.guidance : "单文件版不需要安装额外运行环境，进度与联机版分开保存。")
                }.font(.system(size:12)).foregroundStyle(service.temporaryAddress || service.browserFailed ? accent : calm)
            }.padding(.horizontal,27).padding(.top,20)
            Spacer(minLength:0)
        }.frame(width:StandPanel.size.width,height:StandPanel.size.height,alignment:.topLeading)
            .background(ink).foregroundStyle(.white).preferredColorScheme(.dark)
    }

    private var header: some View {
        ZStack(alignment:.leading) {
            LinearGradient(colors:[Color(red:0.11,green:0.145,blue:0.23),ink],startPoint:.topLeading,endPoint:.bottomTrailing)
            Mark().fill(LinearGradient(colors:[accent.opacity(0.13),.clear],startPoint:.top,endPoint:.bottom))
                .frame(width:240,height:178).offset(x:185,y:25).accessibilityHidden(true)
            HStack(spacing:12) {
                Mark().fill(accent).frame(width:48,height:39).accessibilityHidden(true)
                VStack(alignment:.leading,spacing:2) {
                    Text("看台").font(.system(size:27,weight:.heavy))
                    Text("GRANDSTAND").tracking(2.1).font(.system(size:10,weight:.bold)).foregroundStyle(calm)
                }
                Spacer()
                HStack(spacing:7) {
                    Circle().fill(live ? mint : accent).frame(width:7,height:7)
                    Text(live ? (service.sharing == .on ? "同网分享中" : service.temporaryAddress ? "本机临时地址" : "本机已就绪") :
                         waiting ? "连接中" : "单文件版").font(.system(size:13,weight:.semibold))
                }.foregroundStyle(live ? mint : accent)
            }.padding(.horizontal,27)
        }.frame(width:StandPanel.size.width,height:97).clipped().overlay(alignment:.bottom){ line.frame(height:1) }
    }

    private var sharingRow: some View {
        VStack(alignment:.leading,spacing:9) {
            HStack(spacing:9) {
                Label("好友同看",systemImage:"wifi").font(.system(size:16,weight:.semibold))
                Spacer()
                if let wifi = service.wifi {
                    Button { showCode = true } label: { Label("扫码邀请",systemImage:"qrcode") }
                        .buttonStyle(StandButton(primary:true,compact:true))
                        .popover(isPresented:$showCode) { InvitePanel(service:service,address:wifi) }
                }
                Button {
                    if service.shared { service.stopSharing() } else { service.requestSharing() }
                } label: { Text(service.shared ? "停止分享" : "开启同网分享…") }
                    .buttonStyle(StandButton(compact:true)).disabled(service.sharing == .starting || service.sharing == .stopping)
            }
            if let wifi = service.wifi {
                HStack {
                    Text(wifi.absoluteString).font(.system(size:15,weight:.semibold,design:.monospaced)).foregroundStyle(mint)
                        .textSelection(.enabled)
                    Spacer()
                    Button { service.copy(wifi) } label: {
                        Label(service.copied==wifi.absoluteString ? "已复制" : "复制同网地址",
                              systemImage: service.copied==wifi.absoluteString ? "checkmark" : "doc.on.doc")
                    }.buttonStyle(.plain).foregroundStyle(calm)
                }
            } else {
                Text(shareHint).font(.system(size:13)).foregroundStyle(calm)
            }
        }.frame(height:82,alignment:.center).onChange(of:service.wifi) { _,_ in showCode=false }
    }
}

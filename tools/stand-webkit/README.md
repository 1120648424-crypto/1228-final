# 原生 WebKit 验收

在 macOS 14 以上使用 Xcode 命令行工具、Python 3.9 以上和 Node 24 或更新版本。运行目录为工程根目录。每次验收选用新的空输出目录。

脚本按当前 Node 支持的权限开关启动本机服务。Node 26 的监听需要 `--allow-net`，服务仍只绑定 `127.0.0.1` 并关闭外部数据源。投影检查只读模型，不需要网络权限。

```sh
node --permission --allow-fs-read=. tools/stand-webkit/projection.mjs
python3 -B tools/stand-webkit/check.py --output /tmp/stand-webkit-run
```

第一条命令用 Three.js 比较 CSS 单应映射与巨幕投影，覆盖两种厅、逐席视点和经过屏幕边缘的机位。报告中的误差用 CSS 像素计量。部分 WebKit 软件快照会把透视变换绘制成平行四边形。脚本还会验证巨幕完全处于近裁剪面前方时，这个平行四边形能覆盖整个透窗。

第二条命令调用 `tools/build-offline.py` 生成临时单文件，再用系统 Swift 编译一个专用的不可见 WKWebView。由 `tools/check-product.py` 调用时，`STAND_SINGLE` 和 `STAND_ROOT` 会指向已解压的成品页面及联机目录。文件版与本地 HTTP 版分别运行，窗口透明度为零。HTTP 版由 `STAND_LOCAL=1` 的项目服务提供，监听 `127.0.0.1` 的系统分配端口，结束后回收。WebKit 仅允许当前本地文档、同源资源和内联数据，不使用 Safari 配置或个人登录状态。

透明窗口被其他程序遮住时，系统可能一直把页面归为后台。测试窗口 `SnapshotSurface` 在自己的 NSWindow 上切换可见与遮挡状态，WebKit 自行派发页面可见性事件。先检查后台 440 毫秒内场景停止绘制，再确认回到前台后绘制恢复且播放器实例不变。测试保留实际页面、动画时钟、解码器、WebGL 与原生截图，窗口始终透明且不接收鼠标事件。

脚本通过页面原有控件执行播放与暂停、自动选座、换座、横竖窗口调整、切换第一和第三人称、专注观看与返回、回大厅、换厅再入座、重新打开。每次检查记录 WebGL 绘制次数、视频解码帧、进度和可见画面。先从视频元素抽取解码帧，再从系统 `WKWebView.takeSnapshot` 图像抽取巨幕区域 273 点和场馆两侧 100 点。入座后还沿透视投影的四条边向内 2% 取 120 个样点，检查是否露出底色。亮度及底色阈值针对内置回放，便于区分视频已解码但画面未合成的情况。

输出含原生 PNG 截图、`report.json` 和各轮启动日志。临时构建、Swift 模块缓存和本地网页数据在退出后清理。验证范围为 macOS 系统 WebKit，竖屏使用 390×844 的窗口尺寸。

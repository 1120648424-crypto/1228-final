# 1228 最终版

**看台 · GRANDSTAND**

一块能换台的大屏，几把留给朋友的椅子。选喜欢的直播，坐进同一排，聊几句，发一条语音。大厅里的电竞、足球、篮球决定看台布景，节目由观众选择。三种竞技活动放在「更多 → 中场休闲」，结束后回到原来的座位。

[下载完整成品](https://github.com/1120648424-crypto/1228-final/releases/download/1228-final/Grandstand-1228.zip)　[单文件观赛厅](https://github.com/1120648424-crypto/1228-final/releases/download/1228-final/Grandstand-1228.html)　[联机版](https://github.com/1120648424-crypto/1228-final/releases/download/1228-final/Grandstand-1228-server.zip)　[观赛指南](观赛指南.md)　[互动按键卡](看台互动按键卡.pdf)　[36 秒实机演示](https://github.com/1120648424-crypto/1228-final/releases/download/1228-final/Grandstand-1228-tour.mp4)　[验收记录](验收记录.md)　[Blender 工作台](blender/README.md)

![从观众背后看向球场，点票根进场](tools/showroom/media/entry.jpg)

[24 秒开场](https://github.com/1120648424-crypto/1228-final/releases/download/1228-final/Grandstand-1228-opening.mp4)　[完整工程与 Blender 模型](https://github.com/1120648424-crypto/1228-final/releases/download/1228-final/Grandstand-1228-source.zip)　[校验文件](https://github.com/1120648424-crypto/1228-final/releases/download/1228-final/SHA256SUMS.txt)

## 开始观看

下载完整成品，解压后打开「从这里开始.html」。只想直接进场，下载单文件版后用浏览器打开即可。完整成品内含本地签名的 Apple 芯片 Mac 应用。

开场片从看台上的欢呼开始。点「进场选台」或按回车，镜头会拉回座席，随时可以选台。右上角的喇叭可以打开配乐和现场声。朋友发来的房间邀请直达座位，退房直接回大厅。

| 使用场景 | 打开方式 |
| --- | --- |
| 一个人看 | 双击 `看台.html`，点「进场选台」，填直播地址或房间号。桌面浏览器可投屏已有的标签页。本地文件和内置回放可以离线播放 |
| 邀请朋友 | 在本目录用 Node.js 22 或更高版本运行 `node start-arena.mjs`。在「好友同看」创建房间。自带服务只依赖 Node.js 内置模块 |
| 同网分享 | 在启动窗口输入 `share`，选择自己的私人网络，按提示确认。朋友扫码入座。输入 `stop` 关闭同网分享 |
| 熟悉互动 | 选「试看回放」入座，按 H 打开搞怪动作，G 打开热梗，按 Z、X、C、N 发快捷语音。按 V 铺满观看，按 Esc 回看台 |

默认只在本机启动。加入同一个好友房需要连接运行该房间的服务。好友房能共享选台、投屏与回放进度。同片放映时，每个人从自己设备上打开同一份视频。只有连接和片源状态在房内同步，视频文件留在各自设备上。浏览器分开存储频道收藏、座位、录音与播放进度，测试时建议始终使用同一入口。

## 大厅轮播

[看 20 秒赛前预告实机演示](验收/赛前预告实机.mp4)　[看 24 秒开场片](dist/assets/welcome.mp4)　[查看 15 条官方片单](tools/reel/节目来源.md)　[制作方法与授权](tools/reel/README.md)

![入场后的直播大厅](tools/showroom/media/lobby.jpg)

进场时大屏接着播，开场声淡出。大厅默认轮播电竞、NBA 和足球集锦。点「轮播」可只看一个项目、点播近期对阵、循环本地混剪或切到「江畔夜景」。点「入座看」从头放映完整节目。选中自己的直播或投屏，轮播会让出大屏。

- `dist/opening.js` 管理开场、重看、声音和中断恢复。`dist/scene.js` 在同一块大屏前移动摄影机。开启系统减弱动态效果或停用 WebGL 时，点票直接切入大厅。
- 开场只读取本地素材，进厅后才按轮播偏好连接节目源。大屏视频加载失败时可重试、切片或直接选台。单文件版把三部本地视频分块内嵌，内置回放和江畔夜景按需解码。
- 直接打开本地文件时，同一标签页可在刷新时短暂接续动作排序、最近热梗和四个自定义语音槽。仅当同一文件在 30 秒内重开且这组本机记录全部读空，才使用一次会话副本。已存在的设置始终优先。

- `dist/reel.js` 控制单个外链播放器、静音预载与本地衔接。`dist/reel-library.js` 控制片单和选项。`dist/reel-catalog.mjs` 保存固定片单，起播点仅用于轮播。
- `dist/reel-fixtures.mjs` 读取 [SportScore](https://sportscore.com/) 的 NBA、英超两个 UTC 日历日和[腾讯电竞](https://pvp.qq.com/matchdata/schedule.html)发布的 KPL 赛程，筛选未来 48 小时内的确定场次。赛程每五分钟刷新，部分源不可用时 90 秒后重试，最迟十分钟失效。画面按本机时区逐秒倒计时。
- Mac 与联机版的 `reel-service.mjs` 合并同一批次的请求。`reel-editor.mjs` 只从已知赛事账号的公开推荐条目中筛选近期预告，复核发布者、对阵、日期与视频信息。没有匹配片或使用单文件版时，以本地混剪配实时赛程展示「看台预告」。联机服务和工程包均不保存第三方节目录像。

## 选台、看台与互动

| 功能 | 入口和实现 |
| --- | --- |
| 选台和换台 | `dist/live-desk.js`、`station-list.js`、`venue-highlights.js` 管理平台输入、收藏和 18 个经典回看条目。`dist/media.js` 连接官方播放器、直链、投屏或本地视频。选中前不请求经典节目的封面和视频 |
| 看台和座位 | `dist/stand.js`、`scene.js`、`venue-layout.mjs` 管理 6 座和 16 座、入座与换座。播放条和字幕分别在 `stand-film.js`、`stand-captions.js`。暗场保留周围观众和座位，专注模式铺满播放器 |
| 同房互动 | `venue-rooms.mjs`、`fan-room.mjs` 管理房间与成员。`dist/app.js`、`arena-shell.js`、`voice-notes.js` 管理 16 个动作、热梗、语音与排序。`dist/refreshments.js` 和 `smoke-view.js` 管理第一人称效果 |

![同排观众使用动作与道具](tools/showroom/media/gags.jpg)

### 保留原版互动

原工程的 77 条热梗和后续增加的 24 条观赛短句可以一起检索。内置 12 条原声与 10 条人机音。聊天里点播放键可以重听，语音与观众音效的音量分开控制。导入语音沿用「我 Chovy」「Niceee！」本机记录，也支持「我的欢呼」「我的加油声」。用户保存的片段优先排在快捷栏，移除后恢复系统语音。

原工程的 105 张队徽按需加载，单文件内嵌全部队徽与声音。角色能试穿、预演动作。调整按钮顺序后，数字键仍按原版对应动作。手机可以直接点底栏。

[手机查看按键卡](tools/showroom/keys.html)　[原版互动基准](tests/acceptance/audience-original.json)　[复测说明](tests/README.md)

### 编辑场馆

- [统一模型库](blender/看台素材库/看台模型库.blend)包含 52 组可复用资产。建议另存副本，进入场景「90 · 建模库」修改。
- [开场纸屑工程](tools/reel/foil/Grandstand-Foil.blend)包含 676 片金色纸屑、5 盏灯、摄影机和 45 帧可编辑运动轨迹。[制作说明](tools/reel/README.md)列出人物合成、渲染、调色与混音步骤。
- [双厅展示工程](blender/看台放映厅/看台放映厅.blend)包含摄影机、灯光、座椅和观众，可直接布光出图。
- [Blender 说明](blender/README.md)包括资产浏览器、导出、预览和回滚。同步工具同时更新网页模型与单文件。

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install -r blender/requirements.txt
.venv/bin/python -B blender/sync.py --check
.venv/bin/python -B blender/sync.py "我的看台.blend"
```

## 重新构建

在工程根目录运行以下指令。单文件与联机包只需要 Python 标准库。所有片源选项共用同一份前端实现，单文件版使用本机房间适配器。

```sh
python3 -B tools/build-offline.py
python3 -B tools/package-runtime.py build/看台-联机版.zip
node start-arena.mjs --self-test
```

[按键卡的网页版](tools/showroom/keys.html)可以修改和直接打印。使用已安装的 Chrome，在虚拟环境中另装 `pypdf==6.21.4`，运行 `.venv/bin/python -B tools/showroom/keys.py build/看台互动按键卡.pdf` 可重新生成一页可检索的 PDF。

修改界面后可按[实机演示制作方法](tools/showroom/README.md)重新拍摄截图和演示。导览素材位于 `tools/showroom/media/`。运行 `tools/release.py` 会重建单文件，检查页面、媒体、联机文件和应用内资源是否一致。选一个新的输出目录。

```sh
STAND_BUILD=4 python3 -B tools/release.py build/发行 --product-only
python3 -B tools/release.py build/发行 --check
python3 -B tools/release.py build/发行 --project-only
```

完整构建使用 Apple 芯片 Mac、Swift 编译器及系统签名工具。其他系统可在构建及检查时分别加 `--web-only`，生成单文件、联机包与导览。Mac 应用内置 arm64 Node.js，版本与许可证见 [运行时说明](tools/stand-mac/vendor/README.md)。联机包另需本机 Node.js。详细检查命令见[测试说明](tests/README.md)。

## 发行时要确认的事项

官网直链、播放器、账号登录和观看范围由对应平台决定。部分平台需要打开原站再投屏。演示视频只展示产品界面、本地混剪和内置回放。在线集锦通过[原站播放器](https://player.bilibili.com/)放映，实际画质和观看权限由平台决定。商用时需确认赛事及平台授权，保留 [SportScore 数据署名](https://sportscore.com/developers/terms/)。

此 Mac 构建采用本地签名。面向公众分发前，应使用发行方自己的签名与公证流程。原项目随附的声音、队徽和来源记录全部保留，见[第三方说明](THIRD-PARTY-NOTICES.txt)、[音频来源](dist/assets/voices/sources.txt)及[队徽来源](dist/assets/crests/kit-sources.json)。公开销售前请核实这些素材以及所提供内容的相应授权。


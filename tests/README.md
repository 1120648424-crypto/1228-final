# 复测看台

选直播、坐进看台、和同一排的朋友互动是这套测试的主线。运行前请把工程与成品分别解压，保留各自的目录结构。用新目录保存每一轮报告，便于对照。

## 快速核对原版互动

在工程根目录执行。已配置本机环境时，下面的 `.venv/bin/python` 可以直接换成现有 Python 3.13 虚拟环境的解释器路径。

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install -r blender/requirements.txt
.venv/bin/python -B -m pytest -q
node --test --test-concurrency=3 tests/*.test.mjs
```

- `pytest.ini` 指向 `tests/acceptance/`。检查覆盖界面、离线页面、程序包、模型、素材，以及开场片、江畔夜景的编码、分辨率、帧率和时长。单文件中的三部影片逐字节比对原件，开场片另核查 AAC 音轨与画面对齐。只跑这些检查时，Python 只需安装 pytest。
- [原版互动清单](acceptance/audience-original.json)来自用户提供的「看台竞技场-最终版.zip」中的 `dist/`。检查逐条比较原版热梗、语音名称与音频摘要、造型选项、导入语音槽、投掷物、回看编号与队徽。可以增添内容。请保留这份独立基准，避免用改版后的资源覆盖它。
- JavaScript 检查需要本机临时端口。完整验收建议使用 Node.js 24 或更新版本。默认跳过需要真实系统钥匙串的可选用例。房间与音频测试使用临时数据。
- 早期版本的 27 个 `tests/test_*.py` 保留了当时的页面选择器和测试场景。可按文件名查看或单独执行。当期浏览器验收入口为 `tools/check-product.py`，其中还会运行全部 `*.test.mjs`。

## 用交付文件跑浏览器验收

以下命令使用 macOS、Chrome、Playwright 和系统 Swift 工具。用 `ditto` 保留 Mac 应用和启动脚本的权限。把完整验收报告放在工程与解压目录之外。

```sh
mkdir -p build/拆包
ditto -x -k "../看台-观赛成品.zip" build/拆包
ditto -x -k "build/拆包/看台-观赛成品/看台-联机版.zip" build/拆包
PLAYWRIGHT_CHANNEL=chrome .venv/bin/python -B tools/check-product.py build/拆包 --output ../看台验收
```

每次开始时，脚本先逐文件核对工程、单文件、Mac 资源、联机压缩包与展开目录。除测试代码和 JavaScript 单元测试外，页面和运行时都来自解压后的成品。查看 `../看台验收/run.json`，各组同名日志和目录保留细节。测试会创建本机临时服务与独立的浏览器上下文，请保持电脑唤醒。

只回归看台互动和直播时可执行以下命令。

```sh
PLAYWRIGHT_CHANNEL=chrome .venv/bin/python -B tools/check-product.py build/拆包 \
  --output build/互动复测 --only opening reel live-desk classics stand-reactions legacy keyboard social
```

| 检查组 | 内容 |
| --- | --- |
| `node launcher mac guide` | 单元测试、启动服务、Mac 内置运行时、导览及媒体 |
| `opening` | 桌面、竖屏、横屏、低动态与无 WebGL，含同屏拉镜、开声、外部暂停、断片重试、换片、好友链接和进厅前的网络边界 |
| `reel` | 联机与单文件轮播、1080p 本地解码、赛程过期、官方预告撤回、切台入座、断网恢复与本地偏好 |
| `live-desk classics live-window` | 平台输入、切台、投屏退回、经典回看、HLS 直播窗口 |
| `legacy` | 用旧版格式保存动作顺序、最近热梗和本地测试音。重开页面后逐字节核对自定义语音，验证重排、移除、移除后重开、恢复默认和触屏按钮 |
| `stand-reactions social fans` | 搞怪、第一人称动作、快捷语音、导入与重播、同房消息、好友、观众 |
| `pairing vip same-file reconnect persistence` | 邀请、同片同步、重连、座位与本机记忆 |
| `dimming chairs lobby-fit keyboard` | 暗场、选座、窄屏遮挡、键盘焦点与快捷操作 |
| `long-film mobile flat captions broadcast` | 长片时码、手机、平面观看、字幕和房间投屏 |
| `intermission` | 进出中场休闲、三项活动与返回原座 |
| `webkit projection cameras` | Mac WebKit、屏幕投影与不同尺寸的看台视线 |

跨平台包可加 `--web-only`，跳过 Mac 原生检查。`long-film` 在 Mac 上用 `tests/watch-browser/LongFixture.swift` 生成 90 分钟时码素材。可加 `--movie 路径` 复用已有测试片。该项验证定位、续播和同步。

单文件的续播和偏好测试使用独立的临时 Chrome 用户目录。先刷新文件，再完全关闭 Chrome，重开同一路径并核对上次的轮播模式、厅型、座位、书签和进度。测试完自动清理临时目录。无痕窗口与禁用存储的检查单独验证页面可用性。关于本地文件存储的浏览器差异，参见 [MDN localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)。

快速复测赛程和播放逻辑时，在工程根目录执行 `node --test tests/reel*.test.mjs`。其中[预告匹配](reel-editor.test.mjs)验证同队连续交手和不同写法的日期，[开赛切换](reel-kickoff.test.mjs)把「下一段」放在开赛后 40 毫秒、下一次计时器刷新之前，并检查撤片、换片和自选直播。

轮播检查用可控的赛程和播放器页面独立验证自动插播，不访问真实平台。其他观赛检查通过 `tests/viewer_offline.py` 或对应的原生检查脚本预选本地混剪，以便独立检测意外外联。片单的编号、来源账号与公开分辨率可以按[节目来源](../tools/reel/节目来源.md)复核。

直播检查使用本机生成的播放流和可控的官方播放器响应。投屏、语音和剪贴板使用隔离的测试输入。实测平台登录、外网线路、硬件麦克风或真实手机同网扫码需要对应的设备和账号。报告内的测试房间链接仅供诊断，分享报告时请移除本机路径、房号及凭据。

### 单文件的快捷语音恢复

在同一个标签页里立即重开本地文件时，部分临时配置下的浏览器会在页面初始化之前返回空的本机记录。离线加载器会在离页时短暂接续动作顺序、最近热梗和四个自定义语音槽。下一页一次性读取并清理，只在同一路径、30 秒内、整组记录为空时回填。窗口内已有记录始终优先。

以下补充检查使用独立的临时配置和合成音，模拟浏览器返回空记录，验证正常恢复、过期、格式错误、新设置优先、主动清空和打开另一份文件这六种情况。可将 `STAND_SINGLE` 指向解压后的 `看台.html`。

```sh
PLAYWRIGHT_CHANNEL=chrome STAND_ARTIFACTS="$PWD/build/语音恢复" \
  .venv/bin/python -B tests/watch-browser/reload-clips.py
```

## 半小时同看

全套验收加 `--endurance` 会另开一间有房主和两位访客的测试房，实际播放 1800 秒。单独验证 Mac 应用自带的服务与 Node.js 可用以下命令。

```sh
APP="$PWD/build/拆包/看台-观赛成品/看台.app/Contents"
PATH="$APP/Helpers:/usr/bin:/bin:/usr/sbin:/sbin" STAND_ROOT="$APP/Resources/Service" \
  PLAYWRIGHT_CHANNEL=chrome .venv/bin/python -B tests/stand-endurance.py \
  --seconds 1800 --output build/长测
```

查看 `stand-endurance.json` 中的播放帧、互动、离场与资源释放。调试时可以用 `--seconds 40 --sample 5 --activity 15` 缩短流程。

## 验证 Blender 导出

```sh
.venv/bin/python -B blender/sync.py --check
.venv/bin/python -B blender/sync.py "blender/看台素材库/看台模型库.blend" --check
.venv/bin/python -B blender/check_sync.py
```

前两条检查模型和单文件是否一致。第三条在临时副本里改变座椅和服装网格、材质，核对备份、导出结果、配件优先级及错误工程保护。使用 Blender 桌面版的执行方式见[建模说明](../blender/README.md)。

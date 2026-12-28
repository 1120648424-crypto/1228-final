# 看台 · 内置回放制作

这个工具只在制作 22 秒内置回放时使用。正常观赛和直播无需安装录制工具。工作目录为包含 `dist/` 和 `tools/` 的工程根目录，独立源包也保持这一结构。成片和中间素材写到新建的输出目录，工具不会覆盖站点中的影片。

## 抽查六个机位片段

准备 Python 3.10 或更新版本、Playwright 和支持 WebGL 2 的桌面 Google Chrome。测试使用 Python 3.13 和 Playwright 1.66.1。已有依赖时可以直接离线运行。需要安装 Playwright 时，在自己的 Python 环境运行 `python3 -m pip install playwright==1.66.1`。

```sh
python3 -B tools/station/record.py --sample 12 --output build/reel-check
```

默认使用本工程内的制作模块和 Blender 网格。脚本只启动一个隔离、断网的 Chrome 进程，按顺序拍摄扣篮、二过一进球和后撤三分，每次得分拍主镜头和第二机位。每 12 帧保留一张 JPEG，共 74 张，六个目录里的 `log.json` 和 `sounds.json` 记录完整的状态与音效。抽查结束时会核对六次得分和音效。需要重跑时请换一个未使用的输出目录。

指定 `--shots fb` 可只检查足球两个机位。要审看创作者旧工程同一场比赛的运动模型，可明确传入 `--sports "/本地路径/看台竞技场-发行工程"`，该目录需包含与制作版本兼容的 `dist/`。此选项不读取旧产品首页。

## 完整重录和编码

以下命令适用于安装了 Apple Command Line Tools 的 macOS。录制和音轨装配使用 Python。最后两步使用工程自带的 Swift 编解码工具和系统 AVFoundation。

```sh
python3 -B tools/station/record.py --output build/reel
python3 -B tools/station/assemble.py build/reel
tools/video/build.sh "$PWD/build/reel/arena-movie"
build/reel/arena-movie encode build/reel/frames.txt build/reel/replay.mp4 --size 1280x720 --bitrate 2850000 --audio build/reel/effects.wav
build/reel/arena-movie verify build/reel/replay.mp4 --list build/reel/frames.txt --size 1280x720 --frames 660 --require-audio
```

完整录制写入 858 帧，装配时保留 660 帧，输出 1280 × 720、30 fps、22 秒。装配器按比赛事件在各机位的原始时间混合单声道音效，生成 48 kHz、16 位 PCM 音轨。验收项包括画面顺序、H.264、AAC 音轨和非零采样。只有完整录制可以装配，抽查目录缺少的帧会触发检查错误。

## 制作来源

按键、时钟和比赛音效采集沿用创作者自有的《看台竞技场》`tools/movie/capture.py`、`tests/manual/local_browser.py`，模块装配取自 `tools/arena_build.py` 和 `tools/boot.js`。本目录 `court/` 仅保留原比赛录制需要的 23 个独立模块。其余依赖直接读取当前工程的 `dist/`，包括 Three.js、运动场和球员的 Blender 网格。Three.js 授权见 `dist/vendor/three-LICENSE`。使用原比赛程序触发的 Web Audio 短音效，无音乐、系统录音或麦克风输入。

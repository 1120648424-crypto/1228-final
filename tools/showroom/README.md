# 拍摄看台实机画面

[36 秒实机演示](media/看台实机.mp4)　[电脑开场](media/entry.jpg)　[手机开场](media/mobile-entry.jpg)　[互动按键卡](keys.html)

[拍摄脚本](tour.py)通过本机服务打开观赛厅，另外两个浏览器会话按邀请进入同一个房间。选台、镜头、座位、球迷和互动在页面中实际运行，时间线逐帧推进。开场和大屏使用工程自带的影片。声音由 [score.py](score.py) 从[开场混音](../reel/Stands.m4a)重新剪辑，不采集麦克风或房间通话。

| 时间 | 画面 |
| --- | --- |
| 0 至 3 秒 | 检票、镜头拉回观赛厅 |
| 3 至 9.68 秒 | 选择直播平台、查看选台和投屏 |
| 9.68 至 15.23 秒 | 从过道进入座位 |
| 15.23 至 20.26 秒 | 和朋友坐在同一排 |
| 20.26 至 25.64 秒 | 搞怪、发快捷语音、欢呼 |
| 25.64 至 30.77 秒 | 暗场观赛 |
| 30.77 至 36 秒 | 留下纪念票，回到大厅 |

## 生成演示

在 macOS 上准备好 Xcode 命令行工具、Chrome、Node.js 和[工程 Python 环境](../../README.md)。以下命令从工程根目录运行。`tools/video/build.sh` 接受绝对输出路径。首次试拍可给 `tour.py` 加 `--stride 15` 生成分镜，完整编码时去掉这个选项并改用新的输出目录。

```sh
(
  set -eu
  mkdir -p build
  work=$(mktemp -d "$PWD/build/show.XXXXXXXX")
  export STAND_ARTIFACTS="$work/qa"
  export PLAYWRIGHT_CHANNEL=chrome
  py="$PWD/.venv/bin/python"
  "$py" -B tools/showroom/photos.py "$work/photos"
  "$py" -B tools/showroom/tour.py "$work/take"
  "$py" -B tools/showroom/score.py "$work/tour.wav"
  bash tools/video/build.sh "$work/movie"
  "$work/movie" encode "$work/take/frames.txt" "$work/看台实机.mp4" \
    --size 1920x1080 --bitrate 8560000 --audio "$work/tour.wav"
  "$work/movie" verify "$work/看台实机.mp4" --frames 1080 --size 1920x1080 \
    --require-audio --list "$work/take/frames.txt"
  printf '成片与核对材料 %s\n' "$work"
)
```

生成的 `take/details.json` 记录时间点与界面状态。逐帧检查通过后，核对屏幕中的频道、虚拟观众和字幕，确认无个人信息，再把成片与需要更新的图片放入 `media/`。仅更新入口和布景时，可给 `photos.py` 加 `--lobby-only`。导览页的章节按钮位于 [start.html](start.html)，时间使用秒数。

## 验证导览

在[重建成品](../../README.md)后对导览运行 [check.py](check.py)。它会在六种窗口尺寸下检查本地链接、演示画质与声音、章节、图集和「进场选台」。建议用 [整包检查](../../tests/README.md) 的 `--only guide opening` 一起验证导览与实际入口。

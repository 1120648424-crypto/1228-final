# 江畔夜景

在大厅片单选「江畔夜景」，即可循环播放原版城市待机片。这个目录保留原来的 `welcome` 名称，生成器现在输出 `river.mp4` 和 `river.jpg`。大厅的 `welcome.mp4` 和 `welcome.jpg` 由[实拍混剪工具](../reel/README.md)生成。

## 预览与成片

在装有 Xcode 命令行工具的 Mac 上，从工程根目录运行。请使用新的输出目录。脚本遇到同名成片或预览图会停止。

```bash
bash tools/welcome/build.sh "$PWD/build/江畔预览" --preview
bash tools/welcome/build.sh "$PWD/build/江畔成片"
```

第一条命令生成首帧 `preview.png` 和第 75 帧 `quarter.png`。第二条生成 1280 × 720、30 帧/秒、10 秒的无声 H.264 视频 `river.mp4`，从解码后的首帧生成海报 `river.jpg`。确认效果后，将这两个文件一起替换到 `dist/assets/`，按[工程说明](../../README.md)重建单文件和发行包。

## 调整画面

- `Bridge.hpp` 的 `typography` 控制标题、字距和提示文字。广播图标在 `River.hpp` 的 `lettering` 中。
- `Twilight.hpp` 控制云层、山脊和日落位置。`City.hpp` 控制塔楼、天际线和临江灯光。
- `River.hpp` 的波浪、车灯和星点共享一个周期。调整速度时请用整周期倍数，以保持首尾连续。

渲染只依赖本机系统框架和字体。脚本临时生成 300 张 PNG，额外渲染第 300 帧与第 0 帧对照。`Loop.swift` 与相邻 `tools/video/` 的代码负责读取、编码和校验。编码后逐帧检查时间戳、画面误差、音轨和循环接缝，退出时清理临时文件。

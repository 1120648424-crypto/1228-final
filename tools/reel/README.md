# 看台开场片

[直接播放开场片](../../dist/assets/welcome.mp4)　[声音母带](Stands.m4a)　[打开纸屑工程](foil/Grandstand-Foil.blend)　[素材与署名](素材来源.md)

开场从举起双手的观众背后看向球场。扣篮、射门和选手摘下耳机的动作接上鼓点，最后回到同一排观众。首尾共用一个连续镜头，片尾的 12 帧接着片头的 33 帧，金色纸屑沿同一条轨迹落下。

默认静音循环。点喇叭听配乐、欢呼和动作声，点票根或按回车就能进厅。进场时镜头拉回座位，声音淡出。想重看可在「更多」中选「重看开场」。勾选系统的减弱动态效果后，开场等待观众主动播放。

| 时间 | 画面与用途 |
| --- | --- |
| 0 至 2.5 秒 | 观众、扣篮、射门，组成开场 |
| 2.5 至 8 秒 | 耳机、键鼠、队友欢呼，供电竞预告使用 |
| 8 至 16 秒 | 落日下的球场、运球突破和扣篮，供篮球预告使用 |
| 16 至 24 秒 | 夜场、扑救、倒钩、破门与欢呼，供足球预告使用 |

全片 28 个镜头，使用 7 条 4K 和 14 条全高清原片。观众与球场由两个实拍镜头合成。素材中的人物和球场不代表某场指定比赛。线上 NBA、足球、电竞集锦以及赛事方发布的预告片通过原站播放器提供，片单和复核方法见[节目来源](节目来源.md)。

## 可编辑素材

- [镜头表](shots.json)记录取帧、变速、焦点、景别和色调。[剪辑程序](Cut.swift)按三段各 192 帧的时间线合成，预告入点另见[轮播时间点](../../dist/reel-programme.mjs)。
- [观众轮廓](Crowd.json)记录头部、双臂和衣服轮廓。[合成程序](Crowd.swift)将观众放在球场灯光前，单独处理边缘和挥手时的运动模糊。
- [纸屑脚本](foil/foil.py)在 Blender 中创建近、中、远三层共 676 片纸屑。工程已烘焙物体变换，打开后可以单独改镜头、灯光、材质和轨迹。保留 1 至 45 帧、透明 RGBA 及四位数帧名。
- [Stands.m4a](Stands.m4a)是 24 秒的原创立体声混音，包含配乐、观众与现场效果。封装时保留 AAC 有效音频区间，避免音画错位。36 秒实机演示的声音也由这份混音编排，见[演示制作方法](../showroom/README.md)。

## 重建开场片

[清单](footage.json)记录每条原片的来源页、尺寸和 SHA-256。按清单在素材页选择对应清晰度，保留原文件，按编号命名，例如 `37639711.mp4`。将 21 条原片放在工程旁的「看台原片」目录。工程包只含加工后的成片、制作文件与署名。使用时分别查阅 [Mixkit 许可](https://mixkit.co/license/modal/videoFree/)、[Mixkit 条款](https://mixkit.co/terms/) 和 [Pexels 许可](https://www.pexels.com/license/)。

在已安装 Blender 5.3、Python 3 和 Xcode 命令行工具的 Mac 上，从工程根目录运行。若 Blender 位于系统应用程序目录，将下方路径改为 `/Applications/Blender.app/Contents/MacOS/Blender`。

```sh
(
  set -eu
  src="$PWD/../看台原片"
  blender="$HOME/Applications/Blender.app/Contents/MacOS/Blender"
  python3 -B - "$src" <<'PY'
from pathlib import Path
import hashlib, json, sys

folder = Path(sys.argv[1])
clips = json.loads(Path("tools/reel/footage.json").read_text(encoding="utf-8"))["clips"]
for clip in clips:
    path = folder / (clip["id"] + ".mp4")
    if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != clip["sha256"]:
        raise SystemExit(f"请核对原片 {path}")
print(f"已核对 {len(clips)} 条原片")
PY
  mkdir -p build
  work=$(mktemp -d "$PWD/build/reel.XXXXXXXX")
  "$blender" --background --factory-startup --offline-mode --disable-autoexec --threads 4 \
    --python-exit-code 31 --python tools/reel/foil/foil.py -- --out "$work/foil" --render
  xcrun --sdk macosx swiftc -O -suppress-warnings tools/reel/Crowd.swift -o "$work/crowd-tool"
  "$work/crowd-tool" "$src" tools/reel/Crowd.json "$work/crowd"
  xcrun --sdk macosx swiftc -O -suppress-warnings tools/reel/Cut.swift -o "$work/cut"
  "$work/cut" "$src" "$work/film" tools/reel "$work/foil/frames" "$work/crowd"
  /bin/bash tools/video/build.sh "$work/movie"
  "$work/movie" verify "$work/film/welcome.mp4" --opening
  printf '成片目录 %s\n' "$work/film"
)
```

单独检查现有开场片可运行以下命令。

```sh
mkdir -p build
/bin/bash tools/video/build.sh "$PWD/build/movie"
build/movie verify dist/assets/welcome.mp4 --opening
```

片头和片尾共用一段运动。封装时保留 AAC 母带的压缩数据，用音频编辑列表和 [Apple 的采样分组标记](https://developer.apple.com/documentation/quicktime-file-format/using_track_structures_to_represent_encode_delay_explictly) 共同声明编码延迟。校验工具会解码 576 帧画面，核对时间戳，并要求左右两个声道各有 1,152,000 个采样且都有声音。母带的 2,112 个预卷采样和 960 个尾部填充采样都在播放区间之外。

成片为 1920 × 1080、24 帧/秒的 H.264 视频和 48 kHz 双声道 AAC 音轨。海报取自解码后的第一帧。若在 Blender 中修改过纸屑工程，可将上面生成纸屑的命令换成 `"$blender" -b "修改后的工程.blend" --offline-mode --disable-autoexec -o "$work/foil/frames/####" -F PNG -a`，保留工程原有的透明通道。

## 更新大厅

试看首尾循环、手机竖屏和三个预告入点，再把 `film` 目录下的 `welcome.mp4`、`welcome.jpg` 一起替换到 `dist/assets/`。按[工程说明](../../README.md)重建单文件与发行包，按[复测方法](../../tests/README.md)检查 `opening`、`reel` 和 `webkit`。

[江畔夜景](../welcome/README.md)使用 `river.mp4` 和 `river.jpg`，入座后的「试看回放」使用 `arena.mp4` 和 `poster.jpg`，两组文件独立保留。

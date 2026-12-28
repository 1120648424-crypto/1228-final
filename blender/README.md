# 看台 · Blender 工作台

**想改网页里的看台，先打开 [看台模型库.blend](看台素材库/看台模型库.blend)**，另存为项目根目录下的 `我的看台.blend`。在右上角切到场景 **90 · 建模库**，可以一起编辑 47 组基础模型和 5 组放映厅配件。[查看 52 组模型索引](放映厅模型索引.png)

**想布光、换银幕画面或出图，打开 [看台放映厅.blend](看台放映厅/看台放映厅.blend)**。这份展示工程包含 16 座中央厅和 6 座好友厅，模型均为本地副本。[镜头和编辑说明](看台放映厅/README.md)列出了各座位对应的帧号。

![16 座中央放映厅](看台放映厅/看台放映厅.png)

[6 座好友厅](看台放映厅/好友放映厅.png)　[D05 入座](看台放映厅/D05入座.png)　[座椅细节](看台放映厅/座椅细节.png)　[陪看阿橙](看台放映厅/陪看阿橙.png)

## 按用途选工程

| 工程 | 内容 | 网页回写方式 |
|---|---|---|
| [统一模型库](看台素材库/看台模型库.blend) | 52 组，含场景 80、90 | 传入另存副本的路径，五个分类一起更新 |
| [基础工程](看台竞技场.blend) | 47 组，另含场景 01–21 | 四个基础分类与独立配件工程合并 |
| [放映厅配件](stand-interior.blend) | 5 组，含近景和远景座椅、弧顶灯肋、线阵音箱、嵌槽灯带 | 用 `--interior` 指定另存副本，优先使用这五组配件 |
| [放映厅展示](看台放映厅/看台放映厅.blend) | 双厅、观众姿势、摄影机、灯光与织物 | 修改用于这份 Blender 展示稿 |

## 在其他工程复用模型

在「编辑 → 偏好设置 → 文件路径 → 资产库」添加 `看台素材库` 文件夹。将一个窗口切换到「资产浏览器」，选择「看台竞技场」。可按「01 观赛厅」「02 竞技场」「03 人物与训练」「04 球迷广场」「05 放映厅配件」筛选。每组都有中文标签和 192 × 192 的预览，直接拖入目标场景即可。移动素材库时保留同目录的 `blender_assets.cats.txt` 并更新文件夹位置。

在新工程中拖入的是模型实例。要把自己的造型带回网页，请在统一库副本的场景 90 中，把新网格放进相应的资产集合，并沿用该组原有的定位父级。场景 80 的缩略图方便找模型，陈列比例与实机不同。

## 把改动带回网页

1. 在场景 90 的大纲视图中展开对应集合，选中内部网格，按数字键盘小数点聚焦。要更换厅内座椅，请在「05 放映厅配件」同步编辑 `standSeat` 和 `standSeatLOD`，网页会按距离切换。基础分类里的 `clubSeat` 和 `clubSeatLOD` 保留供其他工程复用。
2. 保留集合的 `asset_name`、`suite`、场景的 `asset_order_*` 清单与定位空物体。若使用独立配件工程，则保留五个集合的原名和带 `stand_anchor` 的定位空物体。导出时定位父级的陈列位移和旋转会归零。
3. 保存副本。在项目根目录运行下方与自己工程对应的一条命令。新版网页模型写入 `dist/blender/`，单文件同步写入根目录的 `看台.html`。刷新页面或重新打开单文件即可查看。

在 Mac 上，直接双击 [导出到游戏.command](导出到游戏.command) 会读取默认的 `看台竞技场.blend` 与 `stand-interior.blend`。启动器优先使用项目 `.venv` 中带 bpy 的 Python，也支持安装在「应用程序」中的 Blender。另存副本时这样指定路径。

```sh
# 直接使用统一库中的全部 52 组
zsh blender/导出到游戏.command "我的看台.blend"

# 只改过独立配件，沿用默认基础工程
zsh blender/导出到游戏.command --interior "我的配件.blend"

# 指定一份统一库或基础工程，再用独立配件替换其中的放映厅配件
zsh blender/导出到游戏.command "我的看台.blend" --interior "我的配件.blend"
```

在装有 bpy 的 Python 环境中，直接运行 `python -B blender/sync.py "我的看台.blend"` 即可，参数与 Mac 启动器相同。需要先查看差异时在命令末尾加 `--check`。有差异时会列出待更新的文件并返回非零状态，保留现有文件。正式导出会先在临时目录生成全部结果，替换前将变更涉及的原文件备份至 `blender/回写备份/日期-时间/`。按相对路径拷回即可恢复。

### 造型和配色

- **固定漆色**　复制一份材质，给对应网格使用。将材质自定义属性 `slot` 清空，调整原理化 BSDF 未连接纹理的「基础色」。空材质槽默认白色。网页使用模型网格、法线和颜色，灯光、纹理与粗糙度由网页着色器控制。
- **随主题变色**　保留 `cloth`、`shell`、`metal`、`accent` 等色槽，厅内会按当前主题配色。以 `glow` 开头的色槽用于灯带和发光件。
- **角色**　阿橙的头、眼睛、嘴、外套、前爪、脚和尾巴分别建模。请保留各部件局部原点，网页动作沿用这些转轴。厅内应援观众的眼睛、眉毛和手掌来自模型库，躯干、服装、肤色和姿势由网页组合。
- **尺寸**　座面高度为 0.46 米。变更外轮廓时请核对 `dist/venue-layout.mjs` 的碰撞边界和座位视线。每组上限为 65,535 个导出顶点和 256 个色槽。

## 基础工程的场景

用 Blender 打开 [看台竞技场.blend](看台竞技场.blend)，默认显示 16 席电竞观赛厅。按数字键盘 0 在相机和自由视角间切换，按 F12 使用 Cycles 渲染。工程包含 60 张打包贴图，移动文件后仍可直接查看场景。工程按 Blender 5.3.1 制作和复核。

[查看基础工程观赛厅](观赛厅.png)　[查看 47 组基础模型](资产索引.png)

| 场景号 | 内容 | 使用方法 |
|---|---|---|
| 01–06 | 电竞、篮球、足球观赛厅，各有 16 席和 6 席 | 调整镜头、检查座位、通道尺寸和灯光 |
| 07–08 | 2v2 篮球与 3v3 足球 | 查看球场、开局人物、球具及四面看台 |
| 09–11 | 八角笼、投篮、点球 | 对照站位、道具和镜头 |
| 12–21 | 广场地图与九个室内场景 | 查看家具、展台、陈列和合影构图 |
| 80 | 资产索引 | 按编号、缩略图和英文名查找 47 组可复用模型 |
| 90 | 建模库 | 在真实局部坐标中修改网格和材质，然后导出游戏模型 |

01–21 保留游戏中一个时刻的静态构图，可继续在 Blender 修改相机、布景与灯光。直播画面由本地片头占位。运行时的动作、联机状态、碰撞和标牌由 `dist/` 的代码驱动。基础工程和统一库的导出器只读取场景 90 下的资产集合。

## 直接用桌面版检查导出

在 Mac 安装了 Blender 桌面版的情况下，可以直接校验统一库能否同步回网页。第二条命令在临时目录编辑人物、座椅和材质，核对导出、备份和异常输入，原工程保持原样。示例使用个人应用程序目录，系统级安装可改用 `/Applications/Blender.app`。

```sh
zsh blender/导出到游戏.command "blender/看台素材库/看台模型库.blend" --check
~/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --offline-mode --disable-autoexec --python-exit-code 1 --python blender/check_sync.py
```

## 从源码重建

游戏已附带生成结果。只有开发或批量重建时需要安装下面的工具。在项目根目录使用 Python 3.13 和独立虚拟环境。本机已配置的解释器也可以直接运行这些命令。

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install -r blender/requirements.txt
.venv/bin/python blender/sync.py --check
.venv/bin/python blender/check_sync.py
```

`check_sync.py` 在临时项目中验证两种来源、编辑网格与配色、单文件同步、备份及异常提示。所有测试副本在结束后自动清理。

要从两份分立工程重建供其他项目拖入的统一素材库，运行 `.venv/bin/python blender/library.py`。默认新建 `build/看台素材库/` 并在空白工程验证 52 个集合和预览。可指定新目录及两份另存的工程。

```sh
.venv/bin/python blender/library.py build/改版模型 --source "我的基础工程.blend" --interior "我的配件.blend"
```

以下第一组将统一模型库导出到独立目录，并检查原基础工程。第二组从参数脚本重新建立模型。重建会采用脚本定义的形状和配色，如有手工改动，请先保留修改后的工程。

```sh
.venv/bin/python blender/forge.py --blend blender/看台素材库/看台模型库.blend --out build/meshes
.venv/bin/python blender/check_studio.py blender/看台竞技场.blend --render build/render --width 1280 --samples 12
```

```sh
.venv/bin/python blender/forge.py
.venv/bin/python blender/stand-interior.py --from-blend blender/stand-interior.blend
python3 tools/build-offline.py
.venv/bin/python blender/capture.py build/frames
.venv/bin/python blender/studio.py build/frames build/重建.blend
```

`forge.py` 后面可单独指定 `hall`、`sports`、`characters` 或 `plaza`，读取统一库时还可选 `stand-interior`。不带 `--out` 时写入 `dist/blender/`。只改了网页逻辑或样式时，单独运行 `python3 tools/build-offline.py` 即可同步单机文件。

`capture.py` 用临时本机静态服务器调用游戏自身的场景函数，默认使用已安装的 Chrome。也可安装 Playwright Chromium 后添加 `--channel chromium`。它导出相机、实例、展开后的姿态、顶点颜色、贴图和透光区域，禁止页面访问外部服务。静态构图里的近端笼网保留为可编辑对象，渲染时对主镜头隐藏。球场看台保留所有分区，方便重新取景。

## 文件对应

| 来源 | 网页模块 | 数量 |
|---|---|---:|
| `stand-interior.py` | `dist/blender/stand-interior.mjs` | 5 |
| `hall.py` | `dist/blender/hall.mjs` | 7 |
| `sports.py` | `dist/blender/sports.mjs` | 8 |
| `characters.py` | `dist/blender/characters.mjs` | 20 |
| `plaza.py` | `dist/blender/plaza.mjs` | 12 |

`forge.py` 计算修改器结果、三角面和分裂法线。每个导出顶点用 10 字节存储位置、法线和色槽，再配合 16 位索引。`dist/blender-kit.js` 在首次使用时解码，换色时复用位置、法线和索引。网页坐标为 Y 向上，工程坐标为 Z 向上，转换由导出器处理。

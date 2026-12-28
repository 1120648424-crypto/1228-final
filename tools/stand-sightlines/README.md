# 观赛厅视线复测

在工程根目录使用 Python 3.10 以上、Playwright 和本机 Chrome。使用已配置好 Playwright 的 Python 环境运行下列命令，若使用已安装的 Playwright Chromium，可加 `--channel chromium`。

```sh
python3 -B tools/stand-sightlines/check.py --output /tmp/stand-sightlines
python3 -B tools/stand-sightlines/check.py --viewport 320x980 --viewport 280x1024 --output /tmp/stand-narrow
node --test tests/stand-interior.test.mjs
```

脚本从工程内的 `dist/` 加载真实 `initScene` 和静帧 `assets/poster.jpg`。隔离浏览器从本地文件加载页面，拦截外部请求，无需启动服务。默认保存 72 张首页、入口和首尾座位截图，另存异常机位和完整的 `report.json`。文件名带 `-third` 表示肩后视角。可用 `--shots all` 保存全部机位，或用 `--shots none` 只写报告。单主题复测可加 `--theme esports`、`--theme football` 或 `--theme basketball`。

- 默认视口 1440×900 与 390×844，覆盖三主题、6 人与 16 人厅。每个座位依次切换第一人称和肩后视角，各 132 个机位，加上 24 个首页、入口机位，共 288 个。场景观众开启，视口缩放系数为 1，开启减少动态效果。`--viewport` 可多次传入，覆盖默认尺寸。
- 检查巨幕四角的真实像素边距，负值表示出画。在边缘内收约 1% 的范围投影 65×37 个采样点，从 WebGL 读取透明度，超过 34/255 计为遮挡。小画幅中，横跨巨幕与边框的像素包含抗锯齿混色，测量时按投影边界向内移一个像素，数量记为 `borderAdjusted`。同步核对 CSS 媒体与开孔位置，记录静止后四帧新增绘制次数。
- 对每个机位的合成截图再检查巨幕区域 33×19 个像素的亮度，识别黑场。阈值针对内置海报。报告记录眼位、视场角、四角、最小边距和亮度。异常时脚本以非零状态退出。
- 报告中的调用次数和三角形为当前 WebGL 场景单帧统计。测试覆盖三维观赛区域与静帧展示，应用菜单、真实视频源和物理手机的帧率需另外验证。
- Node 测试校验 Blender 模型与座椅尺寸，并向巨幕四角、四边中点和中心投射几何射线，独立检查顶灯、标牌和椅背等实体的间距。

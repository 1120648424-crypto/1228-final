# 内置 Mac 运行组件

为使新电脑直接开房，Mac 应用随附签名的 Node.js v26.15.1（Apple 芯片）。只分发可执行文件与其完整许可。来源为 Playwright 1.66.1 的 macOS arm64 wheel 下 `playwright/driver`。两份原文件与该 wheel 的 RECORD 摘要吻合。ZIP 由本工程的 `node_runtime.py` 从这两个文件生成。

| 文件 | SHA-256 |
| --- | --- |
| node | `7bc30ef77e903a8c55b5a37593066215598f18069d0f054d4b90db5011749470` |
| LICENSE | `1566d3e45ef9276ddbf693d9eb7e4fa60d25261c13f9feebb800158294d88cc8` |

程序的原始 Developer ID 为 Node.js Foundation（HX7739G8FX）。构建时严格验证 Apple 签名和这两份原始摘要，保留原签名，把两个文件分别放入应用的 `Contents/Helpers/node` 与 `Contents/Resources/Node-LICENSE.txt`。外层「看台」应用采用本机签名。

常规构建直接使用随附的 ZIP。需要从同一版已安装的驱动重新生成时，使用下列命令，输出一个新文件。

```sh
python3 -B tools/stand-mac/node_runtime.py /path/to/playwright/driver --output build/组件复核.zip
```

若升级组件，应同时复核新版来源、签名、版本、两个文件摘要和完整许可，同步更新构建脚本与文档，重新跑 Mac 应用和本机浏览器测试。

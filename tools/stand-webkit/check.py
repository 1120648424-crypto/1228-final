"""Run the standalone build and the local-only server in private macOS WebKit views."""
import argparse
from contextlib import contextmanager
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import runpy
import select
import shutil
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SERVICE = Path(os.environ.get('STAND_ROOT', ROOT)).resolve()
local_server_args = runpy.run_path(str(HERE.parent / 'node-flags.py'))['local_server_args']


def environment(temp, mode):
    home = temp / (mode + "-home")
    home.mkdir(exist_ok=True)
    return dict(HOME=str(home), CFFIXED_USER_HOME=str(home), TMPDIR=str(temp) + "/",
                CLANG_MODULE_CACHE_PATH=str(temp / "cache"), NO_PROXY="127.0.0.1,localhost",
                PATH="/usr/bin:/bin:/usr/sbin:/sbin", LANG="en_US.UTF-8")


def build(temp):
    env = environment(temp, "build")
    if os.environ.get("STAND_SINGLE"):
        shutil.copyfile(os.environ["STAND_SINGLE"], temp / "Stand.html")
    else:
        subprocess.run([sys.executable, "-B", ROOT / "tools/build-offline.py", "--output", temp / "Stand.html"],
                       env=env, cwd=ROOT, check=True, timeout=90)
    target = temp / "StandTest.app/Contents"
    exe = target / "MacOS/StandTest"
    exe.parent.mkdir(parents=True)
    (target / "Resources").mkdir()
    (temp / "cache").mkdir()
    plist = dict(CFBundleName="StandTest", CFBundleExecutable=exe.name, CFBundlePackageType="APPL",
                 CFBundleIdentifier="local.grandstand.webkit-test", LSUIElement=True,
                 NSAppTransportSecurity=dict(NSAllowsLocalNetworking=True))
    (target / "Info.plist").write_bytes(plistlib.dumps(plist))
    shutil.copyfile(HERE / "inspect.js", temp / "inspect.js")
    subprocess.run(["/usr/bin/xcrun", "--sdk", "macosx", "swiftc", "-parse-as-library", "-swift-version", "5",
                    "-target", platform.machine()+"-apple-macosx14.0", "-module-cache-path", temp / "cache",
                    HERE / "Audit.swift", "-framework", "WebKit", "-framework", "AppKit", "-o", exe],
                   env=env, cwd=temp, check=True, timeout=150)
    return exe


@contextmanager
def loopback(temp):
    env = dict(environment(temp, "local"), HOST="127.0.0.1", PORT="0", STAND_LOCAL="1")
    with subprocess.Popen(local_server_args(env), cwd=SERVICE,
                          env=env, stdout=subprocess.PIPE, stdin=subprocess.DEVNULL) as proc:
        try:
            if not select.select([proc.stdout], [], [], 30)[0]:
                raise TimeoutError("No response from the local server")
            matched = re.fullmatch(r"(?:看台已启动 · 端口 |Arena running on port )([0-9]+)",
                                   proc.stdout.readline(256).decode("utf-8").strip())
            if not matched or not 1024 <= int(matched[1]) <= 65535:
                raise RuntimeError("Invalid loopback port")
            port = int(matched[1])
            check = HTTPConnection("127.0.0.1", port, timeout=4)
            try:
                check.request("GET", "/arena-mode")
                response = check.getresponse()
                if (response.status != 200 or response.getheader("X-Stand-Local") != "1"
                        or response.getheader("X-Stand-Models", "0") != "0"
                        or response.read() != b"shared"):
                    raise RuntimeError("Local-only server did not confirm STAND_LOCAL")
            finally:
                check.close()
            yield port
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()


def run(exe, temp, output, mode, port=0):
    (temp / (mode + "-rules")).mkdir()
    start = time.monotonic()
    with (temp / (mode + ".jsonl")).open("w") as stdout, (output / (mode + ".log")).open("w") as stderr:
        result = subprocess.run([exe, mode, str(port)], cwd=temp, env=environment(temp, mode),
                                stdin=subprocess.DEVNULL, stdout=stdout, stderr=stderr, timeout=130)
    events = [json.loads(line) for line in (temp / (mode + ".jsonl")).read_text().splitlines() if line.startswith("{")]
    files = []
    for shot in sorted(temp.glob(mode + "-*.png")):
        shutil.copyfile(shot, output / shot.name)
        files.append(shot.name)
    passed = bool(result.returncode == 0 and events and events[-1].get("ok"))
    return dict(mode=mode, seconds=round(time.monotonic()-start, 2), passed=passed, captures=files, events=events)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--output", required=True, type=Path)
    args = cli.parse_args()
    if platform.system() != "Darwin":
        cli.error("Requires macOS with Swift and WebKit")
    out = args.output.resolve()
    if out == ROOT or ROOT in out.parents:
        cli.error("Choose a fresh output directory outside the project")
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        cli.error("Use an empty output directory")
    reports = []
    with tempfile.TemporaryDirectory(prefix=".webkit-", dir=out) as scratch:
        temp = Path(scratch)
        exe = build(temp)
        for mode in ["file", "http"]:
            print("Checking", mode, flush=True)
            if mode == "file":
                report = run(exe, temp, out, mode)
            else:
                with loopback(temp) as port:
                    report = run(exe, temp, out, mode, port)
            reports.append(report)
            (out / "report.json").write_text(json.dumps(reports, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
            print(mode, report["seconds"], "s", report["passed"], report["events"][-2:], flush=True)
    return int(not all(r["passed"] for r in reports))


if __name__ == "__main__":
    sys.exit(main())

"""Check the lobby playlist. Only --online or --html contacts Bilibili."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / 'dist' / 'reel-catalog.mjs'
SPORTS = ('basketball', 'football', 'esports')
FIELDS = {'bvid', 'sport', 'author', 'mid', 'title', 'seconds', 'start', 'width', 'height'}
BLOCKED = ('no_share', 'no_background', 'pay', 'ugc_pay', 'ugc_pay_preview', 'arc_pay')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_catalog():
    script = ('import { reelCatalog } from "./dist/reel-catalog.mjs";'
              'process.stdout.write(JSON.stringify(reelCatalog))')
    raw = subprocess.check_output(
        ['node', '--input-type=module', '-e', script], cwd=ROOT, timeout=12)
    return json.loads(raw)


def check_format(rows):
    require(isinstance(rows, list) and len(rows) == 15, '片单应有 15 条')
    seen = set()
    for index, row in enumerate(rows, 1):
        require(isinstance(row, dict) and set(row) == FIELDS, f'第 {index} 条字段不完整')
        bv = row['bvid']
        require(isinstance(bv, str) and re.fullmatch(r'BV[0-9A-Za-z]{10}', bv),
                f'第 {index} 条 BV 号格式错误')
        require(bv not in seen and row['sport'] in SPORTS, f'{bv} 重复或类别错误')
        seen.add(bv)
        for key in ('author', 'title'):
            value = row[key]
            require(isinstance(value, str) and value == value.strip() and
                    1 <= len(value) <= 24 and not re.search(r'[\x00-\x1f<>]', value),
                    f'{bv} {key} 显示文本无效')
        for key in ('mid', 'seconds', 'start', 'width', 'height'):
            require(type(row[key]) is int and 0 <= row[key] < 2**53, f'{bv} {key} 数值错误')
        require(row['mid'] > 0 and row['start'] < row['seconds'], f'{bv} 作者 ID 或起播点无效')
        require((row['width'], row['height']) == (1920, 1080), f'{bv} 非横版 1080p')
    require(Counter(r['sport'] for r in rows) == dict.fromkeys(SPORTS, 5), '每类应有 5 条')


def public_info(bv, html):
    # Fixed HTTPS origin. No redirects, personal curl config, cookies, JS or media.
    url = (f'https://www.bilibili.com/video/{bv}/' if html else
           f'https://api.bilibili.com/x/web-interface/view?bvid={bv}')
    result = subprocess.run(
        ['curl', '--disable', '--proto', '=https', '--fail', '--silent', '--show-error',
         '--compressed', '--max-time', '15', '--max-filesize', '2000000', url],
        capture_output=True, timeout=20)
    require(result.returncode == 0, result.stderr.decode('utf-8', 'replace')[:160] or '请求失败')
    body = result.stdout.decode('utf-8')
    if html:
        marker = re.search(r'window\.__INITIAL_STATE__\s*=\s*', body)
        require(marker, '未提供节目元数据或需要人机验证')
        state, _ = json.JSONDecoder().raw_decode(body, marker.end())
        return state['videoData']
    response = json.loads(body)
    require(response['code'] == 0, f"资料接口返回错误码 {response['code']}")
    return response['data']


def check_info(row, data):
    owner, dimensions, rights = data['owner'], data['dimension'], data['rights']
    require(data['bvid'] == row['bvid'] and data['state'] == 0 and data['videos'] == 1,
            '视频编号、状态或分集数变更')
    require((owner['mid'], owner['name']) == (row['mid'], row['author']), '发布账号变更')
    require(data['duration'] == row['seconds'], '时长变更')
    require((dimensions['width'], dimensions['height'], dimensions['rotate']) ==
            (row['width'], row['height'], 0), '尺寸或方向变更')
    require(rights['autoplay'] == 1, '未标记自动播放')
    for key in BLOCKED:
        require(rights[key] == 0, f'受限标记 {key}')
    for key in ('is_upower_exclusive', 'is_upower_preview', 'is_chargeable_season'):
        require(not data.get(key), f'受限标记 {key}')
    return '禁止转载' if rights['no_reprint'] else '仅引用'


def main():
    parser = argparse.ArgumentParser(description='核对看台背景片单，默认离线。')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--offline', action='store_true', help='仅核对本地格式和类别数量')
    mode.add_argument('--online', action='store_true', help='读取公开节目资料 JSON')
    mode.add_argument('--html', action='store_true', help='读取公开节目页面中的 JSON 元数据')
    args = parser.parse_args()
    rows = read_catalog()
    check_format(rows)
    print('片单格式通过，篮球、足球、电竞各 5 条。')
    if not (args.online or args.html):
        return 0
    failed = 0
    for i, row in enumerate(rows):
        bv = row['bvid']
        if i:
            time.sleep(0.8)
        try:
            flag = check_info(row, public_info(bv, args.html))
            print(bv, row['author'], row['title'], '1080p', flag, flush=True)
        except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError) as error:
            failed += 1
            print(bv, '待复核', error, file=sys.stderr, flush=True)
    print(f'公开资料核对通过 {len(rows) - failed}/{len(rows)} 条。')
    return int(failed > 0)


if __name__ == '__main__':
    sys.exit(main())

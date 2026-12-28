"""从 52 组模型库或 47 组基础工程更新网页模型与看台单文件。
python blender/sync.py [--check] [edited.blend] [--interior hall.blend]
"""
import argparse
from datetime import datetime
import importlib.util
import json
import os
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
sys.path.insert(0,str(HERE))
import forge


def module_keys(path):
    payload=path.read_text(encoding='utf-8').split('export default ',1)[1].rstrip().removesuffix(';')
    return set(json.loads(payload))


def offline_module():
    spec=importlib.util.spec_from_file_location('offline_builder',ROOT/'tools'/'build-offline.py')
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def stage(source,folder,interior=None):
    output=ROOT/'dist'/'blender'
    forge.OUT=folder
    # Only an explicit override should discard edits to the five fittings
    # stored alongside the original four suites in a unified asset library.
    if interior is not None and (not interior.is_file() or interior.suffix!='.blend'):
        raise ValueError('请用 --interior 指定从 stand-interior.blend 另存的配件工程。')
    suites=forge.from_blend(source,forge.SUITES if interior is not None else None)
    if forge.INTERIOR not in suites:
        interior=interior or HERE/'stand-interior.blend'
        if not interior.is_file():
            raise ValueError('基础工程需要五组放映厅配件，请还原 blender/stand-interior.blend 或用 --interior 指定副本。')
        spec=importlib.util.spec_from_file_location('stand_interior',HERE/'stand-interior.py')
        extension=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(extension)
        try:
            extension.export_interior(interior,folder)
        except KeyError as exc:
            raise ValueError('配件工程中未找到完整的五组集合。请保留 stand-interior.blend 的原集合名。'
                             '使用 52 组模型库时请直接传入它的路径，省略 --interior。') from exc
    else:
        print('已从场景 90 读取模型库内的五组放映厅配件。')
    files=[]
    for suite in (*forge.SUITES,forge.INTERIOR):
        name=suite+'.mjs'
        dest=output/name
        if dest.exists() and module_keys(folder/name)!=module_keys(dest):
            raise ValueError(f'{suite} 的模型名与当前游戏不匹配，请检查资产集合。')
        files.append((folder/name,dest))
    builder=offline_module()
    single=folder/builder.OUTPUT.name
    builder.build(mesh_dir=folder,output=single)
    files.append((single,builder.OUTPUT))
    return [(a,b) for a,b in files if not b.exists() or a.read_bytes()!=b.read_bytes()]


def install(changes,folder):
    stamp=datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    backup=HERE/'回写备份'/stamp
    backup.mkdir(parents=True)
    previous={}
    for _,dest in changes:
        if dest.exists():
            archive=backup/dest.relative_to(ROOT)
            archive.parent.mkdir(exist_ok=True,parents=True)
            shutil.copy2(dest,archive)
            previous[dest]=archive
    written=[]
    try:
        for src,dest in changes:
            dest.parent.mkdir(parents=True,exist_ok=True)
            os.replace(src,dest)
            written.append(dest)
    except BaseException:
        for dest in reversed(written):
            if dest in previous:
                restore=folder/('restore-'+dest.name)
                shutil.copy2(previous[dest],restore)
                os.replace(restore,dest)
            else:
                os.replace(dest,folder/dest.name)
        raise
    print('更新完成。原版备份位于',backup)
    for dest in written:print('  ',dest.relative_to(ROOT))


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('source',nargs='?',type=Path,default=HERE/'看台竞技场.blend',
                     help='含场景 90 的 52 组统一模型库，或 47 组基础工程。默认读取看台竞技场.blend')
    cli.add_argument('--interior',type=Path,help='指定独立配件工程，优先于统一模型库中的五组放映厅配件')
    cli.add_argument('--check',action='store_true',help='仅检查差异，保留所有已导出的文件')
    args=cli.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else None)
    if not args.source.is_file() or args.source.suffix!='.blend':
        cli.error('请选择含有场景 90 的 .blend 工程。')
    with TemporaryDirectory(dir=ROOT,prefix='.arena-export-') as temp:
        folder=Path(temp)
        try:
            changes=stage(args.source,folder,args.interior)
        except ValueError as exc:
            cli.error(str(exc))
        if not changes:
            print('网页模型和单文件版已与当前工程一致。')
            return
        if args.check:
            names='、'.join(b.name for _,b in changes)
            cli.exit(1,f'需要更新 {names}。本次仅检查，移除 --check 即可导出。\n')
        install(changes,folder)


if __name__=='__main__':main()

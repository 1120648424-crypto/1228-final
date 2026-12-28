"""Export the printable key card from its editable layout. No web connections."""
from pathlib import Path
import argparse
import os
import re
import unicodedata
from io import BytesIO
from pypdf import PdfReader, PdfWriter
from playwright.sync_api import sync_playwright

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]

def searchable(raw):
    """Map Chrome's compatibility radicals back to the original Han characters.

    PingFang uses some of the same glyphs for text and dictionary radicals.
    Change only the single-character ToUnicode mapping for copy and search.
    Leave outlines, positions, structure tags and all other Unicode data intact.
    """
    # These four CJK Radicals Supplement glyphs on the card have no NFKC
    # mapping. Use the Han characters in keys.html for the searchable text.
    supplement={0x2ec4:'西',0x2ec6:'角',0x2ed3:'长',0x2eda:'页'}
    writer=PdfWriter(clone_from=BytesIO(raw))
    assert len(writer.pages)==1
    for ref in writer.pages[0]['/Resources']['/Font'].values():
        cmap=ref.get_object().get('/ToUnicode')
        if cmap is None: continue
        stream=cmap.get_object()
        before=stream.get_data()
        def normalize(match):
            cp=int(match[2],16)
            if cp in supplement or 0x2f00<=cp<=0x2fd5:
                char=supplement.get(cp) or unicodedata.normalize('NFKC',chr(cp))
                return match[1]+char.encode('utf-16-be').hex().upper().encode('ascii')+b'>'
            return match[0]
        after=re.sub(rb'(?m)^(<[0-9A-Fa-f]+>[ \t]+<)([0-9A-Fa-f]{4})>(?=[ \t]*\r?$)',normalize,before)
        if after!=before: stream.set_data(after)
    doc=BytesIO()
    writer.write(doc)
    text=''.join(PdfReader(doc).pages[0].extract_text().split())
    for label in ('1抽烟','0以下犯上','7吐槟榔','H搞怪面板','Z康神开播啦','X真的假的',
                  'C黑子说话','N我是冠军他是什么','G热梗和语音','M录音','进场选台」或按Enter','投屏','试看回放',
                  '扔东西','肩后视角','最长15秒','标签页'):
        assert label in text,label
    assert not any(0x2e80<=ord(char)<=0x2fd5 for char in text)
    return doc.getvalue()


def main():
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('output',type=Path)
    args.add_argument('--channel',default=os.environ.get('PLAYWRIGHT_CHANNEL','chrome'))
    opt=args.parse_args()
    out=opt.output.resolve()
    if out.suffix.lower()!='.pdf':args.error('Choose a .pdf output file')
    out.parent.mkdir(parents=True,exist_ok=True)
    allowed={p.as_uri() for p in (HERE/'keys.html',HERE/'media/wave.jpg',ROOT/'dist/stand.svg')}
    with sync_playwright() as api:
        with api.chromium.launch(channel=opt.channel,headless=True,args=[
            '--disable-background-networking','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND'
        ]) as browser:
            tab=browser.new_page(locale='zh-CN',service_workers='block',viewport={'width':794,'height':1123})
            blocked=[]
            def allow_local(route):
                if route.request.url in allowed:return route.continue_()
                blocked.append(route.request.url)
                route.abort()
            tab.route('**/*',allow_local)
            tab.goto((HERE/'keys.html').as_uri(),wait_until='load')
            assert not blocked and tab.evaluate('Array.from(document.images).every(x=>x.complete&&x.naturalWidth>0)')
            tab.evaluate('document.fonts.ready')
            for w in [320,390,568,768,820]:
                tab.set_viewport_size({'width':w,'height':980})
                assert tab.evaluate('document.documentElement.scrollWidth<=innerWidth'),w
            tab.set_viewport_size({'width':794,'height':1123})
            tab.emulate_media(media='print')
            assert tab.locator('main').bounding_box()['height']<=1123
            assert tab.locator('.voice kbd').all_text_contents()==['Z','X','C','N']
            assert tab.locator('.action kbd').all_text_contents()==list('1234567890')
            result=tab.pdf(format='A4',prefer_css_page_size=True,print_background=True,
                           display_header_footer=False,tagged=True,outline=True)
    result=searchable(result)
    out.write_bytes(result)
    print('Saved',len(result),'bytes')
if __name__=='__main__':main()

"""Run the Playwright suite against a local server, stubbing optional external services.
Example: python tests/manual/offline_tests.py --url http://127.0.0.1:4173 tests/test_performance.py
Specific test routes take precedence over these fallbacks.
"""
import argparse
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

import pytest
from playwright.sync_api import Browser, BrowserType

from _court_browser import local_url


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url',type=local_url,default=os.getenv('VENUE_TEST_URL','http://127.0.0.1:4173'))
    args,filters=parser.parse_known_args()
    os.chdir(Path(__file__).resolve().parents[2])
    os.environ['VENUE_TEST_URL']=args.url

    def block(route):
        u=urlsplit(route.request.url)
        if u.scheme not in ('http','https'):return route.continue_()
        if not route.request.url.startswith(args.url+'/'):
            return route.fulfill(status=204)
        if u.path=='/arena-companion':
            return route.fulfill(json={'available':False,'cloud':False,'local':False,'localModel':None})
        if u.path in ('/arena-broadcasts','/arena-live','/arena-esports','/arena-schedule'):
            return route.fulfill(json={'games':[],'events':[],'matches':[],'unavailable':[]})
        return route.continue_()

    original_context=Browser.new_context
    original_page=Browser.new_page
    original_launch=BrowserType.launch

    def new_context(self,*a,**kw):
        context=original_context(self,*a,**kw)
        context.route('**/*',block)
        return context

    def new_page(self,*a,**kw):
        page=original_page(self,*a,**kw)
        page.context.route('**/*',block)
        return page

    def launch(self,*a,**kw):
        kw['args']=[*(kw.get('args') or []),'--mute-audio']
        return original_launch(self,*a,**kw)

    Browser.new_page=new_page
    Browser.new_context=new_context
    BrowserType.launch=launch
    try:
        return pytest.main(['-p','no:cacheprovider','--tb=short','-v',*(filters or ['tests'])])
    finally:
        Browser.new_context=original_context
        Browser.new_page=original_page
        BrowserType.launch=original_launch


if __name__=='__main__':sys.exit(main())

"""Check the single-file reaction handoff in a disposable Chrome context.

Use only artificial PCM. The probe briefly removes selected fixture keys
before app code runs, as can happen when Chrome replaces a file: renderer.
The controller never uses an existing profile or a microphone.
"""
import json
from pathlib import Path
import runpy
import shutil
from tempfile import TemporaryDirectory

from preview import driver,tab,enter_stand,SINGLE,TEMP

legacy=runpy.run_path(str(Path(__file__).with_name('legacy-preferences.py')))
bridge='stand.reactionReload.v1'
default=['kskbl','zdjd','黑子说话！','我是冠军他是什么']
custom=['我 Chovy','Niceee！','kskbl','zdjd']

def check(browser,copy):
    page=tab(browser,390,844,True)
    page.emulate_media(reduced_motion='reduce')
    page.set_default_timeout(17000)
    # This script runs on navigation, before the loader reads either store.
    # Never copy the actual audio into the test report.
    page.add_init_script("""{
      if(self===top&&location.protocol==='file:'){
        const action=new URL(location.href).searchParams.get('testAction')
        if(action){
          const key='stand.reactionReload.v1',raw=sessionStorage.getItem(key)
          window.probe={seen:!!raw,private:false}
          if(raw){
            const handoff=JSON.parse(raw)
            window.probe.private=raw.includes('PRIVATE_TEST')
            if(action==='expired')handoff.at=Date.now()-60000
            if(action==='invalid')sessionStorage.setItem(key,'{')
            else sessionStorage.setItem(key,JSON.stringify(handoff))
          }
          for(const name of Object.keys(localStorage)){
            if(name.startsWith('arena.clip.')||name==='arena.reactions.order'||
              name==='stand.reactions.order'||name==='arena.recentPhrases')localStorage.removeItem(name)
          }
          if(action==='newer')localStorage.setItem('stand.reactions.order','["upset","smoke"]')
        }
      }
    }""")
    def launch(path,action=''):
        page.goto(path.as_uri()+('?testAction='+action if action else ''),wait_until='domcontentloaded')
        enter_stand(page)
        assert not page.blocked and not page.problems,(page.blocked,page.problems)
    values=legacy['old_clips']()
    values.update({'arena.recentPhrases':json.dumps(['Niceee！','我 Chovy'],ensure_ascii=False),
                   'arena.reactions.order':json.dumps(legacy['patterns']['desktop'][1])})
    cases={}
    try:
        launch(SINGLE)
        for action in ('missing','expired','invalid','newer','empty','different'):
            page.evaluate("""([action,entries])=>{
              for(const k of Object.keys(localStorage)){
                if(k.startsWith('arena.clip.')||k==='stand.reactions.order'||
                  k==='arena.reactions.order'||k==='arena.recentPhrases')localStorage.removeItem(k)
              }
              if(action!=='empty')for(const [k,v] of Object.entries(entries))localStorage.setItem(k,v)
              localStorage.setItem('unrelated-private-key','PRIVATE_TEST')
            }""",[action,values])
            launch(copy if action=='different' else SINGLE,action)
            probe=page.evaluate('window.probe')
            assert probe and not probe['private'],(action,probe)
            assert probe['seen']==(action!='empty'),(action,probe)
            assert page.evaluate('k=>sessionStorage.getItem(k)',bridge) is None
            expected=custom if action=='missing' else default
            assert legacy['shortcuts'](page)==expected,(action,legacy['shortcuts'](page))
            if action=='missing':
                assert page.evaluate('xs=>Object.entries(xs).every(([k,v])=>localStorage.getItem(k)===v)',values)
            else:
                assert not page.evaluate("()=>Object.keys(localStorage).some(k=>k.startsWith('arena.clip.'))")
            if action=='newer':
                assert page.evaluate("localStorage.getItem('stand.reactions.order')")=='["upset","smoke"]'
            cases[action]=True
            print('PASS',action,flush=True)
        return cases
    finally:
        page.context.close()

if __name__=='__main__':
    with driver() as browser,TemporaryDirectory(prefix='stand-reopen-') as d:
        copy=Path(d).resolve()/'另一份看台.html'
        shutil.copyfile(SINGLE,copy)
        result=check(browser,copy)
        (TEMP/'reload-voices.json').write_text(json.dumps(result,indent=2)+'\n')

import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'

// Snapshot once when Node loads the modules. Files on disk can change
// while an existing local match is running.
function fingerprint(){
  const hash=createHash('sha256')
  for(const dir of ['./','./dist/','./dist/blender/','./dist/vendor/']){
    const base=new URL(dir,import.meta.url)
    const files=readdirSync(base,{withFileTypes:true})
      .filter(f=>f.isFile()&&(/\.(?:m?js|css)$/.test(f.name)||f.name==='index.html'))
      .map(f=>f.name).sort()
    for(const file of files){
      const bytes=readFileSync(new URL(file,base))
      hash.update(dir+file+' '+bytes.length+'\n')
      hash.update(bytes)
    }
  }
  return hash.digest('hex')
}
export const arenaBuild=fingerprint()

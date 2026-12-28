import {spawn} from 'node:child_process';
import {mkdir, readFile, writeFile, rename, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

// Use CurrentUser DPAPI. Only encrypted bytes are written, outside the app.
// The PowerShell command is constant. No user data or secrets in argv.
function transform(input,encrypt){
  const action=encrypt?'Protect':'Unprotect';
  const script="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; "+
    "$data=[Convert]::FromBase64String([Console]::In.ReadToEnd()); "+
    "$out=[System.Security.Cryptography.ProtectedData]::"+action+
    "($data,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); "+
    "[Console]::Write([Convert]::ToBase64String($out))";
  return new Promise((resolve,reject)=>{
    const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const child=spawn(exe,['-NoProfile','-NonInteractive','-Command',script],{
      windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:10000
    });
    let data='';
    child.stdout.on('data',chunk=>{data+=chunk;});
    child.on('error',reject);
    child.stdin.on('error',reject);
    child.on('close',code=>{
      if(code!==0||!data)reject(Error('Credential storage unavailable'));
      else resolve(Buffer.from(data,'base64'));
    });
    child.stdin.end(input.toString('base64'));
  });
}

export function windowsStore(service){
  const dir=join(process.env.LOCALAPPDATA,'GrandstandArena');
  const file=join(dir,service+'.dpapi');
  return {
    async read(){
      let bytes;
      try{bytes=await readFile(file);}
      catch(e){if(e.code==='ENOENT')return '';throw e;}
      return (await transform(bytes,false)).toString('utf8');
    },
    async write(value){
      const bytes=await transform(Buffer.from(value),true);
      await mkdir(dir,{recursive:true});
      const temp=file+'.'+randomUUID();
      try{
        await writeFile(temp,bytes,{flag:'wx'});
        await rename(temp,file);
      }finally{await rm(temp,{force:true});}
    },
    remove:()=>rm(file,{force:true})
  };
}

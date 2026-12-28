// Standalone terminal launcher. Only open a port we successfully bound.
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
const host='127.0.0.1', preferredPort=4288;
const args=process.argv.slice(2);
let server,terminal;
function shutdown(code){
  terminal?.close();
  server?.close();
  server?.closeAllConnections();
  process.exit(code);
}
async function listen(port){
  const ready=once(server,'listening');
  server.listen({port,host,exclusive:true});
  await ready;
}
async function main(){
  if(Number(process.versions.node.split('.')[0])<22)throw Error('请安装 Node.js 22 或更新版本。只在本机看视频，可回到成品根目录打开「看台.html」。');
  if(args.some(key=>!['--no-open','--scores','--self-test'].includes(key)))throw Error('可选参数为 --no-open、--scores、--self-test。');
  const selfTest=args.includes('--self-test');
  const online=args.includes('--scores')&&!selfTest;
  Object.assign(process.env,{HOST:host,STAND_LOCAL:online?'0':'1',STAND_MANAGED:'1',STAND_ENABLE_AI:'0'});
  const {arenaBuild}=await import('./arena-build.mjs');
  server=(await import('./server.mjs')).server;
  process.once('SIGINT',()=>shutdown(0));
  process.once('SIGTERM',()=>shutdown(0));
  process.once('SIGHUP',()=>shutdown(0));
  try{await listen(selfTest?0:preferredPort);}
  catch(error){
    if(error.code!=='EADDRINUSE'||selfTest)throw error;
    console.log('常用端口已被占用。本次使用临时地址，浏览器会单独保存本次观赛记录。');
    await listen(0);
  }
  const at=server.address();
  if(!at||at.address!==host||at.port<1024)throw Error('本机地址不可用。');
  const url='http://'+host+':'+at.port+'/';
  const read=(path,headers={})=>fetch(url+path,{signal:AbortSignal.timeout(6000),redirect:'error',headers});
  const mode=await read('arena-mode');
  if(mode.status!==200||mode.headers.get('x-stand-local')!==(online?'0':'1')||
     mode.headers.get('x-stand-models')!=='0'||mode.headers.get('x-arena-build')!==arenaBuild||
     await mode.text()!=='shared')throw Error('本机服务就绪检查未通过。');
  const html=await read('');
  const original=readFileSync(new URL('./dist/index.html',import.meta.url));
  if(!html.ok||!Buffer.from(await html.arrayBuffer()).equals(original))throw Error('观赛大厅文件不完整。');
  const reel=await read('assets/arena.mp4',{Range:'bytes=0-31'});
  if(reel.status!==206||Buffer.from(await reel.arrayBuffer()).toString('ascii',4,8)!=='ftyp')throw Error('缺少内置节目。');
  console.log('\n看台   /   GRANDSTAND\n\n'+url+'\n');
  if(selfTest){console.log('大厅、内置节目和本机服务均已通过检查。');shutdown(0);}
  console.log('浏览器中选择观赛厅，点击场内座椅即可入座。');
  console.log('请保留这个窗口，按 Ctrl + C 结束本机服务。');
  if(!online&&process.stdin.isTTY&&process.stdout.isTTY){
    const {terminalShare}=await import('./stand-lan.mjs');
    terminal=terminalShare(server,{online,selfTest,onExit:()=>shutdown(0)});
  }else if(online)console.log('赛事信息模式仅供本机使用。需要同网分享时，请不带 --scores 重新启动。');
  if(args.includes('--no-open'))return;
  const opener=process.platform==='darwin'?'/usr/bin/open':process.platform==='win32'?
    join(process.env.SystemRoot||'C:\\Windows','explorer.exe'):'xdg-open';
  const manual=()=>console.warn('请复制上方地址到浏览器打开。');
  try{
    const child=spawn(opener,[url],{stdio:'ignore',windowsHide:true});
    child.once('error',manual);
    child.once('exit',code=>{if(code)manual();});
    child.unref();
  }catch{manual();}
}
try{await main();}
catch(error){
  const missing=['ENOENT','ERR_MODULE_NOT_FOUND'].includes(error.code);
  console.error('看台启动失败。'+(missing?'请将整个文件夹完整解压后重试。':error.message));
  shutdown(1);
}

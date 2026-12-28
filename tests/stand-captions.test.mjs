import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseCaptions,readCaptions,cueWindow,cueText} from '../dist/stand-captions.js';

const sample='1\n00:00:04,150 --> 00:00:07,800\n前排亮灯。\n欢迎入座！';

test('SRT keeps multiline text, millisecond precision and stable time order',()=>{
  const text='\uFEFF3\n02:03:01,520 --> 02:03:03,080\n后排也听见了。\n\n'+sample+
    '\n \n2\n00:00:04.150 --> 00:00:06.300\n投影清晰。';
  assert.deepEqual(parseCaptions(text.replaceAll('\n','\r\n')),[
    {start:4150,end:7800,text:'前排亮灯。\n欢迎入座！'},
    {start:4150,end:6300,text:'投影清晰。'},
    {start:7381520,end:7383080,text:'后排也听见了。'}
  ]);
});

test('WebVTT accepts identifiers, notes and timestamps with optional hours',()=>{
  const raw='WEBVTT 展映\n\nNOTE 备注\n供校对\n\n灯牌\n00:04.150 --> 00:00:07.800\n前排亮灯。\n欢迎入座！';
  assert.deepEqual(parseCaptions(raw),parseCaptions(sample));
  assert.equal(parseCaptions('WEBVTT\n\n00:00.000 --> 00:01.250\n3 < 5 & 8 > 2')[0].text,'3 < 5 & 8 > 2');
  assert.equal(cueText('A & B < C > D &amp;'),'A &amp; B &lt; C &gt; D &amp;amp;');
});

test('read local UTF-8 and BOM-marked UTF-16 subtitles, reject invalid encodings',async()=>{
  for(const bytes of [Buffer.from(sample),Buffer.from('\uFEFF'+sample,'utf16le'),
    Buffer.from('\uFEFF'+sample,'utf16le').swap16()]){
    assert.deepEqual(await readCaptions(new File([bytes],'local.SRT')),parseCaptions(sample));
  }
  await assert.rejects(readCaptions(new File([new Uint8Array([0xfe,0xc5])],'local.vtt')),/UTF-8/);
  await assert.rejects(readCaptions(new File([sample],'local.srt.html')),/SRT/);
});

test('reject active or styled content even in metadata, notes and cue labels',()=>{
  const cue='00:00.000 --> 00:00.500\n甲队入场。';
  for(const text of ['<script>alert(1)</script>','<style>p{color:red}</style>','<c.red>火</c>',
      '<img src="a">','<00:00:02.000>','{\\an8}放映','甲\0乙','< b>甲</ b>']){
    assert.throws(()=>parseCaptions(sample+'\n'+text),/纯文字/);
  }
  for(const lead of ['STYLE\n::cue {color: cyan}','REGION\nid:upper','NOTE <script>恶意</script>']){
    assert.throws(()=>parseCaptions('WEBVTT\n\n'+lead+'\n\n'+cue),/纯文字/);
  }
  assert.throws(()=>parseCaptions('WEBVTT\n\n00:00.000 --> 00:00.500 align:left\n另起一行。'));
});

test('reject ambiguous timestamps, broken records, empty or excessively long cues',()=>{
  for(const raw of ['','WEBVTT\n\nNOTE 内容','WEBVTT\n00:01.000 --> 00:02.000\n少空行',
      '00:30:00,000 --> 00:29:59,999\n结束时间倒置','00:00:02,000 --> 00:00:02,000\n无时长',
      '00:59:01,000 --> 00:60:00,000\n分溢出','00:00:01,123 --> 24:00:00,001\n天溢出',
      sample+'\n'+sample,sample+'\n\n空行',sample+'\n'.repeat(2)+'00:10:00,052 --> 00:12:00,104',
      sample+'\n第三行\n第四行\n第五行\n第六行\n第七行',sample+'台'.repeat(500)]){
    assert.throws(()=>parseCaptions(raw));
  }
});

test('bound file size before reading, cap parsed bytes and cue count',async()=>{
  let opened=false;
  const oversized={name:'sample.srt',size:2097153,arrayBuffer(){opened=true;}};
  await assert.rejects(readCaptions(oversized),/2 MB/);
  assert.equal(opened,false);
  assert.throws(()=>parseCaptions('球'.repeat(700000)),/2 MB/);
  assert.throws(()=>parseCaptions((sample+'\n\n').repeat(10001)),/10,000/);
});

test('limit simultaneous native cue boxes, allow adjacent subtitles',()=>{
  const eight=(sample+'\n\n').repeat(8);
  assert.throws(()=>parseCaptions(eight+sample),/同一时刻/);
  assert.equal(parseCaptions(eight+'9\n00:00:07,800 --> 00:00:09,000\n接下一句。').length,9);
});

test('offsets clip the leading edge without changing original times or wrapping',()=>{
  const item={start:4150,end:7800};
  assert.deepEqual(cueWindow(item,.5),[4.65,8.3]);
  assert.deepEqual(cueWindow(item,-.5),[3.65,7.3]);
  assert.deepEqual(cueWindow(item,-5),[0,2.8]);
  assert.equal(cueWindow(item,-7.8),null);
  assert.deepEqual(cueWindow(item,0),[4.15,7.8]);
  assert.deepEqual(item,{start:4150,end:7800});
});

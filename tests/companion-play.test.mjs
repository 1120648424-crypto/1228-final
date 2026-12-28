import {percentages,watchPoint} from '../dist/forecast.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {roomPick,matchLog,scenario,penalties,ended,gameplayHelp} from '../dist/companion-play.mjs';
import {courtAdvice,fightAdvice,trainingLog} from '../dist/coach.js';

const state=Object.freeze({a:2,b:1,left:'松鼠',right:'小鹿',format:'football',minute:75});
test('scenario changes stay separate from scores and respect the format',()=>{
 assert.equal(scenario('如果小鹿扳平呢',state).b,2);
 assert.equal(state.b,1);
 assert.equal(scenario('如果右队进三分',{...state,format:'basketball',minute:42}).b,4);
 assert.equal(scenario('如果80分钟 3比3，谁能赢',state).minute,80);
 assert.equal(scenario('现在 3比1',state),undefined);
 assert.ok(scenario('假设4比4',{...state,format:'bo5',minute:0}).error);
 assert.equal(ended({...state,minute:90}),true);
 assert.equal(ended({...state,format:'bo3'}),true);
});
test('corrections clear previous swings and pick record, time alone is no score',()=>{
 const log=matchLog();
 log.record(state,{...state,minute:80});
 assert.match(log.summary(),/还没有/);
 log.record(state,{...state,b:2});
 log.settle(false);log.settle(true);
 assert.match(log.summary(),/2∶1 → 2∶2/);
 assert.match(log.summary(),/猜中 1 次/);
 log.record(state,{...state,a:0});
 assert.match(log.summary(),/还没有/);
});
test('a shootout has five attacks and five saves and stops',()=>{
 const step=penalties(()=>0);
 assert.equal(step('invalid'),undefined);
 let turn;
 for(let i=0;i<5;i++){
   assert.equal(step('中').done,false);
   turn=step('左');
 }
 assert.equal(turn.done,true);
 assert.match(turn.text,/你 5 ∶ 0 阿橙/);
 assert.equal(step('右'),undefined);
});
test('coaching follows team, possession, sport and time-limited threats',()=>{
 const me={id:'secret-name',team:1,x:0,z:0,energy:79};
 const game={sport:'basketball',players:[me,{team:0,x:1,z:0}],score:[4,1],clearTeam:1,ball:{owner:0}};
 assert.match(courtAdvice(game,me).tip,/黄线/);
 game.clearTeam=0;
 assert.match(courtAdvice(game,me).tip,/封住/);
 delete game.clearTeam;
 assert.match(courtAdvice(game,me).tip,/贴防/);
 assert.doesNotMatch(courtAdvice(game,me).context,/secret-name/);
 game.sport='football';me.role='keeper';
 assert.match(courtAdvice(game,me).tip,/抛给/);
 game.ball.owner=1;
 assert.match(courtAdvice(game,me).tip,/侧扑/);
 assert.match(fightAdvice({hp:90},{hp:85},50,{attack:{at:90}},20).tip,/按 L/);
 assert.match(gameplayHelp('篮球怎么玩'),/D 蓄满/);
});

test('room picks explain their observed sample, without a permanent red preference',()=>{
 assert.match(roomPick('1').reason,/盲猜/);
 assert.notEqual(roomPick('1').side,roomPick('2').side);
 assert.equal(roomPick('1',['red','blue','blue']).side,'blue');
 assert.equal(roomPick('2',['blue','red','red']).side,'red');
});
test('session training counts distinct personal actions across repeated snapshots',()=>{
 const report=trainingLog(),me={slot:0,release:{perfect:true}};
 const game={ball:{flight:{from:0,kind:'shot',start:1}}};
 report.court(game,me);report.court(game,me);
 game.ball.flight={from:1,kind:'shot',start:2};
 report.court(game,me);
 game.ball.flight={from:0,kind:'pass',start:3};
 report.court(game,me);
 assert.match(report.summary('basketball'),/传球 1 次，出手 1 次。其.*满蓄力 1 次/);
 const hits=[{actor:'me',id:1},{target:'me',dodged:true,id:2},{target:'me',id:3}];
 report.fight(hits,'me');report.fight(hits,'me');
 assert.match(report.summary('fight'),/命中 1 次，成功闪避 1 次，受击 1 次/);
});

test('an explicit early final beats a running clock and cannot accept picks',()=>{
 const final={...state,final:true};
 assert.equal(ended(final),true);
 assert.deepEqual(percentages(final),[100,0,0]);
 assert.doesNotMatch(watchPoint(final),/还剩|接下来/);
 assert.equal(scenario('如果追平',final).final,false);
});

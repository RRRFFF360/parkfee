// 真实照片评分。用法：npm run score（两批都跑）；SET=2 node tools/webscore.mjs disney（看某一张的细节）
import {readFileSync} from 'node:fs'; import {readSign} from '../core/understand.js'; import {parseBest} from '../core/parse.js'; import {estimate,holidayDefaults} from '../core/engine.js';
const TZ='America/Los_Angeles', W=Date.parse('2026-06-10T00:00:00-07:00'), S=W+3*864e5, H=36e5;
// [day, 进场小时, 停几小时, 应付(最低,最高)]
export const GOLD={boston:[[W,10,.3,5],[W,10,.5,14],[W,10,1,24],[W,10,1.3,31],[W,10,4,37],[S,10,.3,5],[S,10,2,10]],
dc_early:[[W,9,5,15],[W,11,2,null]],nyc_two:[[W,10,1,38.01],[W,10,2,43.08],[W,10,3,54.91],[W,10,8,59.13],[S,10,2,43.08]],
philly:[[W,10,.5,4],[W,10,1,9],[W,10,1.5,16],[W,10,2,20],[W,10,8,22],[W,10,20,24],[W,8,9,14],[W,18,5,10],[S,18,5,7]],
hollywood:[[W,10,1,2],[W,10,2,4],[W,10,4,7],[W,10,8,10],[W,10,12,18],[S,10,4,10],[S,10,8,15]],
seattle_union:[[W,10,1,7],[W,10,2,9],[W,10,4,13],[W,6.5,8,21],[W,6.5,11,21]],everett:[[W,10,2,2.5],[W,10,4,5],[W,10,8,20],[W,10,12,28]],
nyc_park:[[W,10,1,50],[W,10,3,50],[W,10,5,[60,70]],[W,10,23,70]],nyc_daynight:[[W,10,.5,12.67],[W,10,1,31.26],[W,10,2,35.48],[W,10,5,[40.55,43.93]],[W,10,23,43.93]],
dearborn:[[W,10,.5,.5],[W,10,1,1],[W,10,2,1.75],[W,10,4,3.25],[W,10,13.9,9]],weekdays:[[W,9,1,2.99],[W,9,2,3.99],[W,9,4,7.99],[W,9,6,21.99],[S,10,1,3.99],[S,10,4,5.99],[S,8,12,15.99]],
nyc_10hrs:[[W,10,1,25.34],[W,10,2,33.79],[W,10,8,42.24],[W,10,20,47.3]],toronto:[[W,10,.5,1.5],[W,10,1,3],[W,10,5,10],[W,18,4,5],[S,10,2,5]],
hospital:[[W,10,.2,0],[W,10,.5,3],[W,10,1,4],[W,10,2,6],[W,10,3,7],[W,10,4,8],[W,10,8,10],[W,5,15,11]],nyc_early:[[W,9,6,22.81],[W,12,3,null],[S,9,6,21.12]],seattle_early:[[W,9,6,16.31],[W,12,3,null]]};
export const GOLD2={sf_flat:[[W,10,1,20],[W,10,6,20]],sd_225:[[W,10,.2,2],[W,10,1,10],[W,10,5,30]],fillmore:[[W,11,1,2],[W,11,3,4],[W,8,9,8],[W,19,4,12]],
santa_monica:[[W,10,1,0],[W,10,2,2],[W,10,2.5,3.5],[W,10,4,9],[W,10,5,14],[W,10,8,20],[S,10,4,11],[S,10,8,25]],led:[[W,10,1,3.5],[W,10,3,10.5],[W,10,8,18]],ace_sd:[[W,10,.3,4],[W,10,1,12],[W,10,4,20]],
disney:[[W,10,.2,0],[W,10,1,10],[W,10,1.5,17],[W,10,2,24],[W,10,8,66]],venice:[[W,10,.25,2],[W,10,.5,4],[W,10,5,8]],walnut:[[W,10,.5,0],[W,10,1,1],[W,10,2,3],[W,10,4,10],[W,10,5,20],[W,10,8,30]],chi_special:[[W,8,5,16],[W,17,4,10],[W,12,2,null]]};
const two=process.env.SET==='2';
const X=JSON.parse(readFileSync(new URL(two?'../core/real-web-signs2.json':'../core/real-web-signs.json',import.meta.url))), V=process.argv.slice(2), T={};
for(const [k,g] of Object.entries(two?GOLD2:GOLD)){ if(V.length&&V[0]!='-v'&&!V.includes(k)) continue; const L=X[k], r=await readSign(L,TZ,{ask:null,parse:parseBest,lang:'zh'}); const bad=[]; let wrong=0;
 for(const [d,at,n,want] of g){ if(!r.rules){bad.push('无');break} const e=estimate(r.rules,d+at*H,d+(at+n)*H,{holidays:holidayDefaults(d,d+48*H,TZ)}), lo=Array.isArray(want)?want[0]:want, hi=Array.isArray(want)?want[1]:want, eq=(a,b)=>a===b||Math.abs(a-b)<.006;
  const m=v=>v/100, ok= want===null? (e.atLeast||!e.exact) : e.min>=lo*C(e)-.6&&e.max<=hi*C(e)+.6; function C(){return 100} if(!ok){ if(!(want!==null&&e.min<=lo*100+.6&&e.max>=hi*100-.6)&&(want===null||true)) wrong++; bad.push(`${d==S?'六':'三'}${at}点${n}h=${m(e.min)}~${e.max===Infinity?'?':m(e.max)}应${want}`)} }
 const v=!r.rules?'没读出':!bad.length?'对':wrong?'错':'区间含正确价'; const key=v+(r.rules?(r.sure?'·确定':'·核对'):''); (T[key]??=[]).push(k); if(V.length||bad.length){console.log(`\n# ${k} ${key} ${bad.join(' | ')}`, r.main?.why??''); if(V.length){console.log(r.layout?.text);console.log(JSON.stringify(r.main?.labels),JSON.stringify(r.main?.unknown),r.source,r.fixed?.unclear)}}}
console.log(T);

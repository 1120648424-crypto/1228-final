// Shared by the local selector, guest clock and room service.
export const validRate=n=>Number.isFinite(n)&&n>=.25&&n<=4;
export const playbackRate=n=>validRate(n)?n:1;

// Accept seconds, minutes and seconds, or an hours-based timestamp. A
// mobile Chinese keyboard may produce a full-width colon or digits.
export function parseFilmTime(input){
  if(typeof input!=='string'||input.length>30)return null;
  const value=input.normalize('NFKC').trim();
  const fields=value.split(':');
  if(fields.length>3||!/^\d{1,6}(?:\.\d{1,3})?$/.test(fields.at(-1)))return null;
  if(fields.slice(0,-1).some(x=>!/^\d{1,5}$/.test(x)))return null;
  if(fields.slice(1).some(x=>Number(x)>=60||x.split('.')[0].length>2))return null;
  const t=fields.reduce((total,field)=>total*60+Number(field),0);
  return Number.isFinite(t)&&t<=604800?t:null;
}


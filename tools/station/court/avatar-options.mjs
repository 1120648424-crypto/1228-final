// Match appearances are local values. No arbitrary art, names or URLs are
// imported into the uniforms, even when a room supplies an older profile.
const skin={peach:'#e6ae8d',ivory:'#ffdbc6',wheat:'#bb7951',cocoa:'#764632'}
const colours=['#ff594d','#29dcb5','#3589ff','#ffc74a']
const cuts=['buzz','short','spiky','buzz']
const tones=['wheat','peach','peach','cocoa']
const hair=['#241923','#281c31','#332239','#111929']
const fit=value=>Number.isFinite(value)?Math.max(-100,Math.min(100,value)):0
const hex=(value,otherwise)=>typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value)?value:otherwise

export function avatarOptions(data,slot){
  const i=slot%4
  const number=String(data?.kitNumber??'')
  return {
    uniform:uniformStyle(data?.uniform)?.id??0,
    number:/^\d{1,2}$/.test(number)?number:String(slot+1).padStart(2,'0'),
    jerseyColor:hex(data?.jerseyColor??data?.jersey,colours[i]),
    hairColor:hex(data?.hairColor,hair[i]),
    hair:['buzz','short','long','spiky','none'].includes(data?.hair)?data.hair:cuts[i],
    female:data?.gender==='female',
    skinColor:Object.hasOwn(skin,data?.tone)?skin[data.tone]:skin[tones[i]],
    faceWidth:fit(data?.faceWidth),jawWidth:fit(data?.jawWidth),
    eyeSize:fit(data?.eyeSize),eyeSpacing:fit(data?.eyeSpacing),
    noseSize:fit(data?.noseSize),smile:fit(data?.smile),
    warmup:data?.outfit==='warmup'
  }
}

// The trim palette is deliberately separate from the side and keeper colours.
// Each motif consists of convex patches on a [-1,1] label, y pointing up.
const kits=[null,
  {id:1,tape:'#6ae8f4',edge:'#05cfe6',light:'#ffffff',deep:'#145392',boot:'#dcfbff',sole:'#19cddf',
   badge:[[-1,-.08,-.48,.83,-.11,.14,-.55,-.61],[-.31,-.76,.29,.81,.98,-.46,.46,-.11,.03,-.82]]},
  {id:2,tape:'#6926bc',edge:'#f14cfa',light:'#78f4ff',deep:'#260e53',boot:'#4f178d',sole:'#f75fff',
   badge:[[-.82,-.16,-.15,.94,.63,.94,.08,-.16],[-.07,.17,.82,.17,-.35,-.99]]},
  {id:3,tape:'#ff4717',edge:'#ff8b19',light:'#ffe58b',deep:'#a21026',boot:'#ff4218',sole:'#ffb12f',
   badge:[[-.8,.58,-.05,-.11,.11,-.89,-.66,-.38],[-.24,.25,.44,.98,.17,-.88],[.53,-.66,.6,.15,1,.52,.87,-.22]]},
  {id:4,tape:'#141925',edge:'#f7b52a',light:'#ffe8a4',deep:'#11131d',boot:'#101623',sole:'#e9ad37',
   badge:[[-.99,.64,-.21,-.11,-.77,-.38],[-.52,-.39,0,.96,.52,-.39],[.21,-.11,.99,.64,.77,-.38],[-.77,-.52,.77,-.52,.63,-.82,-.63,-.82]]}
]
export const uniformStyle=value=>Number.isInteger(value)&&value>0&&value<kits.length?kits[value]:null

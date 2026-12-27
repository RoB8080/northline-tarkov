import {Color} from 'three'

// Keep the survey buffers immutable. Convert sRGB design tokens to shader-linear RGB once.
export const snow={
 void:'#121519',grid:'#1E242B',grass:'#7D8A96',shadow:'#63707C',peak:'#8D9AA6',
 dirt:'#565E66',trees:'#384A4B',road:'#2B323A',plaza:'#3B434C',ice:'#2C4454',shore:'#445E6E',
 roof:'#C4CFD8',side:'#5E6975',cap:'#CFD6DC',floor:'#4A5058',below:'#52555A',lowCap:'#C8CDD2',
 rock:'#4D545C',concrete:'#646D76'
}
export function linear(hex:string){
 return 'vec3('+new Color(hex).toArray().map(v=>v.toFixed(7)).join(',')+')'
}
export const frost=Object.fromEntries(Object.entries(snow).map(([k,v])=>[k,linear(v)])) as Record<keyof typeof snow,string>

// Survey cover triangles interpolate wallSide → wallTop by the vertical normal.
// Low sills may be gain-adjusted already, so keep that contrast in winter.
export const winterBuilding=`
 uniform bool winter;
 vec3 coat(vec3 c,float level){
  if(!winter)return c;
  vec3 side=${linear('#717576')}, cap=${linear('#ebe4cd')};
  if(distance(c,${linear('#736e62')})<.001||distance(c,${linear('#858477')})<.001||
     distance(c,${linear('#5c564e')})<.001)return level<0.?${frost.below}:${frost.floor};
  if(distance(c,${linear('#204654')})<.001)return ${frost.ice};
  if(distance(c,${linear('#363e42')})<.001||distance(c,${linear('#3c4243')})<.001)return ${frost.concrete};
  if(distance(c/max(c.r,.00001),cap/cap.r)<.003)return (level<0.?${frost.lowCap}:(fract(level)>.1?${frost.roof}:${frost.cap}))*(c.r/cap.r);
  if(distance(c/max(c.r,.00001),side/side.r)<.003)return ${frost.side}*(c.r/side.r);
  float t=(c.r-side.r)/(cap.r-side.r);
  if(t>=0.&&t<=.721&&distance(c,mix(side,cap,t))<.002)return mix(${frost.side},${frost.roof},t/.72);
  return c;
 }`

// Fourth component of the determinant texel is free in the runtime spatial index.
export function groundKind(hex:number){
 switch(hex){
  case 0x516947:case 0x414e37:case 0x39372e:return 1
  case 0x67543e:case 0x514c43:case 0x63533f:case 0x564c40:return 2
  case 0x48535c:case 0x63717d:return 3
  case 0x505351:case 0x6a6659:case 0x484d4e:return 4
  case 0x2e3c31:return 5
  default:return 0
 }
}

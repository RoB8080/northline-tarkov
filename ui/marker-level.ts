
export const levelTag=(n:number)=>n<0?'B'+-n:n+'F'
export function across(p:{bid?:number;floor?:number}|undefined,cuts:ReadonlyMap<number,number>|undefined,global?:number){
 return !!(p?.bid&&p.floor&&(cuts?.get(p.bid)??global)!==p.floor)
}
export const shortPress=(dx:number,dy:number)=>Math.hypot(dx,dy)<4
export function shorten(text:string,width:(s:string)=>number){
 if(width(text)<=104)return text
 const chars=Array.from(text)
 while(chars.length&&width(chars.join('')+'…')>104)chars.pop()
 return chars.join('')+'…'
}
export type Emphasis={leaving?:import("./overlay").Hit[];exit?:number;hover?:object;since:number;pulse?:{x:number;z:number;t:number}}

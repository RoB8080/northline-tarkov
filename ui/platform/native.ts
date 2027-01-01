export type Core={invoke:<T>(command:string,args?:object)=>Promise<T>}
export const webEdition=import.meta.env?.MODE==='web'
export function nativeShell(){
 if(webEdition||typeof window==='undefined')return
 return (window as Window&{__TAURI__?:{core:Core}}).__TAURI__
}
export const capabilities={desktop:!!nativeShell(),web:webEdition,gameSync:!!nativeShell()||webEdition}
export const desktop=()=>nativeShell()?.core

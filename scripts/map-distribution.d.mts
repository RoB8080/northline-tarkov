export function catalogue(root:string):{
 schema:2
 version:string
 navigation:unknown
 maps:Record<string,{keys:string[];files:{name:string;bytes:number;sha256:string}[]}>
}

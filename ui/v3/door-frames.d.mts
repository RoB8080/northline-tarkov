export type DoorFrame={center:[number,number,number];kind:'normal'|'keyed'|'locked_no_key'|'static_blocked';key_id:string|null;size:[number,number,number];axis_deg:number}
export const finishes:Record<DoorFrame['kind'],[string,string,string]>

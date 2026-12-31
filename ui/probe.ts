// Optional headless test collector. No metrics are stored during normal use.
export type Sample={level?:number;revision?:number;overlayOnly?:boolean;splits?:number;merges?:number;pulses?:number;calls:number;triangles:number;duration:number;clusterMs?:number;points?:number;clusters?:number}
declare global {interface Window {northlineProbe?:{exits?:{x:number;y:number;badge:string;level?:string;title:string}[];camera?:{x:number;z:number;yaw:number;range:number;pitch:number};frames:Sample[];map:number;tree:number}}}

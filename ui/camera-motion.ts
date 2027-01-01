// The tag survives the normal and replay view spreads, but not JSON snapshots.
const submitted=Symbol('camera gesture')
export function cameraGesture<T extends object>(){
 let current:Partial<T>={}
 let pending=false
 return {
  get current(){return current},
  edit(change:Partial<T>){
   current={...current,...change}
   pending=false
  },
  submit(update:(patch:Partial<T>)=>void){
   if(pending||!Object.keys(current).length)return
   pending=true
   update({...current,[submitted]:current})
  },
  confirm(view:T){
   if(pending&&Reflect.get(view,submitted)===current)this.reset()
  },
  reset(){current={};pending=false}
 }
}

// RAF timestamps can precede an input delivered in the same frame.
export function cameraDelta(now:number,last:number,start?:number){
 return Math.min(start==null?34:1000/60,Math.max(0,now-(start??last)))
}
export function cameraBlend(dt:number,flightLeft:number,reduced:boolean){
 return flightLeft>0?(reduced?1:1-Math.pow(Math.max(0,1-dt/flightLeft),4)):1-Math.exp(-dt/67)
}

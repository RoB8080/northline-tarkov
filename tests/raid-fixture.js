// Injected via CDP before page load. Never imported by the application.
const localStamp=ms=>new Date(ms-new Date(ms).getTimezoneOffset()*60000).toISOString().slice(0,23).replace('T',' ')
window.observations=0
window.events=[]
window.position=null
window.enterRaid=(scene,position=null)=>{
 const t=Date.now()-1500
 window.events=[[localStamp(t-20000),'mode','Pve'],[localStamp(t-10000),'scene',scene+'_preset.bundle'],[localStamp(t),'start','']]
 window.capturedAt=Date.now()-4000
 window.position=position
}
const defaults={logs:['E:/demo/Logs'],screens:'E:/demo/Screenshots',manualLogs:false,manualScreens:false,logsReady:true,screensReady:true}
window.__TAURI__={core:{Channel:class {},invoke:async (cmd,args)=>{
 if(cmd==='subscribe_clock'){
  let last=null
  setInterval(()=>{
   const data=JSON.stringify(events)
   if(data!==last){last=data;args.channel.onmessage(JSON.parse(data))}
  },75)
  return
 }
 if(cmd==='pack_get')return
 if(cmd==='path_settings')return defaults
 if(cmd==='change_path')return args.automatic?defaults:{...defaults,logs:['E:/test/Logs'],manualLogs:true}
 if(cmd==='raid_clock')return window.events
 if(cmd==='observe'){if(args?.enabled!==true)throw Error('missing consent');window.observations++}
 if(cmd==='observe')return {capturedAt:window.capturedAt,session:events[2]?.[0],scene:events[1]?.[2],position:window.position,phase:'战局中'}
 if(cmd==='mission_progress')return fetch('./maps/progress.json').then(r=>r.json())
 throw Error(cmd)
}}}

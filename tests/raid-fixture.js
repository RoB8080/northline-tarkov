// Injected via CDP before page load. Never imported by the application.
const localStamp=ms=>new Date(ms-new Date(ms).getTimezoneOffset()*60000).toISOString().slice(0,23).replace('T',' ')
window.__NORTHLINE_MINIMAP__=window!==top
window.events=[]
window.position=null
window.enterRaid=(scene,position=null)=>{
 const t=Date.now()-1500
 window.events=[[localStamp(t-20000),'mode','Pve'],[localStamp(t-10000),'scene',scene+'_preset.bundle'],[localStamp(t),'start','']]
 window.capturedAt=Date.now()-4000
 window.position=position
}
const defaults={logs:['E:/demo/Logs'],screens:'E:/demo/Screenshots',manualLogs:false,manualScreens:false,logsReady:true,screensReady:true}
let hud={mode:'normal',opacity:[82,94],keys:['Alt+M','Alt+L','Alt+Equal','Alt+Minus'],camera:'north',cut:'C',zoom:150,dock:'left',screenshot:'PrintScreen'},sink
window.hudMode=mode=>{ hud={...hud,mode};sink.onmessage(hud) }
window.__TAURI__={core:{Channel:class {},invoke:async (cmd,args)=>{
 if(cmd==='displays')return [{id:'display1',width:1920,height:1080},{id:'display2',width:2560,height:1440}]
 if(cmd==='publish_map'){top.frameData=args.frame;top.receiver?.onmessage(args.frame);return}
 if(cmd==='listen_map'){top.receiver=args.sink;if(top.frameData)args.sink.onmessage(top.frameData);return}
 if(cmd==='overlay_record')return
 if(cmd==='overlay_connect'){sink=args.channel;return window===top?hud:{...hud,mode:'mini'}}
 if(cmd==='overlay_mode'){window.hudMode(args.action==='lock'?'mini':args.action);return}
 if(cmd==='overlay_config'){hud={...hud,...args};sink.onmessage(hud);return}
 if(cmd==='subscribe_clock'){
  let last=null
  setInterval(()=>{
   const data=JSON.stringify(events)
   if(data!==last){last=data;args.channel.onmessage(JSON.parse(data))}
  },75)
  return
 }
 if(cmd==='path_settings')return defaults
 if(cmd==='change_path')return args.automatic?defaults:{...defaults,logs:['E:/test/Logs'],manualLogs:true}
 if(cmd==='raid_clock')return window.events
 if(cmd==='observe')return {capturedAt:window.capturedAt,session:events[2]?.[0],scene:events[1]?.[2],position:window.position,phase:'战局中'}
 if(cmd==='mission_progress')return fetch('./maps/progress.json').then(r=>r.json())
 throw Error(cmd)
}}}

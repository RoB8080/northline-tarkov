export const sections={
 window:['界面与窗口','Interface & window','设置语言、窗口关闭行为与地图工具栏布局。','Choose a language, set the close behavior or reset the map toolbar.'],
 keys:['快捷键','Hotkeys','点击键位后按下新组合，按 Esc 取消录制。','Select a shortcut and press a new combination. Press Esc to cancel.'],
 paths:['游戏目录','Game directories','通过战局日志和截图文件名识别战局与位置。','Northline reads raid logs and screenshot filenames to identify raids and positions.'],
 minimap:['小地图窗口','Minimap window','设置小地图的显示位置和战局中的显隐方式。','Choose where the minimap appears and when it stays visible.'],
 maps:['地图包与数据','Map packages & data','管理本机地图资源，查看下载状态与空间占用。','Manage local maps, downloads and disk space.'],
 about:['更新与关于','Updates & about','检查 Northline 新版本，查看支持与数据来源。','Check for new versions of Northline, get support and view credits.'],
 developer:['开发者','Developer','监视实时性能，录制 Trace 以排查卡顿。','Monitor performance and record traces to investigate slow frames.']
} as const
export type Section=keyof typeof sections
export const groups=[
 ['应用','App',['window','keys']],
 ['游戏与资源','Game & Resources',['paths','minimap','maps']],
 ['系统','System',['about','developer']]
] as const satisfies readonly [string,string,readonly Section[]][]

export function tipPosition(anchor:Pick<DOMRect,'top'|'bottom'|'left'|'right'>,w:number,h:number,viewW:number,viewH:number,controlsLeft=viewW){
 // Prefer the free column between the label and its control.
 if(anchor.right+w+20<=Math.min(viewW,controlsLeft)){
  return {left:anchor.right+10,top:Math.max(10,Math.min((anchor.top+anchor.bottom-h)/2,viewH-h-10))}
 }
 const x=(anchor.left+anchor.right-w)/2
 const y=anchor.bottom+8+h<=viewH-10?anchor.bottom+8:anchor.top-8-h
 return {left:Math.max(10,Math.min(x,viewW-w-10)),top:Math.max(10,Math.min(y,viewH-h-10))}
}

export function keyConflict(keys:readonly string[],index:number,value:string){
 return keys.findIndex((key,i)=>index!==i&&key.toLowerCase()===value.toLowerCase())
}

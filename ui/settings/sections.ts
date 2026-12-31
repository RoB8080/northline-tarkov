export const sections={
 window:['界面与窗口','Interface & window','设置语言、窗口关闭行为与地图工具栏布局。','Choose a language, set the close behavior or reset the map toolbar.'],
 keys:['快捷键','Hotkeys','点击键位后按下新组合，按 Esc 取消录制。','Select a shortcut and press a new combination. Press Esc to cancel.'],
 paths:['游戏目录','Game directories','通过战局日志和截图文件名识别战局与位置。','Northline reads raid logs and screenshot filenames to identify raids and positions.'],
 minimap:['小地图窗口','Minimap window','设置小地图的显示位置和战局中的显隐方式。','Choose where the minimap appears and when it stays visible.'],
 maps:['更新与数据','Updates & Data','检查应用更新，管理游戏数据与地图包。','Check for app updates and manage game data and map packages.'],
 about:['关于','About','查看版本信息、反馈渠道与数据来源。','Version, feedback, support and credits.'],
 developer:['开发者','Developer','监视实时性能，录制 Trace 以排查卡顿。','Monitor performance and record traces to investigate slow frames.']
} as const
export type Section=keyof typeof sections
export const groups=[
 ['应用','App',['window','keys']],
 ['游戏与资源','Game & Resources',['paths','minimap','maps']],
 ['系统','System',['about','developer']]
] as const satisfies readonly [string,string,readonly Section[]][]

export function keyConflict(keys:readonly string[],index:number,value:string){
 return keys.findIndex((key,i)=>index!==i&&key.toLowerCase()===value.toLowerCase())
}

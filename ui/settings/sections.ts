export const sections={
 window:['界面与窗口','Interface & window','设置语言、窗口关闭行为与地图工具栏布局。','Choose a language, set the close behavior or reset the map toolbar.'],
 paths:['游戏目录','Game directories','日志用于识别战局。截图目录可用后自动定位，可在「视图」中关闭。','Logs identify raids. Screenshot positioning starts when the folder is available. Turn it off in View.'],
 maps:['更新与数据','Updates & Data','检查应用更新，管理游戏数据与地图包。','Check for app updates and manage game data and map packages.'],
 about:['关于','About','查看版本信息、反馈渠道与数据来源。','Version, feedback, support and credits.'],
 developer:['开发者','Developer','监视实时性能，录制 Trace 以排查卡顿。','Monitor performance and record traces to investigate slow frames.']
} as const
export type Section=keyof typeof sections
export const groups=[
 ['应用','App',['window']],
 ['游戏与资源','Game & Resources',['paths','maps']],
 ['系统','System',['about','developer']]
] as const satisfies readonly [string,string,readonly Section[]][]

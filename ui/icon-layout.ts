// CSS pixels after projecting an anchor onto the map.
export const iconSize=20
export const documentTileSize=iconSize*3

export function documentFit(w:number,h:number):[number,number,number,number]{
 const scale=(documentTileSize-12)/Math.max(w,h)
 return [(documentTileSize-w*scale)/2,(documentTileSize-h*scale)/2,w*scale,h*scale]
}

export function documentBadge(count=1,withFloor=false){
 if(count<=1)return
 const text='+'+(count-1)
 return {text,x:iconSize/2+1,y:withFloor?-13:-1,w:16+7*(text.length-2),h:12}
}

// Reserve both chips during placement, before any icon is painted.
export function documentFootprint(count=1,floorWidth=0){
 const badge=documentBadge(count,!!floorWidth)
 const w=Math.max(iconSize/2+2,badge?badge.x+badge.w:0,floorWidth?iconSize/2+2+floorWidth:0)
 return {w,h:floorWidth&&badge?16:12,tagX:w-1,tagY:badge?1:-7}
}

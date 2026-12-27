// CSS pixels after projecting an anchor onto the map.
export const iconSize=20
export const documentTileSize=iconSize*3

export function documentFit(w:number,h:number):[number,number,number,number]{
 const scale=(documentTileSize-12)/Math.max(w,h)
 return [(documentTileSize-w*scale)/2,(documentTileSize-h*scale)/2,w*scale,h*scale]
}

export function documentBadge(count=1){
 if(count<=1)return
 const text='+'+(count-1)
 return {text,x:iconSize/2+1,y:-1,w:16+7*(text.length-2),h:12}
}

// Attachments yield to the same projected aperture as the terrain.
export const terrainClip=(point:string,rock=false)=>`
 if(cut.y<0. && cut.x>=2. && cut.z>0. && opening(${point},${rock})>.5)discard;
`

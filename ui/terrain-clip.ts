// Shared by terrain attachments so rocks and vehicles cannot float above a cut.
export const terrainClip=(point:string,height?:string)=>`
 if(cut.y<0. && cut.x>=2. && cut.z>0.){
  vec2 q=${point};
  vec2 uv=(vec2(-q.x,q.y)-rect.xy)/rect.zw;
  if(all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)))&&${height?height+'>texture2D(cutY,uv).g':'texture2D(footprint,uv).a>.5'})discard;
 }`

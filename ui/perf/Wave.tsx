const color=(ms:number)=>ms>33.3?'#ed806a':ms>17?'#e4bd7e':'#81c6a5'
export function Wave({samples}:{samples:number[]}){
 const peak=55
 return <svg className="perfWave" viewBox="0 0 276 50" aria-hidden="true">
  {samples.map((v,i)=><path key={i} stroke={color(v)} strokeWidth="1.8" d={'M'+(1+(100-samples.length+i)*1.95)+' 50v-'+Math.min(peak,v)*49/peak}/>)}
  {[16.7,33.3].map((v,i)=><g key={i} transform={'translate(0 '+(50-v*49/peak)+')'}>
   <path d="M0 0H196" stroke="#e5ddc945" strokeDasharray="3 4"/>
   <text x="275" textAnchor="end" y={i?-1:8} fill="#cec6b7" fontSize="10">{v}ms / {i?30:60}fps</text>
  </g>)}
 </svg>
}

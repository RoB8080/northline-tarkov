import links from '../support.json' with {type:'json'}

export const bolt='M13.7 1.5 3.5 14h7.2l-1.1 8.5L20.5 10h-7.8z'
const providers=[
 ['afdian','https://afdian.com/a/','爱发电支持','Support on Afdian'],
 ['coffee','https://www.buymeacoffee.com/','Buy Me a Coffee','Buy Me a Coffee'],
 ['kofi','https://ko-fi.com/','Ko-fi','Ko-fi']
] as const
export const supportLinks=providers.flatMap(([id,prefix,zh,en])=>{
 const href=links[id]
 return href.startsWith(prefix)&&/^[a-zA-Z0-9_-]+$/.test(href.slice(prefix.length))?[{id,href,zh,en}]:[]
})

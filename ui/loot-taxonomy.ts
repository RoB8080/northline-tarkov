import type {Entry,Pair} from './item-index.ts'

// Only group catalog labels for browsing. Keep item IDs and loot sources untouched.
const roots=new Map<string,Pair>()
function family(zh:string,en:string,...aliases:string[]){
 for(const name of [en,...aliases])roots.set(name,[zh,en])
}
family('交易物品','Barter items','Money')
family('武器','Weapons','Throwable weapon')
family('武器配件','Weapon parts & mods','Magazine','Light & laser devices')
family('装备','Gear','Gear mods','Chest Rig','Helmet Armor','Mask','Vis. observ. device')
family('医疗物品','Medication')
family('饮食补给','Provisions')
family('弹药','Ammo','Ammo packs','Rocket')
family('钥匙','Keys','Mechanical Key','Mechanical keys')
family('情报与特殊','Intel & special','Maps','Audio tapes','Notes','Task items','Special equipment','Other','Battle Pass documents','Secret extraction items')
family('容器','Containers','Event Container','Promo Container','Reward Container','Sealed containers')
const labels=new Map<string,Pair>([
 ['Mechanical Key',['机械钥匙','Mechanical keys']],['Event Container',['活动容器','Event containers']],
 ['Promo Container',['促销容器','Promo containers']],['Reward Container',['奖励容器','Reward containers']],
 ['Rocket',['火箭弹','Rockets']],['Mask',['面罩','Facecovers']],['Chest Rig',['战术胸挂','Tactical rigs']],
 ['Helmet Armor',['头盔部件','Helmet components']],['Magazine',['弹匣','Magazines']],
 ['Battle Pass documents',['通行证文件','Battle Pass documents']],['Throwable weapon',['投掷物','Throwables']],
 ['Others',['其他','Other']]
])
function clean([zh,en]:Pair):Pair{
 return [zh.replace('[!]','').trim(),en.replace('[!]','').trim()]
}
export function browseLabels(i:Entry){
 const raw=clean(i.category),category=labels.get(raw[1])??raw
 const source=['Secure containers','Storage containers'].includes(raw[1])?'Containers':clean(i.group)[1]
 return {group:roots.get(source)??clean(i.group),category}
}

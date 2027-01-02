export type Locale='zh-CN'|'en'
export const localeKey='northline.locale'
export const languageNames={'zh-CN':'中文',en:'English'} as const
export const languageOptions=[['zh-CN',languageNames['zh-CN']],['en',languageNames.en]] as const

export function readLocale(value:unknown,language=typeof window==='undefined'?'zh-CN':navigator.language):Locale{
 if(value==='zh-CN'||value==='en')return value
 return /^zh/i.test(language)?'zh-CN':'en'
}

export function preferredLocale(store:Pick<Storage,'getItem'>){
 try{return readLocale(store.getItem(localeKey))}
 catch{return readLocale(null)}
}

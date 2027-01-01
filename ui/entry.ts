export const welcomeKey='northline.welcome.v1'
export function firstVisit(store:Pick<Storage,'getItem'>,profileKey:string){
 // Include legacy profiles created before the per-mode progress book.
 try{return ![welcomeKey,profileKey,'northline.map.v1.dismissed','northline.journal.v1','northline.game']
  .some(key=>store.getItem(key)!=null)}
 catch{return false}
}

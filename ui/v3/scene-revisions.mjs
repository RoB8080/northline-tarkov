// Each single-scene metadata patch has its own source manifest. The other
// headers and the navigation bundle keep their original collection digest.
// tests/v3.mjs reconstructs the source manifests and checks all members.
export const patchSet={
 id:'factory',
 base:'63bbf69ed7faa1c10c630c869f26d04b1edecd727c8ba4c86ef2540d000f713f',
 source:'7659a635d18cc12ce4073658fbbeff5cfaa697e64fcbe43839f67dc6b137572d',
 streets:'36a6d786cd0d24a553bcb7bfb918ee4ddfc46eed3ef05e28f64e66c902d599d4',
 merged:'9661edf141346885a045bd35c5e3d8d97fae2af31d6bea3669f711d1b85d9937',
 factoryMerged:'553f195c6f7be9abb5c52c3b44e3141f717e904d563a4a28d2702151646edc02'
}

export function navigationRevision(revision,id){
 if(revision===patchSet.merged||revision===patchSet.factoryMerged||
    id===patchSet.id&&revision===patchSet.source||id==='streets'&&revision===patchSet.streets)return patchSet.base
 return revision
}

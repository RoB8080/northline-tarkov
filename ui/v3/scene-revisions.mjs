// A single-scene metadata patch has its own source manifest. The other
// headers and the navigation bundle keep their original collection digest.
// tests/v3.mjs reconstructs both source manifests and checks all members.
export const patchSet={
 id:'factory',
 base:'63bbf69ed7faa1c10c630c869f26d04b1edecd727c8ba4c86ef2540d000f713f',
 source:'7659a635d18cc12ce4073658fbbeff5cfaa697e64fcbe43839f67dc6b137572d',
 merged:'553f195c6f7be9abb5c52c3b44e3141f717e904d563a4a28d2702151646edc02'
}

export function navigationRevision(revision,id){
 if(revision===patchSet.merged||id===patchSet.id&&revision===patchSet.source)return patchSet.base
 return revision
}

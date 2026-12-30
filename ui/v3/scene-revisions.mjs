// Each single-scene metadata patch has its own source manifest. The other
// headers and the navigation bundle keep their original collection digest.
// tests/v3.mjs reconstructs the source manifests and checks all members.
export const patchSet={
 id:'factory',
 base:'63bbf69ed7faa1c10c630c869f26d04b1edecd727c8ba4c86ef2540d000f713f',
 source:'7659a635d18cc12ce4073658fbbeff5cfaa697e64fcbe43839f67dc6b137572d',
 streets:'f1b42c4f18633e6d823d171f09b85ecd2e014d484a4a751b4a9055b221fda3b2',
 orphanStreets:'36a6d786cd0d24a553bcb7bfb918ee4ddfc46eed3ef05e28f64e66c902d599d4',
 customs:'1c1149c05c8c40f679673acffe60f824d3e8e3a7c5e814ff76c4e323b31c84ac',
 roadCustoms:'7099b8c1d9344142e57db975c687a78a7bca13316c16659668b87990372eaf60',
 merged:'a8d96f9cb6e7ffbcf4e95c27b76165ab1422a269b0a465ac69c491536ce13bae',
 roadMerged:'d95358278c0e572aa392a84248a9f46b459b586676ca3af6ec1e55d5aa4ca064',
 shellMerged:'a2c4b99c63ff6bda59fab7c06667f3dc8043ef76e78e3c2388354f04d59aff2c',
 orphanMerged:'9661edf141346885a045bd35c5e3d8d97fae2af31d6bea3669f711d1b85d9937',
 factoryMerged:'553f195c6f7be9abb5c52c3b44e3141f717e904d563a4a28d2702151646edc02'
}

export function navigationRevision(revision,id){
 if(revision===patchSet.merged||revision===patchSet.roadMerged||revision===patchSet.shellMerged||revision===patchSet.orphanMerged||revision===patchSet.factoryMerged||
    id==='customs'&&(revision===patchSet.customs||revision===patchSet.roadCustoms)||
    id===patchSet.id&&revision===patchSet.source||id==='streets'&&(revision===patchSet.streets||revision===patchSet.orphanStreets))return patchSet.base
 return revision
}

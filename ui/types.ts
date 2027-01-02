export type Vec=number[]
export type StairPart={paths:Vec[][][]} & ({low:Vec;high:Vec}|{y:number})
export interface Feature{feature?:string;playable_top_y?:number;state?:string;source?:string;profile?:number[][];profileSamples?:number|null;triangles?:Vec[][];surfaceIndex?:number;coverOrdinal?:number|null;exitY?:number;footing?:number;stairId?:string;stairSource?:'collider'|'navmesh_fallback';parts?:StairPart[];upperLevel?:number;navOnly?:boolean;extrudeM?:number;connect?:string;tower?:string;altitude?:number;baseY?:number;topY?:number;kind:string;group:string;level:number;bid:number;rings:Vec[][]}
export interface TerrainLayout{capTrims?:number[][];legacyEnd?:number;solidStairs?:[number,number][];flightRanges?:[number,number][];wallRanges?:[number,number][];cuts?:[number,number,number,number][];landmarkRanges?:[number,number][];groundVertices:number;stairBodies?:[number,number,number,number,number][];hazards:[number,number][]}
export interface World{id?:string;sections?:import('./sections.ts').Sections;relief?:ArrayBuffer;raster?:{tileSize:number;transform:[number,number,number,number];floors:number[]};terrain?:TerrainLayout;key:string;features:Feature[];bounds:Vec[];author:string;labels:{text:string;zh?:string;position:Vec;size?:number}[];heights:{lo:number;hi:number;a:Vec;b:Vec;floor:number}[]}
export interface Position{x:number;z:number;y:number;floor?:number;bid?:number;yaw?:number}
export interface Actor extends Position{floor:number;bid:number;h:number}
export interface Fix extends Actor{approachFloor?:number;k:number;snap:number}
export type ItemKind='regular'|'quest'
export type ItemJump={id:string;name:string;kind:ItemKind}
export type TaskPin={taskId:string;goalId:string}
export interface Goal extends Position{outline?:Position[];top?:number;bottom?:number;zones?:import('./zones').Region[];preview?:boolean;priority?:boolean;floor_label?:string;uid:string;task:string;objectives:string[];name:string;place:string;floor:number;bid:number;keys:string[];nearby:string[];candidate:boolean}
export interface NavConfig{
 frame:Vec;scale:number;generic:boolean;raster?:number[];bankDivider?:number
 links:{a:Vec;b:Vec}[];fords:{a:Vec;b:Vec}[];portals:Vec[]
 stairs:{bid:number;lower:number;upper:number;a:Vec;b:Vec;note:string}[]
 landings:{bid:number;floor:number;a:Vec;b:Vec;note:string}[]
 bridge?:{feature:number;minX:number;maxX:number}
}
export type Source=string|number|number[]|null
export interface Edge{kind:string;source?:Source;bid:number;line:Vec[]}
export interface Leg{edges:Edge[];cost:number;meters:number}
export interface Result{
 stops:(Fix|null)[];blocked:Goal[];exact:boolean;time:number
 direct:{legs:(Leg&{from:number;to:number})[];meters:number}
}
export type MapEntry={nativeOnly?:boolean;key:string;name:string;scene:string;points:number;stairs:number}
export type Bundle={lootCountsByMode?:Partial<Record<import('./profile').Game,Partial<import('./loot.ts').Counts>>>;exitsByMode?:Partial<Record<import('./profile').Game,import('./extracts').ExitDelta>>;extractFees?:Partial<Record<import('./profile').Game,Record<string,{item:string;count:number}|null>>>;marksByMode?:Partial<Record<import('./profile').Game,Goal[]>>;bosses?:[number,number,number,string][];seasonal?:import('./seasonal.ts').Seasonal[];transits?:ReturnType<typeof import("./transit.ts").transitsFor>;btr?:import('./btr.ts').BtrData;lootCounts:import('./loot.ts').Counts;data:World;cfg:NavConfig;marks:Goal[];spawn:Position;pois:import('./extracts.ts').POI[]}
export type Log={active:string[];done:string[];objectives:string[];at:string|number
 failed?:string[];roots?:string[];events?:number;errors?:number
 status?:'ok'|'error'|'empty'|'missing'|'noMode'|'noEvents'|'unreadable'}
export type ManualStatus='active'|'pending'|'done'
export type Status=ManualStatus|'failed'|'inferredDone'|'branchSettled'|'impossible'
export type TaskCondition={id:string;status:('complete'|'active'|'failed')[];delaySec?:number;delay?:number}
// Raw condition IDs and referenced task IDs are distinct. Unknown condition-specific
// payloads stay intact even when the renderer doesn't interpret them yet.
export type TransitEdge={from:string;to:string;pointIds?:string[];pointTarget?:string;sameRaid?:true;source:'marathon'|'text'}
export type QuestRule={transit?:TransitEdge;exitStatus?:string[];exitName?:string;id:string;type:string;task?:string;status?:TaskCondition['status'];[field:string]:unknown}
export type QuestOutcome=Record<string,unknown[]>
export type QuestLogic={
 availableDelaySecondsMin?:number;availableDelaySecondsMax?:number
 failConditions?:QuestRule[];otherRequirements?:QuestRule[]
 traderRequirements?:{id?:string;requirementType:'level'|'reputation';value:number;compareMethod:string;trader:string}[]
 neededKeys?:{map:string;keys:string[]}[];requiredPrestige?:string;gameMode?:string[]
 kappaRequired?:boolean;lightkeeperRequired?:boolean
 startRewards?:QuestOutcome;finishRewards?:QuestOutcome;failureOutcome?:QuestOutcome
}
export type State={tasks:Record<string,ManualStatus>;skip:string[];checked?:string[];counts?:Record<string,number>}
export type TraderGate={trader:string;type:'level'|'reputation';value:number;op:string}
export type TaskZone={id:string;map:string;position:Position;outline:Position[];top:number;bottom:number;name?:string;size?:unknown;terrainElevation?:number}
export type Task=QuestLogic & {transitChain?:string[];traderId?:string;mapId?:string;wikiLink?:string;factionName:'BEAR'|'USEC'|'Any';gates?:TraderGate[];ll?:number;id:string;name:string;level:number;xp:number;trader:string;parents:TaskCondition[];failsOn?:TaskCondition[];restartable?:true;hasOtherFail?:true;keys:{map:string;items:string[]}[];goals:(QuestRule & {mapIds?:string[];requiredKeys?:(string|string[])[];questItem?:string;zones?:TaskZone[];possibleLocations?:{map:string;positions:Position[]}[];count?:number;items:string[];itemIds:string[];fir?:boolean;optional?:boolean;targets:string[];keys:string[];maps:string[]})[];maps:string[]}
export type Message={bundle?:Bundle;position:Position;goals:Goal[];seq:number}
export type Reply={seq:number;result?:Result;error?:string}

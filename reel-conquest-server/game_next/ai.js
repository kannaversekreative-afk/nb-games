(function(){
'use strict';
const root=(typeof window!=='undefined')?window:globalThis;
const AI=root.RWAI=root.RWAI||{};
AI.GENES=[
['nThr',.02,.6,.22],['nRatio',.1,.8,.4],['aThr',.05,.9,.25],['aRatio',.1,.8,.35],['bigThr',.3,1,.75],['bigRatio',.2,.9,.5],['minAdv',.05,1.5,.2],
['wWeak',-1,3,1.5],['wBorder',-1,3,.5],['wLeader',-1,3,0],['wHuman',-1,2,.4],['wRevenge',-1,3,2],['wSize',-2,2,-.5],['noise',0,1,.4],
['boatP',0,.6,.12],['boatRatio',.1,.6,.3],['buildP',0,1,.25],
['bCity',0,1,.6],['bPort',0,1,.8],['bFactory',0,1,.5],['bPost',0,1,.3],['bSam',0,1,.05],['bSilo',0,1,.2],['bWarship',0,1,.1],['bArtillery',0,1,.05],
['reserve',0,.8,0],['nukeMul',.5,3,1],['nukeP',0,1,.35],
['allyP',0,.4,.05],['allyAcc',0,2.5,.6],['betrayT',.3,1.2,1.2],['betrayR',.5,4,2],['defend',0,.6,0],['endPush',0,1.5,0]
];
AI.decode=function(arr){ const w={}; AI.GENES.forEach((g,i)=>{ const v=arr&&arr[i]!==undefined?arr[i]:(g[3]-g[1])/(g[2]-g[1]); w[g[0]]=g[1]+(g[2]-g[1])*Math.max(0,Math.min(1,v)); }); return w; };
AI.defaults=function(){ return AI.GENES.map(g=>(g[3]-g[1])/(g[2]-g[1])); };
AI.TRIBE={nThr:.3,nRatio:.3,aThr:.95,aRatio:.2,bigThr:1.01,bigRatio:.3,minAdv:1.5,wWeak:1,wBorder:1,wLeader:0,wHuman:0,wRevenge:2,wSize:-1,noise:.5,boatP:0,boatRatio:.2,buildP:0,bCity:0,bPort:0,bFactory:0,bPost:0,bSam:0,bSilo:0,bWarship:0,bArtillery:0,reserve:0,nukeMul:9,nukeP:0,allyP:0,allyAcc:99,betrayT:9,betrayR:9,defend:0,endPush:0};
// TRAINED-WEIGHTS (replaced by training output)
AI.TRAINED=AI.TRAINED||null;
})();

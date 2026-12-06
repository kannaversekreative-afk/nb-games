// Deterministic math for the simulation: only + - * / and sqrt (all IEEE-exact),
// so every browser and the server produce bit-identical results.
(function(){
'use strict';
const ROOT=(typeof window!=='undefined')?window:globalThis;
const N=ROOT.Math;
const buf=new DataView(new ArrayBuffer(8));
const LN2_HI=6.93147180369123816490e-01, LN2_LO=1.90821492927058770002e-10, INV_LN2=1.44269504088896338700e+00;
function pow2i(k){ // exact 2^k for integer k in normal range
  if(k>1023) return Infinity; if(k<-1022){ let v=1; for(let i=0;i>k;i--) v*=0.5; return v; }
  buf.setUint32(0,(k+1023)<<20>>>0); buf.setUint32(4,0); return buf.getFloat64(0);
}
function exp(x){
  if(x!==x) return NaN; if(x>709.78) return Infinity; if(x<-745.13) return 0;
  const k=N.round(x*INV_LN2); const hi=x-k*LN2_HI, lo=k*LN2_LO; const r=hi-lo;
  // Taylor to degree 14 on |r|<=0.35
  let s=1, t=1; for(let i=1;i<=14;i++){ t=t*r/i; s+=t; }
  return s*pow2i(k);
}
function log(x){
  if(x!==x||x<0) return NaN; if(x===0) return -Infinity; if(x===Infinity) return Infinity;
  buf.setFloat64(0,x); let hi=buf.getUint32(0); let e=((hi>>>20)&0x7ff);
  if(e===0){ x*=18014398509481984; buf.setFloat64(0,x); hi=buf.getUint32(0); e=((hi>>>20)&0x7ff)-54; } // subnormal
  let ex=e-1023; buf.setUint32(0,(hi&0x800fffff)|(1023<<20)); let m=buf.getFloat64(0); // m in [1,2)
  if(m>1.4142135623730951){ m*=0.5; ex+=1; }
  const s=(m-1)/(m+1), s2=s*s; let term=s, sum=0;
  for(let i=1;i<=31;i+=2){ sum+=term/i; term*=s2; }
  return 2*sum+ex*LN2_LO+ex*LN2_HI;
}
function pow(x,y){
  if(y===0) return 1; if(x!==x||y!==y) return NaN;
  if(y===N.floor(y)&&N.abs(y)<=64){ let b=y<0?1/x:x, n=N.abs(y), r=1; while(n){ if(n&1) r*=b; b*=b; n>>=1; } return r; }
  if(x===0) return y>0?0:Infinity; if(x<0) return NaN;
  return exp(y*log(x));
}
const PIO2_HI=1.57079632673412561417e+00, PIO2_LO=6.07710050650619224932e-11;
function sincos(x,wantCos){
  if(!isFinite(x)) return NaN;
  const k=N.round(x/1.5707963267948966); const r=(x-k*PIO2_HI)-k*PIO2_LO; const r2=r*r;
  let s=r, ts=r; for(let i=1;i<=9;i++){ ts*=-r2/((2*i)*(2*i+1)); s+=ts; }
  let c=1, tc=1; for(let i=1;i<=9;i++){ tc*=-r2/((2*i-1)*(2*i)); c+=tc; }
  const q=((k%4)+4)%4 + (wantCos?1:0);
  switch(q%4){ case 0: return s; case 1: return c; case 2: return -s; default: return -c; }
}
const sin=x=>sincos(x,false), cos=x=>sincos(x,true);
const SQ3=1.7320508075688772, PI6=0.5235987755982989, PI2=1.5707963267948966, PI=3.141592653589793;
function atan(t){
  if(t!==t) return NaN; let neg=false; if(t<0){ neg=true; t=-t; }
  let inv=false; if(t>1){ t=1/t; inv=true; }
  let add=0; if(t>0.2679491924311227){ t=(t*SQ3-1)/(SQ3+t); add=PI6; }
  const t2=t*t; let term=t, sum=0; for(let i=1;i<=41;i+=2){ sum+=term/i; term*=-t2; }
  let r=sum+add; if(inv) r=PI2-r; return neg?-r:r;
}
function atan2(y,x){
  if(x!==x||y!==y) return NaN;
  if(x>0) return atan(y/x);
  if(x<0) return y>=0?atan(y/x)+PI:atan(y/x)-PI;
  return y>0?PI2:y<0?-PI2:0;
}
function hypot(a,b,c){ return c===undefined?N.sqrt(a*a+b*b):N.sqrt(a*a+b*b+c*c); }
const D={};
for(const k of Object.getOwnPropertyNames(N)) D[k]=N[k];
Object.assign(D,{exp,log,pow,sin,cos,atan,atan2,hypot,
  tan:x=>sin(x)/cos(x), tanh:x=>{ const e=exp(2*x); return (e-1)/(e+1); }, log2:x=>log(x)/LN2_HI/(1+LN2_LO/LN2_HI), log10:x=>log(x)/2.302585092994046,
  cbrt:x=>x<0?-pow(-x,1/3):pow(x,1/3), expm1:x=>exp(x)-1, log1p:x=>log(1+x)});
ROOT.DMATH=D;
})();

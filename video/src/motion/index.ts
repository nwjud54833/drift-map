export const p=(f:number,a:number,b:number)=>Math.min(1,Math.max(0,(f-a)/(b-a)));
export const mix=(a:number,b:number,u:number)=>a+(b-a)*u;
export function t(f:number,a:number,b:number){const u=p(f,a,b);return u*u*u*(10+u*(-15+6*u))}
export function out(f:number,a:number,b:number){const u=p(f,a,b);return (1-2**(-8*u))/(1-2**-8)}
export const pos=(left:number,top:number)=>({position:'absolute' as const,left,top});
export function settle(f:number,start:number,duration:number){
 const x=9*p(f,start,start+duration);
 return (1-(1+x)*Math.exp(-x))/(1-10*Math.exp(-9));
}

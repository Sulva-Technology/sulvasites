// The cartoon customers in the shorts. `s` is the size; the mouth is returned so it can turn down.
import { el } from "/lib.js";
const skin=["#5a3420","#7a4a2c","#40261a","#8a5632","#6a3d24"];
export const cloth=["#2f7de0","#e4573d","#39a36b","#f3efe6","#a44bd0","#ff8fb1","#17324f"];
export const person=(par,i,s=1)=>{const p=el(par,"","",{width:110*s+"px",height:150*s+"px"});const c=skin[i%5],h=i%4;el(p,"","",{left:5*s+"px",top:96*s+"px",width:100*s+"px",height:70*s+"px",borderRadius:`${46*s}px ${46*s}px 0 0`,background:cloth[(i*3)%7]});
  if(h===0)el(p,"","",{left:14*s+"px",top:0,width:82*s+"px",height:82*s+"px",borderRadius:"50%",background:"#15100e"});if(h===2)el(p,"","",{left:8*s+"px",top:-4*s+"px",width:94*s+"px",height:60*s+"px",borderRadius:"50% 50% 30% 30%",background:cloth[(i+2)%7]});
  const f=el(p,"","",{left:22*s+"px",top:18*s+"px",width:66*s+"px",height:80*s+"px",borderRadius:"46%",background:c});if(h===1||h===3)el(p,"","",{left:20*s+"px",top:10*s+"px",width:70*s+"px",height:34*s+"px",borderRadius:"50% 50% 20% 20%",background:"#15100e"});
  [18,40].forEach(x=>el(f,"","",{left:x*s+"px",top:34*s+"px",width:9*s+"px",height:11*s+"px",borderRadius:"50%",background:"#fff"}));const m=el(f,"","",{left:22*s+"px",top:58*s+"px",width:22*s+"px",height:10*s+"px",borderBottom:`${5*s}px solid #2a120b`,borderRadius:"0 0 50% 50%"});return{p,m}};

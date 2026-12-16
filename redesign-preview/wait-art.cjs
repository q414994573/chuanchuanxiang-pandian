'use strict';
// Original 川川香 orbit and noodle designs, scaled for phone rendering.
function orbit(canvas,t){
 const ctx=canvas.getContext('2d');
 if(!ctx)return;
 const tau=2*Math.PI,sin=Math.sin,cos=Math.cos;
 ctx.resetTransform();ctx.clearRect(0,0,760,760);
 ctx.translate(380,380);ctx.scale(760/584,760/584);ctx.translate(-200,-200);
 function pt(p){
  const theta=tau*p, cc=cos(theta);
  return [200+148*sin(theta),222-148*cc-59*Math.pow(Math.max(0,cc),3.5)];
 }
 ctx.lineCap='round';ctx.lineJoin='round';
 function ribbon(a,b,begin,end,startW,finalW,color,n=100){
  let last=pt(a);
  for(let i=1;i<=n;i++){
   let k=i/n;let co=pt(a+(b-a)*k);
   ctx.beginPath();ctx.moveTo(...last);ctx.lineTo(...co);
   ctx.lineWidth=startW+(finalW-startW)*k;
   ctx.strokeStyle=color;ctx.globalAlpha=begin+(end-begin)*k*k;ctx.stroke();last=co;
  }
 }
 let head=t+.146;
 let [x,y]=pt(head);
 function shine(x,y,r,g){
  let grad=ctx.createRadialGradient(x,y,0,x,y,r);
  for(const [s,color] of g)grad.addColorStop(s,color);
  ctx.fillStyle=grad;ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill();
 }
 ctx.globalAlpha=1;
 for(let i=16;i>=0;i--){
  const p=pt(head-i*.012);
  const bright=1-i/17;
  ctx.globalAlpha=bright*.35;
  shine(...p,38,[[0,'#ff3b49bd'],[.43,'#ff45544a'],[1,'#ff484900']]);
 }
 ctx.globalAlpha=1;
 shine(x,y,47,[[0,'#ff111d99'],[.38,'#ff36483a'],[1,'#ff525000']]);
 ribbon(head-.36,head,.0005,.88,.4,5.3,'#eb132f',130);
 ribbon(head-.092,head,.0,.94,.55,2.7,'#ffb180',36);
 ctx.globalAlpha=1;
 shine(x,y,12,[[0,'#fffedb'],[.35,'#ffefc4'],[.5,'#ff7460f0'],[1,'#f4142600']]);
 ctx.beginPath();ctx.fillStyle='#fffcec';ctx.arc(x,y,3.8,0,tau);ctx.fill();
}
const TAU=Math.PI*2,s=Math.sin,c=Math.cos;
const start='<svg class="ccx-bowl" width="240" height="240" viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg">';
const defs=`<defs>
 <linearGradient id="redLacquer" x1="0" x2="1" y1="0" y2=".24">
 <stop stop-color="#9D0B21"/><stop offset=".12" stop-color="#C70E24"/><stop offset=".34" stop-color="#E92230"/><stop offset=".68" stop-color="#C60E22"/><stop offset="1" stop-color="#91051D"/></linearGradient>
 <linearGradient id="inside" x2="0" y2="1"><stop stop-color="#F1C09D"/><stop offset=".56" stop-color="#FFF8DE"/><stop offset="1" stop-color="#FFDBAA"/></linearGradient>
 <linearGradient id="broth" x2=".55" y2=".92"><stop stop-color="#BB1520"/><stop offset=".5" stop-color="#F74D17"/><stop offset="1" stop-color="#FF9027"/></linearGradient>
 <linearGradient id="chop"><stop stop-color="#750C15"/><stop offset=".64" stop-color="#91141C"/><stop offset=".66" stop-color="#EBAD54"/><stop offset=".69" stop-color="#FFC774"/><stop offset=".70" stop-color="#CA1828"/><stop offset=".95" stop-color="#C81821"/><stop offset="1" stop-color="#A50E23"/></linearGradient>
 <linearGradient id="nood" x2="0.4" y2="1"><stop stop-color="#FFF3AA"/><stop offset=".52" stop-color="#FFD166"/><stop offset="1" stop-color="#FFA72E"/></linearGradient>
 <linearGradient id="steam" x2="0" y2="1"><stop stop-color="#FFC6A3" stop-opacity=".2"/><stop offset=".6" stop-color="#E6402C"/><stop offset="1" stop-color="#D72729" stop-opacity=".5"/></linearGradient>
 <radialGradient id="shadow"><stop stop-color="#85232A" stop-opacity=".24"/><stop offset="1" stop-color="#BE3826" stop-opacity="0"/></radialGradient>
 <clipPath id="belly"><path d="M25 133 Q36 201 115 206 Q191 205 204 133 Q128 159 25 133"/></clipPath>
 </defs>`;
const base=`<ellipse cx="115" cy="213" rx="83" ry="11.4" fill="url(#shadow)"/>
 <rect x="82" y="192" width="65" height="18" rx="6" fill="#9D051B"/>
 <path d="M85 203 Q114 209 144 203" stroke="#FFD792" stroke-width="2.4" stroke-linecap="round"/>
 <path d="M25 133 Q36 201 115 206 Q191 205 204 133Z" fill="url(#redLacquer)"/>
 <ellipse cx="114.5" cy="132" rx="92" ry="19" fill="#B40920"/>
 <ellipse cx="114.5" cy="132" rx="87.4" ry="15.5" fill="url(#inside)"/>
 <ellipse cx="114.5" cy="134.7" rx="84.7" ry="12.6" fill="url(#broth)"/>`;
const front=`<path d="M25 132C29 154 202 154 204 132" stroke="#9C0D18" stroke-width="8.8" stroke-linecap="round"/>
 <path d="M25 131C29 153 202 153 204 131" stroke="#E5222D" stroke-width="6.2" stroke-linecap="round"/>
 <path d="M28 132C39 150 196 150 201 132" stroke="#FFEACA" stroke-width="2.9" stroke-linecap="round"/>
 <g clip-path="url(#belly)">
 <path d="M24 155 L42 160 L44 171 L56 174 L54 163 L68 165 L69 176 L83 177.5 L82 166.8 L97 168 L97.6 178.5 L112 179 L112 168.4 L126 168.3 L125.6 178.8 L140 178 L141 167.4 L155 166 L154 176.3 L167 174.9 L169 164.4 L182 162 L180 172.2 L192 169 L195 158.4 L208 155" stroke="#FFF3D9" stroke-width="4.3" stroke-linejoin="round"/>
 <path d="M36 144 Q43 185 95 199 Q62 187 55 149" opacity=".13" fill="#FFE1A6"/>
 <path d="M206 139Q185 189 136 201L197 197L209 147" fill="#600025" opacity=".25"/>
 </g>`;
function stick(l){
 return `<g class="ccx-stick"><path d="M0 -2.65 L${l} -4 Q${l+3} -4 ${l+3} 0Q${l+3} 4 ${l} 4 L0 2.65 Q-4 0 0 -2.65" fill="url(#chop)"/><path d="M${l-20} -3.8v7.6 M${l-15} -3.8v7.6" stroke="#FFC971" stroke-width="2.1"/></g>`
}
function noodle(x,y,phase,i){
 const h=138-y, mx=x+1.7*s(phase*2+i),w=5+2.1*c(phase*2+i);
 const p=`M${x-2} ${y+2} Q${x} ${y-4.2} ${x+2.4} ${y+2} C${x+w} ${y+h*.245} ${mx-w} ${y+h*.29} ${mx+1} ${y+h*.52} S${x+1-w} ${y+h*.83} ${x-1} 137 Q${x+4} 142 ${x+8} 138`;
 return p;
}
function greens(){
 return `<g class="ccx-greens">
 <path d="M91 136C64 134 46 124 49 111C51 103 60 108 65 111C62 96 78 97 81 108L91 136" fill="#28744A"/>
 <path d="M87 137 Q46 131 43 117 C43 108 51 110 58 110 C54 99 67 99 71 109 C82 106 86 122 87 137" fill="#5E9B43"/>
 <path d="M86 137 Q71 126 57 115 M69 124 L66 111 M68 124 L57 123" stroke="#C4D779" stroke-width="3" stroke-linecap="round"/>
 <g transform="translate(160 125) rotate(14)">
 <ellipse rx="21" ry="14.8" fill="#82331A"/>
 <ellipse rx="20" ry="13" cy="-2" fill="#BD5527"/>
 <path d="M-11 -9 Q0 -4 11 -8 L4 -2 L12 5 L0 2 L-12 5 L-5 -2Z" fill="#FFE3A0"/>
 </g>
 <path d="M44 132 Q54 133 57 135 M68 138 L72 139 M164 140 L175 137" stroke="#FFD795" stroke-width="3" stroke-linecap="round"/>
 <g stroke="#7BB037" stroke-width="3.3"><ellipse cx="83" cy="137" rx="4.3" ry="2.8"/><ellipse cx="151" cy="136" rx="4.5" ry="3.2"/></g>
 <path d="M171 130 Q189 127 190 106 Q175 115 171 130" fill="#CE0C0E"/>
 <path d="M189 109l4 -5" stroke="#3B783C" stroke-width="3.4" stroke-linecap="round"/>
 </g>`
}

// Keep the bowl, gradients and garnish mounted. Only move the steam,
// chopsticks and noodle control points while a report is actually loading.
function bowl(target){
 const trails=[[58,107,.15,1],[73,111,.6,.66],[157,109,.42,1.2],[175,115,.02,.68]]
  .flatMap(([x,y,lead,k])=>[[x,y,lead,k],[x,y,lead+.5,k*.8]]);
 const vapour='<path class="ccx-vapour" d="M0 0 C9 -12 -13 -20 -4 -35 Q-2 -38 0 -41 Q-5 -31 2 -23 C9 -15 10 -7 0 0" fill="url(#steam)"/>';
 const strand='<path class="ccx-strand" stroke="#E3861E" stroke-width="7.3" stroke-linecap="round"/><path class="ccx-strand" stroke="url(#nood)" stroke-width="5.25" stroke-linecap="round"/>';
 target.innerHTML=start+defs+vapour.repeat(trails.length)+base+greens()+stick(145)+strand.repeat(5)+stick(148)+front+'</svg>';
 const steam=target.querySelectorAll('.ccx-vapour'),sticks=target.querySelectorAll('.ccx-stick'),strands=target.querySelectorAll('.ccx-strand'),leaf=target.querySelector('.ccx-greens');
 return t=>{
  const a=t*TAU,u=(1+c(a-.85))/2,lift=u*u*(3-2*u),x=79+3.7*s(a-.38),y=99-41*lift;
  const theta=-13.5-2.9*lift;
  trails.forEach(([x0,y0,lead,k],i)=>{
   const p=(2*t+lead)%1;
   steam[i].setAttribute('opacity',.65*s(Math.PI*p)**1.3);
   steam[i].setAttribute('transform',`translate(${x0+3*s(p*TAU)} ${y0-p*38}) scale(${k} ${k*(.68+.55*p)})`);
  });
  leaf.setAttribute('transform',`translate(0 ${1.1*s(2*a)})`);
  sticks[0].setAttribute('transform',`translate(${x+1} ${y-3}) rotate(${theta})`);
  sticks[1].setAttribute('transform',`translate(${x-3} ${y+5}) rotate(${-8.3-1.9*lift})`);
  for(let i=0;i<5;i++){
   const dx=12+i*9.5;
   const path=noodle(x+dx,y-3+dx*Math.tan(theta*Math.PI/180),a,i);
   strands[2*i].setAttribute('d',path);
   strands[2*i+1].setAttribute('d',path);
  }
 };
}
module.exports={orbit,bowl};

// A flight at the start and three more later. Reports how evenly the window moves.
const {app}=require('electron');const fix=process.env.FIX==='1';const s=Number(process.env.S);
const q=[1,2,4,5,10,20].find(q=>Math.abs(s*q-Math.round(s*q))<1e-9);
const tall=h=>{if(!fix||q===1)return h;for(let n=h;n<h+40;n++)if(Math.abs(((n*s)%1)-1/q)<1e-6)return n;return h};
app.on('browser-window-created',(_,w)=>{const log=[];const sb=w.setBounds.bind(w);let ground=null;
 w.setBounds=(b)=>{ground??=b.y;const h=b.y===ground?b.height:tall(b.height);const t=performance.now();sb({...b,y:b.y-(h-b.height),height:h});log.push([t,b.y,performance.now()-t,w.getBounds().height])};
 let resizes='';w.webContents.on('console-message',(e)=>{if(e.message.startsWith('rz'))resizes=e.message});
 w.webContents.on('dom-ready',()=>w.webContents.executeJavaScript(`(()=>{let n=0;addEventListener('resize',()=>n++);setInterval(()=>console.log('rz',n),500)})()`));
 let last=performance.now();const blocks=[];setInterval(()=>{const t=performance.now();if(t-last>60)blocks.push([Math.round(last),Math.round(t-last)]);last=t},5);
 const report=(name)=>{let gap=0,jump=0,slow=0,at=0;for(let i=1;i<log.length;i++){const d=log[i][0]-log[i-1][0];const flying=log[i-1][1]!==ground;if(!flying)continue;if(d>gap){gap=d;at=log[i-1][1]}slow=Math.max(slow,log[i][2])}
  for(let i=1,acc=0;i<log.length;i++){if(log[i-1][1]===ground||log[i][1]<log[i-1][1])continue;acc=log[i][0]-log[i-1][0]<3?acc+log[i][1]-log[i-1][1]:log[i][1]-log[i-1][1];jump=Math.max(jump,acc)}
  console.log('R',`S=${s} FIX=${fix}`,name,'moves',log.length,'maxgap',gap.toFixed(0),'aty',at,'maxjump',jump,'slowestSet',slow.toFixed(1),'heights',[...new Set(log.map(l=>l[3]))].join('/'),resizes,'mainblocks',JSON.stringify(blocks));log.length=0;blocks.length=0};
 setTimeout(()=>{report('start');let i=0;const go=()=>{if(i===3){app.exit(0);return}w.webContents.send('pet:preview','start',{name:'fly',contact:1});setTimeout(()=>{report('preview'+(++i));go()},2600)};go()},4500)});

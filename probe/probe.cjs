const {app,screen}=require('electron');const t0=performance.now();
app.on('browser-window-created',(_,w)=>{const log=[];const sb=w.setBounds.bind(w);
 w.setBounds=(b)=>{sb(b);const g=w.getBounds();log.push([performance.now()-t0,b.y,g.y,g.width,g.height])};
 w.webContents.on('console-message',(e)=>console.log('PAGE',e.message));
 w.webContents.on('dom-ready',()=>w.webContents.executeJavaScript(`(()=>{let p=performance.now();const g=[];let n=0;console.log('vis',document.visibilityState);document.addEventListener('visibilitychange',()=>console.log('vis',document.visibilityState,performance.now()));const f=()=>{const t=performance.now();n++;if(t-p>40)g.push([Math.round(p),Math.round(t-p)]);p=t;requestAnimationFrame(f)};f();setTimeout(()=>console.log('raf',n,JSON.stringify(g)),5500)})()`));
 setTimeout(()=>{let p=null;console.log('DISPLAY',JSON.stringify(screen.getPrimaryDisplay().bounds),JSON.stringify(w.getBounds()));for(const [t,y,...g] of log){console.log('Y',t.toFixed(0),p?(t-p[0]).toFixed(0):'-',y,p?y-p[1]:'-',g.join(','));p=[t,y]}app.exit(0)},8000)});

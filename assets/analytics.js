/* ===== Analytics (the approved Pulse Bento page): data model + renderers (theme-agnostic; styling lives in CSS) =====
   Figures here are a sample model until the CRM has enough history to drive them. */
(function(){
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
function rng(seed){let s=seed%2147483647;if(s<=0)s+=2147483646;return()=>(s=s*16807%2147483647)/2147483647}
const inr=n=>{n=Math.round(n);const a=Math.abs(n),s=n<0?'−':'';if(a>=1e7)return s+'₹'+(a/1e7).toFixed(2)+' Cr';if(a>=1e5)return s+'₹'+(a/1e5).toFixed(2)+' L';return s+'₹'+a.toLocaleString('en-IN')};
const fmtN=n=>Math.round(n).toLocaleString('en-IN');
const smooth=pts=>{if(pts.length<2)return'';let d=`M${pts[0][0]},${pts[0][1]}`;for(let i=0;i<pts.length-1;i++){const p0=pts[i-1]||pts[i],p1=pts[i],p2=pts[i+1],p3=pts[i+2]||p2,t=.16;d+=` C${p1[0]+(p2[0]-p0[0])*t},${p1[1]+(p2[1]-p0[1])*t} ${p2[0]-(p3[0]-p1[0])*t},${p2[1]-(p3[1]-p1[1])*t} ${p2[0]},${p2[1]}`}return d};
function countUp(el,to,fmt,dur=900){if(reduce){el.textContent=fmt(to);return}const t0=performance.now();(function f(t){const p=Math.max(0,Math.min(1,(t-t0)/dur)),e=1-Math.pow(1-p,3);el.textContent=fmt(to*e);if(p<1)requestAnimationFrame(f)})(t0)}
function toast(m){window.Shell?Shell.toast(m):0}

const PERIODS={
 '7D':{n:7,label:'last 7 days',scale:.23,seed:11,x:i=>['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]},
 '30D':{n:30,label:'last 30 days',scale:1,seed:23,x:i=>'Day '+(i+1)},
 '90D':{n:30,label:'last 90 days',scale:3.1,seed:37,x:i=>'Day '+(i*3+1)},
 '12M':{n:12,label:'last 12 months',scale:12.4,seed:53,x:i=>['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][i]}};
let CUR=null,PKEY='30D';const STATE={sort:{},done:{}};

function model(key){
 const P=PERIODS[key],r=rng(P.seed),n=P.n,target=4800000*P.scale;
 let cum=0,cp=0;const rev=[],pipe=[],tgt=[];
 for(let i=0;i<n;i++){const tr=.82+.5*(i/n);cum+=(target/n)*tr*(.55+r()*.7)*.86;cp+=(target/n)*(1.15+r()*.5);rev.push(cum);pipe.push(cp);tgt.push(target*(i+1)/n)}
 const revenue=rev[n-1],prevRev=revenue/(1.04+r()*.08);
 const leads=Math.round(412*P.scale*(.95+r()*.1)),prevLeads=Math.round(leads/(1.09+r()*.05));
 const conv=17.2+r()*2.2,prevConv=conv+1.6+r(),cycle=Math.round(31+r()*5),prevCycle=cycle-3;
 const won=Math.max(1,Math.round(leads*conv/100)),neg=Math.round(won/.58),prop=Math.round(neg/.67),qual=Math.min(leads-1,Math.round(prop/.7));
 const avgDeal=revenue/won,prevAvg=prevRev/Math.max(1,Math.round(prevLeads*prevConv/100));
 const spark=k=>Array.from({length:16},(_,i)=>40+Math.sin(i/2.2+k)*11+i*(k%2?1.5:-.3)+r()*9);
 const funnel=[{n:'Leads captured',v:leads,b:null},{n:'Qualified',v:qual,b:72},{n:'Proposal sent',v:prop,b:74},{n:'Negotiation',v:neg,b:72},{n:'Closed-won',v:won,b:68}];
 funnel.forEach((s,i)=>{if(i){s.conv=s.v/funnel[i-1].v*100;const gapc=Math.max(0,s.b-s.conv)/100;s.lost=funnel[i-1].v*gapc*(won/s.v)*avgDeal}else s.conv=100});
 const delta=revenue-prevRev,exp=revenue*.05,churn=prevRev*.06,disc=revenue*.04,newb=delta-exp+churn+disc;
 const bridge=[{n:'Prior period',v:prevRev,t:'total'},{n:'New business',v:newb,t:'d'},{n:'Expansion',v:exp,t:'d'},{n:'Churn',v:-churn,t:'d'},{n:'Discounts',v:-disc,t:'d'},{n:'This period',v:revenue,t:'total'}];
 const resp=[{b:'< 5 min',share:12,win:31},{b:'5–15 min',share:18,win:26},{b:'15–60 min',share:27,win:17},{b:'1–4 hrs',share:25,win:9},{b:'> 4 hrs',share:18,win:4}];
 const srcDef=[['Website forms',.31,62,21.4,1,1800],['WhatsApp',.24,58,19.8,.9,900],['Referrals',.13,71,34.6,1.25,600],['Instagram ads',.18,34,7.9,.8,5200],['Cold outreach',.09,29,9.2,1.1,3400],['Walk-ins',.05,66,26.1,.85,300]];
 let raw=srcDef.map(s=>leads*s[1]*s[3]/100*s[4]);const k=revenue/raw.reduce((a,b)=>a+b,0);
 const sources=srcDef.map((s,i)=>{const l=Math.round(leads*s[1]),w=l*s[3]/100,rv=raw[i]*k*avgDeal/avgDeal;return{src:s[0],leads:l,qual:s[2],win:s[3],cac:s[5],rev:rv,roi:rv/Math.max(1,l*s[5])}});
 const repDef=[['Aarav Mehta',.24,12,27,.27,1.12],['Diya Nair',.22,18,22,.24,1.03],['Rohan Iyer',.2,41,17,.19,.84],['Sneha Rao',.19,58,15,.17,.71],['Kabir Shah',.15,96,11,.13,.52]];
 const reps=repDef.map(x=>({rep:x[0],leads:Math.round(leads*x[1]),resp:x[2],win:x[3],rev:revenue*x[4],q:x[5]*100}));
 const sc=revenue/3964000;
 const deals=[['Greenleaf Organics','Proposal',420000,26,'Rohan Iyer','No next step'],['Nexa Logistics','Negotiation',880000,17,'Sneha Rao','Awaiting pricing reply'],['Blue Orchid Spa','Proposal',310000,19,'Kabir Shah','No next step'],['Vista Realty','Negotiation',640000,12,'Rohan Iyer','Follow-up overdue'],['Urban Brew Co.','Qualified',150000,14,'Kabir Shah','Never contacted twice'],['Helix Pharma','Negotiation',1250000,11,'Sneha Rao','Legal review stuck'],['Zen Fitness','Proposal',280000,10,'Diya Nair','Opened 4×, no reply']].map(d=>({deal:d[0],stage:d[1],val:d[2]*sc,idle:d[3],owner:d[4],issue:d[5]}));
 const rc=rng(P.seed*3),cohort=['Jul','Aug','Sep','Oct','Nov','Dec'].map((c,i)=>({c,v:[100,...[88,79,72,67,63].slice(0,5-i).map(x=>Math.round(x+(rc()-.5)*6-i*.6))]}));
 return{P,key,n,rev,pipe,tgt,revenue,prevRev,target,leads,prevLeads,conv,prevConv,cycle,prevCycle,won,avgDeal,prevAvg,funnel,bridge,resp,sources,reps,deals,cohort,
  sparks:[0,1,2,3,4,5,6,7].map(spark),
  loss:[['Price too high',31],['Chose a competitor',22],['No response / ghosted',19],['Bad timing',12],['No budget',10],['Other',6]],
  heat:(()=>{const h=rng(P.seed*7),o=[];for(let d=0;d<7;d++){o.push([]);for(let hr=8;hr<20;hr++){let v=14+h()*20;if(hr>=18)v+=34+h()*24;if(d>=5)v+=22+h()*18;if(hr===13)v+=14;o[d].push(Math.round(Math.min(95,v)))}}return o})()};
}

/* ---------- gaps ---------- */
function buildGaps(m){
 const pace=m.revenue/m.target*100,slow=m.resp.slice(3).reduce((a,b)=>a+b.share,0);
 const G=[
 {t:'First-response time',act:47,tgt:15,u:' min',inv:true,risk:m.revenue*.19,owner:'Sales ops',eff:'Low',up:'+₹'+'',
  why:`${slow}% of leads wait over an hour for a first reply. They win at 4–9% versus 26–31% when answered inside 15 minutes.`,
  fix:['Auto-send a WhatsApp acknowledgement within 60 seconds of any form or ad lead','Round-robin routing with a 10-minute SLA; escalate to a manager if untouched','Cover 6–9 PM and Sundays: the heatmap shows replies are slowest then']},
 {t:'Negotiation → won',act:m.funnel[4].conv,tgt:68,u:'%',risk:m.revenue*.14,owner:'Sales lead',eff:'Medium',
  why:'42% of negotiations die without a decision. Deals with no deadline and no named decision-maker drift and go cold.',
  fix:['Attach a 7-day validity to every proposal and quote','Capture the decision-maker and budget before entering Negotiation','Hold a weekly deal review on anything over ₹5 L']},
 {t:'Follow-up completion',act:61,tgt:90,u:'%',risk:m.revenue*.11,owner:'All reps',eff:'Low',
  why:'39% of planned follow-ups never happen. Most deals are lost by silence, not by a "no".',
  fix:['Require a dated next action before any deal can be saved','Send a 9 AM digest of overdue tasks to each rep','Weekly sweep: no next action means reassign or close-lost']},
 {t:'Instagram-ads lead quality',act:7.9,tgt:15,u:'%',risk:m.revenue*.08,owner:'Marketing',eff:'Medium',
  why:'18% of leads, 7.9% win rate, and the highest cost per lead of any source. It returns less than ₹1 per ₹1 spent. You are paying for volume, not buyers.',
  fix:['Add budget and timeline questions to the lead form','Move 30% of spend into referral incentives (34.6% win rate)','Retarget only viewers who watched 50% or more']},
 {t:'Stalled deals',act:23,tgt:8,u:'',inv:true,risk:m.revenue*.07,owner:'Sales lead',eff:'Low',
  why:'Deals idle for 10+ days inflate the pipeline and hide the true forecast.',
  fix:['Run a revive-or-release sprint: one real touch per stalled deal this week','Auto-tag at 7 idle days, auto-archive at 30','Offer a time-limited incentive on the five biggest']},
 {t:'Rep response spread',act:96,tgt:30,u:' min',inv:true,risk:m.revenue*.05,owner:'Sales lead',eff:'Medium',
  why:'Your slowest rep answers in 96 min and wins 11% of leads; your fastest answers in 12 min and wins 27%.',
  fix:['Pair the slowest rep with the fastest for two weeks','Route new leads by availability, not alphabetically','Publish response-time rank on the team board']}];
 G.forEach(g=>{const q=g.inv?g.tgt/g.act:g.act/g.tgt;g.ratio=Math.min(1,q);g.sev=q<.5?'critical':q<.8?'high':'watch'});
 return G.sort((a,b)=>b.risk-a.risk)}
const fv=(g,v)=>g.u==='%'?v.toFixed(v<10?1:0)+'%':Math.round(v)+g.u;

/* ---------- renderers ---------- */
function renderNarrative(m){
 const d=(m.revenue/m.prevRev-1)*100,gp=(m.revenue/m.target-1)*100,slow=m.resp.slice(3).reduce((a,b)=>a+b.share,0);
 let wi=1,w=0;for(let i=1;i<m.funnel.length;i++){const x=m.funnel[i].b-m.funnel[i].conv;if(x>w){w=x;wi=i}}
 const ig=m.sources.find(s=>s.src==='Instagram ads'),rf=m.sources.find(s=>s.src==='Referrals');
 const L=[
  [gp<0?'neg':'pos','Revenue',`<b>${inr(m.revenue)}</b>, ${d>=0?'up':'down'} ${Math.abs(d).toFixed(1)}% on the prior period but <b>${Math.abs(gp).toFixed(0)}% ${gp<0?'below':'above'} target</b>.`],
  ['warn','Growth quality',`Leads are up ${((m.leads/m.prevLeads-1)*100).toFixed(0)}% while win rate fell ${(m.prevConv-m.conv).toFixed(1)} pp. You are growing on volume, not conversion.`],
  ['neg','Biggest leak',`<b>${m.funnel[wi-1].n} → ${m.funnel[wi].n}</b> converts ${m.funnel[wi].conv.toFixed(0)}% against a ${m.funnel[wi].b}% benchmark, worth about <b>${inr(m.funnel[wi].lost)}</b>.`],
  ['neg','Speed',`<b>${slow}% of leads wait over an hour</b> for a reply. Those win at 4–9%, against 26–31% when answered within 15 minutes.`],
  ['warn','Channel mix',`Instagram ads bring ${Math.round(ig.leads/m.leads*100)}% of leads at a ${ig.win}% win rate. Referrals win at ${rf.win}% for a fraction of the CAC.`]];
 $('#narr').innerHTML=L.map(x=>`<li class="n-${x[0]}"><span class="n-tag">${x[1]}</span><span class="n-tx">${x[2]}</span></li>`).join('')}

function renderKPIs(m){
 const att=m.revenue/m.target*100,patt=att-3.8-(m.n%5),pipeV=m.pipe[m.n-1]*.62,cov=pipeV/Math.max(1,m.target-m.revenue*.4);
 const K=[
  {l:'Revenue',v:m.revenue,f:inr,d:(m.revenue/m.prevRev-1)*100,u:'%',g:1,t:'target '+inr(m.target)},
  {l:'Target attainment',v:att,f:x=>x.toFixed(0)+'%',d:att-patt,u:' pp',g:1,t:'goal 100%'},
  {l:'New leads',v:m.leads,f:fmtN,d:(m.leads/m.prevLeads-1)*100,u:'%',g:1,t:'qualified '+Math.round(m.funnel[1].v/m.leads*100)+'%'},
  {l:'Win rate',v:m.conv,f:x=>x.toFixed(1)+'%',d:m.conv-m.prevConv,u:' pp',g:1,t:'benchmark 22%'},
  {l:'Avg deal size',v:m.avgDeal,f:inr,d:(m.avgDeal/m.prevAvg-1)*100,u:'%',g:1,t:m.won+' deals won'},
  {l:'Sales cycle',v:m.cycle,f:x=>Math.round(x)+' days',d:(m.cycle/m.prevCycle-1)*100,u:'%',g:0,t:'goal 25 days'},
  {l:'First response',v:47,f:x=>Math.round(x)+' min',d:21,u:'%',g:0,t:'SLA 15 min'},
  {l:'Pipeline coverage',v:cov,f:x=>x.toFixed(1)+'×',d:-.4,u:'×',g:1,t:'goal 3.0×'}];
 $('#kpis').innerHTML=K.map((k,i)=>{const up=k.d>=0,ok=k.g?up:!up,sp=m.sparks[i],mn=Math.min(...sp),mx=Math.max(...sp),pts=sp.map((y,j)=>[j*(100/15),30-((y-mn)/(mx-mn||1))*26]);
  return `<div class="kpi ki${i}"><div class="k-l">${k.l}</div><div class="k-v" data-i="${i}">0</div>
   <div class="k-d ${ok?'pos':'neg'}">${up?'▲':'▼'} ${Math.abs(k.d).toFixed(1)}${k.u}</div><div class="k-t">${k.t}</div>
   <svg class="k-s" viewBox="0 0 100 32" preserveAspectRatio="none"><path class="k-sa" d="${smooth(pts)} L100,32 L0,32Z"/><path class="k-sl ${ok?'pos':'neg'}" d="${smooth(pts)}" vector-effect="non-scaling-stroke"/></svg></div>`}).join('');
 $$('#kpis .k-v').forEach(e=>{const k=K[+e.dataset.i];countUp(e,k.v,k.f)})}

function renderRevenue(m){
 const wrap=$('#revChart'),W=wrap.clientWidth||800,H=300,pad={l:58,r:14,t:12,b:26},iw=W-pad.l-pad.r,ih=H-pad.t-pad.b,n=m.n,max=Math.max(m.pipe[n-1],m.tgt[n-1])*1.06;
 const X=i=>pad.l+i/(n-1)*iw,Y=v=>pad.t+ih-v/max*ih,mk=a=>a.map((v,i)=>[X(i),Y(v)]);
 let g='';for(let i=0;i<=4;i++){const y=Y(max*i/4);g+=`<line class="gl" x1="${pad.l}" x2="${W-pad.r}" y1="${y}" y2="${y}"/><text class="ax" x="${pad.l-8}" y="${y+4}" text-anchor="end">${inr(max*i/4).replace('.00','')}</text>`}
 const st=Math.max(1,Math.ceil(n/8));for(let i=0;i<n;i+=st)g+=`<text class="ax" x="${X(i)}" y="${H-7}" text-anchor="middle">${m.P.x(i)}</text>`;
 const rp=mk(m.rev),rd=smooth(rp);
 wrap.querySelector('svg')?.remove();
 wrap.insertAdjacentHTML('afterbegin',`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="ra" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--c1);stop-opacity:.28"/><stop offset="1" style="stop-color:var(--c1);stop-opacity:0"/></linearGradient><clipPath id="cr"><rect id="crr" x="0" y="0" width="${reduce?W:0}" height="${H}"/></clipPath></defs>${g}
  <path class="l-tgt" d="${smooth(mk(m.tgt))}"/><g clip-path="url(#cr)"><path class="l-pipe" d="${smooth(mk(m.pipe))}"/><path d="${rd} L${X(n-1)},${pad.t+ih} L${X(0)},${pad.t+ih}Z" fill="url(#ra)"/><path class="l-rev" d="${rd}"/></g>
  <line id="rx" class="gl2" y1="${pad.t}" y2="${pad.t+ih}" opacity="0"/><circle id="rd1" class="dot1" r="4.5" opacity="0"/><rect id="hit" x="${pad.l}" y="${pad.t}" width="${iw}" height="${ih}" fill="transparent"/></svg>`);
 if(!reduce){const c=$('#crr'),t0=performance.now();(function f(t){const p=Math.max(0,Math.min(1,(t-t0)/1300));c.setAttribute('width',W*(1-Math.pow(1-p,3)));if(p<1)requestAnimationFrame(f)})(t0)}
 const tt=$('#revTT'),hit=$('#hit');
 hit.onmousemove=e=>{const rc=wrap.getBoundingClientRect(),mx=(e.clientX-rc.left)*(W/rc.width),i=Math.max(0,Math.min(n-1,Math.round((mx-pad.l)/iw*(n-1)))),x=X(i);
  $('#rx').setAttribute('x1',x);$('#rx').setAttribute('x2',x);$('#rx').setAttribute('opacity',1);const c=$('#rd1');c.setAttribute('cx',x);c.setAttribute('cy',Y(m.rev[i]));c.setAttribute('opacity',1);
  const gap=m.rev[i]-m.tgt[i];tt.innerHTML=`<div class="d">${m.P.x(i)}</div><div class="r"><span><i class="s1"></i>Revenue</span><b>${inr(m.rev[i])}</b></div><div class="r"><span><i class="s2"></i>Pipeline added</span><b>${inr(m.pipe[i])}</b></div><div class="r"><span><i class="s3"></i>Target</span><b>${inr(m.tgt[i])}</b></div><div class="r sep"><span>vs target</span><b class="${gap>=0?'pos':'neg'}">${gap>=0?'+':'−'}${inr(Math.abs(gap))}</b></div>`;
  const px=x*(rc.width/W);tt.style.left=(px+170>rc.width?px-176:px+14)+'px';tt.style.top='8px';tt.classList.add('on')};
 hit.onmouseleave=()=>{tt.classList.remove('on');$('#rx').setAttribute('opacity',0);$('#rd1').setAttribute('opacity',0)};
 const pc=m.revenue/m.target*100;$('#revSub').innerHTML=`Cumulative closed-won vs target · <b class="${pc>=100?'pos':'neg'}">${pc.toFixed(0)}% of target</b> · shortfall <b>${inr(Math.max(0,m.target-m.revenue))}</b>`}

function renderBridge(m){
 const wrap=$('#bridge'),W=wrap.clientWidth||420,H=250,pad={l:8,r:8,t:26,b:42},iw=W-pad.l-pad.r,ih=H-pad.t-pad.b,B=m.bridge;
 let run=0;const bars=B.map(b=>{let a,z;if(b.t==='total'){a=0;z=b.v;run=b.v}else{a=run;z=run+b.v;run=z}return{...b,a,z}});
 const mx=Math.max(...bars.map(b=>Math.max(b.a,b.z)))*1.08,mn=Math.min(...bars.map(b=>Math.min(b.a,b.z)))*.82,Y=v=>pad.t+ih-(v-mn)/(mx-mn)*ih,bw=iw/B.length;
 wrap.innerHTML=`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars.map((b,i)=>{const x=pad.l+i*bw+bw*.17,w=bw*.66,y1=Y(Math.max(b.a,b.z)),y2=Y(Math.min(b.a,b.z)),cls=b.t==='total'?'br-t':b.v>=0?'br-p':'br-n';
  return `<rect class="${cls}" x="${x}" y="${y1}" width="${w}" height="${Math.max(2,y2-y1)}" rx="2"/><text class="bl" x="${x+w/2}" y="${y1-6}" text-anchor="middle">${b.t==='d'?(b.v>=0?'+':'−'):''}${inr(Math.abs(b.v)).replace('.00','')}</text><text class="ax" x="${x+w/2}" y="${H-24}" text-anchor="middle">${b.n.split(' ')[0]}</text><text class="ax" x="${x+w/2}" y="${H-10}" text-anchor="middle">${b.n.split(' ').slice(1).join(' ')}</text>`}).join('')}</svg>`}

function renderFunnel(m){
 const f=m.funnel,max=f[0].v;let wi=1,w=0;for(let i=1;i<f.length;i++){const x=f[i].b-f[i].conv;if(x>w){w=x;wi=i}}
 $('#funnelT').innerHTML=`<table class="t"><thead><tr><th>Stage</th><th class="r">Count</th><th style="width:34%">Share of leads</th><th class="r">Step conv.</th><th class="r">Benchmark</th><th class="r">₹ lost vs bench</th></tr></thead><tbody>${f.map((s,i)=>{const bad=i&&s.conv<s.b-3;return `<tr class="${i===wi?'hl':''}"><td><b>${s.n}</b></td><td class="r num">${fmtN(s.v)}</td><td><div class="bar"><i style="width:${s.v/max*100}%" class="${i===wi?'neg':''}"></i></div></td><td class="r num ${i?(bad?'neg':'pos'):''}">${i?s.conv.toFixed(0)+'%':'—'}</td><td class="r num mut">${i?s.b+'%':'—'}</td><td class="r num ${i&&s.lost>0?'neg':'mut'}">${i&&s.lost>0?inr(s.lost):'—'}</td></tr>`}).join('')}</tbody></table>`}

function renderResp(m){
 const wrap=$('#respChart'),W=wrap.clientWidth||460,H=220,pad={l:34,r:6,t:14,b:34},iw=W-pad.l-pad.r,ih=H-pad.t-pad.b,R=m.resp,bw=iw/R.length,Y=v=>pad.t+ih-v/40*ih;
 let g='';[0,10,20,30,40].forEach(v=>g+=`<line class="gl" x1="${pad.l}" x2="${W-pad.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ax" x="${pad.l-6}" y="${Y(v)+4}" text-anchor="end">${v}%</text>`);
 wrap.innerHTML=`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}${R.map((r,i)=>{const x=pad.l+i*bw+bw*.12,w=bw*.34;return `<rect class="rb-s" x="${x}" y="${Y(r.share)}" width="${w}" height="${pad.t+ih-Y(r.share)}" rx="2"/><rect class="${r.win>=20?'rb-wp':r.win>=12?'rb-ww':'rb-wn'}" x="${x+w+3}" y="${Y(r.win)}" width="${w}" height="${pad.t+ih-Y(r.win)}" rx="2"/><text class="bl" x="${x+w+3+w/2}" y="${Y(r.win)-5}" text-anchor="middle">${r.win}%</text><text class="ax" x="${pad.l+i*bw+bw/2}" y="${H-12}" text-anchor="middle">${r.b}</text>`}).join('')}</svg>`;
 const slow=R.slice(3).reduce((a,b)=>a+b.share,0);$('#respNote').innerHTML=`<b>${slow}%</b> of leads are answered after 1 hour, and they win at <b class="neg">4–9%</b> versus <b class="pos">26–31%</b> inside 15 minutes.`}

function renderGaps(m){
 const G=CUR.gaps=buildGaps(m),tot=G.reduce((a,g)=>a+g.risk,0);
 $('#heroRec').textContent=inr(tot);if($('#recList'))$('#recList').innerHTML=G.slice(0,3).map(g=>`<div class="rl"><span>${g.t}</span><b>${inr(g.risk)}</b></div>`).join('');$('#gapPct').textContent='+'+(tot/m.revenue*100).toFixed(0)+'%';
 $('#gaps').innerHTML=G.map((g,i)=>{const done=(STATE.done[g.t]||[]);const tp=g.inv?Math.min(96,g.ratio*96):96;
  return `<div class="gap ${i===0?'open':''}" data-sev="${g.sev}"><button class="gap-h"><span class="g-rk">${String(i+1).padStart(2,'0')}</span><span class="g-t"><b>${g.t}</b><span class="sev ${g.sev}">${g.sev}</span></span>
   <span class="g-m"><span class="gm-bar"><i data-w="${g.ratio*96}" class="${g.sev}"></i><u></u></span><span class="gm-l"><span>actual <b>${fv(g,g.act)}</b></span><span>target ${fv(g,g.tgt)}</span></span></span>
   <span class="g-o">${g.owner}</span><span class="g-r"><b>${inr(g.risk)}</b><small>at risk</small></span><span class="g-c">▾</span></button>
   <div class="gap-b"><div><div class="gap-in"><p class="why">${g.why}</p><div class="fx">${g.fix.map((f,j)=>`<label class="fxi"><input type="checkbox" data-g="${g.t}" data-j="${j}" ${done.includes(j)?'checked':''}><span>${f}</span></label>`).join('')}</div><div class="meta">Owner <b>${g.owner}</b> · Effort <b>${g.eff}</b> · Recoverable <b class="pos">${inr(g.risk*.6)}</b> (60% capture)</div></div></div></div></div>`}).join('');
 setTimeout(()=>$$('#gaps .gm-bar i').forEach(e=>e.style.width=e.dataset.w+'%'),60);
 $$('#gaps .gap-h').forEach(b=>b.onclick=()=>{const p=b.parentElement,was=p.classList.contains('open');$$('#gaps .gap').forEach(x=>x.classList.remove('open'));if(!was)p.classList.add('open')});
 $$('#gaps input').forEach(c=>c.onchange=()=>{const a=STATE.done[c.dataset.g]||(STATE.done[c.dataset.g]=[]),j=+c.dataset.j;if(c.checked)a.push(j);else a.splice(a.indexOf(j),1);updateScore()});
 updateScore()}
function updateScore(){const m=CUR,G=m.gaps;const base=G.reduce((a,g)=>a+g.ratio,0)/G.length*100;const bonus=G.reduce((a,g)=>a+(STATE.done[g.t]||[]).length*(100-g.ratio*100)/3/G.length,0);const s=Math.min(100,Math.round(base+bonus));
 $('#score').textContent=s;$('#scoreBar').style.width=s+'%';$('#scoreBar').className=s>=75?'pos':s>=55?'warn':'neg';
 const n=Object.values(STATE.done).reduce((a,b)=>a+b.length,0);$('#doneCnt').textContent=n+' / '+G.length*3+' actions done'}

function renderLoss(m){const mx=Math.max(...m.loss.map(x=>x[1]));$('#loss').innerHTML=m.loss.map((l,i)=>`<div class="ls"><span>${l[0]}</span><div class="bar"><i style="width:${l[1]/mx*100}%" class="${i<3?'neg':''}"></i></div><b class="num">${l[1]}%</b></div>`).join('')+`<p class="lnote">Price, competitors and silence cause <b>72%</b> of losses. Silence (19%) is the only one fully in your control, and it is fixed by response time and follow-ups.</p>`}

function renderHeat(m){const days=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];const col=v=>{const t=Math.min(1,v/90);return `hsl(${Math.round(150-t*150)} ${55+t*20}% ${var_l(t)}%)`};
 let h='<div></div>'+Array.from({length:12},(_,i)=>`<div class="hh">${i+8>12?i-4:i+8}${i+8>=12?'p':'a'}</div>`).join('');
 m.heat.forEach((row,d)=>{h+=`<div class="hr">${days[d]}</div>`+row.map((v,i)=>`<div class="hc" style="background:${col(v)};animation-delay:${(d*12+i)*8}ms" title="${days[d]} ${i+8}:00 — ${v} min avg first reply"></div>`).join('')});$('#heat').innerHTML=h}
function var_l(t){return getComputedStyle(document.documentElement).getPropertyValue('--heat-l')?+(getComputedStyle(document.documentElement).getPropertyValue('--heat-l'))-t*6:50}
function renderCohort(m){let h='<table class="t cohort"><thead><tr><th>Cohort</th>'+[0,1,2,3,4,5].map(i=>`<th class="r">M${i}</th>`).join('')+'</tr></thead><tbody>';
 m.cohort.forEach(c=>{h+=`<tr><td><b>${c.c}</b></td>`+[0,1,2,3,4,5].map(i=>{const v=c.v[i];return v==null?'<td></td>':`<td class="r"><span class="cc" style="--a:${((v-55)/45).toFixed(2)}">${v}%</span></td>`}).join('')+'</tr>'});$('#cohort').innerHTML=h+'</tbody></table>'}

function sortable(id,rows,cols,key){const el=$(id),S=STATE.sort[id]||(STATE.sort[id]={k:key,d:-1});
 const draw=()=>{const R=[...rows].sort((a,b)=>(a[S.k]>b[S.k]?1:a[S.k]<b[S.k]?-1:0)*S.d);const mx={};cols.forEach(c=>{if(c.bar)mx[c.k]=Math.max(...rows.map(r=>r[c.k]))});
  el.innerHTML=`<table class="t"><thead><tr>${cols.map(c=>`<th class="${c.r?'r':''} ${S.k===c.k?'on':''}" data-k="${c.k}">${c.h}<em>${S.k===c.k?(S.d<0?'↓':'↑'):''}</em></th>`).join('')}</tr></thead><tbody>${R.map(r=>`<tr>${cols.map(c=>{const v=r[c.k],t=c.f?c.f(v,r):v,cl=(c.cls?c.cls(v,r):'')+(c.r?' r num':'');return `<td class="${cl}">${c.bar?`<div class="cb"><span>${t}</span><div class="bar"><i style="width:${v/mx[c.k]*100}%" class="${c.cls?c.cls(v,r):''}"></i></div></div>`:t}</td>`}).join('')}</tr>`).join('')}</tbody></table>`;
  $$('th',el).forEach(t=>t.onclick=()=>{const k=t.dataset.k;if(S.k===k)S.d*=-1;else{S.k=k;S.d=-1}draw()})};draw()}

function renderTables(m){
 const gc=(v,hi,lo,inv)=>inv?(v<=lo?'pos':v<=hi?'warn':'neg'):(v>=hi?'pos':v>=lo?'warn':'neg');
 sortable('#srcT',m.sources,[{k:'src',h:'Source'},{k:'leads',h:'Leads',r:1,f:fmtN},{k:'qual',h:'Qualified',r:1,f:v=>v+'%'},{k:'win',h:'Win rate',r:1,f:v=>v.toFixed(1)+'%',cls:v=>gc(v,20,12)},{k:'cac',h:'Cost / lead',r:1,f:v=>'₹'+fmtN(v),cls:v=>gc(v,2000,3500,1)},{k:'rev',h:'Revenue',r:1,f:inr,bar:1},{k:'roi',h:'ROI',r:1,f:v=>v.toFixed(1)+'×',cls:v=>gc(v,15,5)}],'rev');
 sortable('#repT',m.reps,[{k:'rep',h:'Rep'},{k:'leads',h:'Leads',r:1,f:fmtN},{k:'resp',h:'1st reply',r:1,f:v=>v+' min',cls:v=>gc(v,40,20,1)},{k:'win',h:'Win rate',r:1,f:v=>v+'%',cls:v=>gc(v,20,14)},{k:'rev',h:'Revenue',r:1,f:inr,bar:1},{k:'q',h:'Quota',r:1,f:v=>Math.round(v)+'%',cls:v=>gc(v,100,75)}],'rev');
 sortable('#dealsT',m.deals,[{k:'deal',h:'Deal'},{k:'stage',h:'Stage'},{k:'val',h:'Value',r:1,f:inr},{k:'idle',h:'Idle',r:1,f:v=>v+' d',cls:v=>v>=15?'neg':'warn'},{k:'owner',h:'Owner'},{k:'issue',h:'Blocker'}],'val');
 const tot=m.deals.reduce((a,d)=>a+d.val,0);$('#dealsSum').textContent=m.deals.length+' flagged · '+inr(tot)+' stuck'}


function renderRing(m){const el=$('#ring');if(!el)return;const p=Math.min(1,m.revenue/m.target),R=52,C=2*Math.PI*R;
 el.innerHTML=`<defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--c1)"/><stop offset="1" style="stop-color:var(--c2)"/></linearGradient></defs><circle class="rg-bg" cx="60" cy="60" r="${R}" fill="none" stroke-width="10"/><circle class="rg-fg" cx="60" cy="60" r="${R}" fill="none" stroke="url(#rg)" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" transform="rotate(-90 60 60)"/>`;
 const fg=$('.rg-fg',el);setTimeout(()=>{fg.style.transition='stroke-dashoffset 1.3s cubic-bezier(.2,.8,.2,1)';fg.style.strokeDashoffset=C*(1-p)},60);
 countUp($('#ringV'),m.revenue/m.target*100,x=>Math.round(x)+'%',1200);
 if($('#ringMeta'))$('#ringMeta').innerHTML=`<div><span>Target</span><b>${inr(m.target)}</b></div><div><span>Closed</span><b>${inr(m.revenue)}</b></div><div><span>Shortfall</span><b class="neg">${inr(Math.max(0,m.target-m.revenue))}</b></div>`}
function renderMix(m){const el=$('#mix');if(!el)return;const R=46,C=2*Math.PI*R;let off=0;
 const seg=m.sources.map((s,i)=>{const len=s.leads/m.leads*C,o=`<circle class="mx" cx="60" cy="60" r="${R}" fill="none" style="stroke:var(--p${i+1})" stroke-width="13" stroke-dasharray="${Math.max(0,len-2.5)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"/>`;off+=len;return o}).join('');
 el.innerHTML=`<div class="mx-d"><svg viewBox="0 0 120 120"><circle class="rg-bg" cx="60" cy="60" r="${R}" fill="none" stroke-width="13"/>${seg}</svg><div class="mx-c"><b>${fmtN(m.leads)}</b><small>leads</small></div></div>
 <div class="mx-l">${m.sources.map((s,i)=>`<div><i style="background:var(--p${i+1})"></i><span>${s.src}</span><em>${Math.round(s.leads/m.leads*100)}%</em><b class="${s.win>=20?'pos':s.win>=12?'warn':'neg'}">${s.win.toFixed(1)}%</b></div>`).join('')}</div>`}

function render(key){PKEY=key;const m=CUR=model(key);$('#plabel').textContent=m.P.label;
 renderNarrative(m);renderKPIs(m);renderRevenue(m);renderBridge(m);renderFunnel(m);renderResp(m);renderGaps(m);renderLoss(m);renderHeat(m);renderCohort(m);renderTables(m);renderRing(m);renderMix(m)}
function pill(){const s=$('#segP'),o=s.querySelector('.on'),p=s.querySelector('.pill');if(p&&o){p.style.left=o.offsetLeft+'px';p.style.width=o.offsetWidth+'px'}}
function setP(k){$$('#segP button').forEach(b=>b.classList.toggle('on',b.dataset.p===k));pill();render(k)}
$$('#segP button').forEach(b=>b.onclick=()=>setP(b.dataset.p));
let rz;addEventListener('resize',()=>{pill();clearTimeout(rz);rz=setTimeout(()=>{if(CUR){renderRevenue(CUR);renderBridge(CUR);renderResp(CUR)}},150)});
addEventListener('keydown',e=>{if(/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))return;const k={'1':'7D','2':'30D','3':'90D','4':'12M'}[e.key];if(k)setP(k)});
$('#copyBrief').onclick=async()=>{const m=CUR,t=`STRATEGY BRIEF — ${m.P.label}\nRevenue ${inr(m.revenue)} (${(m.revenue/m.target*100).toFixed(0)}% of target). Recoverable: ${inr(m.gaps.reduce((a,g)=>a+g.risk,0))}\n\n`+m.gaps.map((g,i)=>`${i+1}. ${g.t} — ${inr(g.risk)} at risk (owner: ${g.owner})\n   ${g.why}\n${g.fix.map(f=>'   [ ] '+f).join('\n')}`).join('\n\n');try{await navigator.clipboard.writeText(t);toast('Strategy brief copied')}catch(e){toast('Copy blocked by browser')}};
$('#toGaps').onclick=()=>$('#gapsSec').scrollIntoView({behavior:'smooth'});
(function(){const h=new Date().getHours();const e=$('#greet');const me=(window.Store&&Store.state.settings.owner)||'';if(e)e.textContent=(h<12?'Good morning':h<18?'Good afternoon':'Good evening')+(me?', '+me:'')})();
setP('30D');
})();

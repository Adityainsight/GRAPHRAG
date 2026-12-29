"use strict";
const $=id=>document.getElementById(id);
const colors=["#74dcca","#b294fb","#72bcf6","#ffb276","#e68fbc","#a4d58c"];
let graph,selected,indexTrace,runTrace,reports,tab="index",nodes=[],traceKey="";
let view={x:0,y:0,w:760,h:425},panning=false,panStart=null;
const ns="http://www.w3.org/2000/svg";
function el(tag,text="",cls=""){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n}
function svg(tag,attrs){const n=document.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);return n}
async function api(url,options){const r=await fetch(url,options);if(!r.ok){const msg=await r.json().catch(()=>({}));throw Error(typeof msg.detail==="string"?msg.detail:"Request failed ("+r.status+")")}return r.json()}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function elTitle(text){const t=svg("title",{});t.textContent=text;return t}

function leidensAlgorithmLayout(edges){
  const names=[...new Set(edges.flatMap(e=>[e.a,e.b]))].sort();
  const adjacency=new Map(names.map(name=>[name,new Set()]));
  const pairs=[];
  for(const edge of edges){if(edge.a===edge.b)continue;adjacency.get(edge.a)?.add(edge.b);adjacency.get(edge.b)?.add(edge.a);pairs.push([edge.a,edge.b])}
  let community=new Map(names.map((name,i)=>[name,i]));
  for(let round=0;round<8;round++){
    let changed=false;
    for(const name of [...names].sort((a,b)=>(adjacency.get(b)?.size||0)-(adjacency.get(a)?.size||0))){
      const counts=new Map();
      for(const neighbor of adjacency.get(name)||[]) {const group=community.get(neighbor);counts.set(group,(counts.get(group)||0)+1)}
      const current=community.get(name);let best=current,bestCount=counts.get(current)||0;
      for(const [group,count]of counts){if(count>bestCount){best=group;bestCount=count}}
      if(best!==current){community.set(name,best);changed=true}
    }
    if(!changed)break;
  }
  const refined=new Map();let nextGroup=0;
  for(const name of names){const group=community.get(name);if(!refined.has(group))refined.set(group,nextGroup++)}
  for(const name of names)community.set(name,refined.get(community.get(name)));
  const groups=new Map();
  for(const name of names){const group=community.get(name);if(!groups.has(group))groups.set(group,[]);groups.get(group).push(name)}
  const pts=names.map(name=>({name,x:380,y:210,degree:0,community:community.get(name)}));
  const by=new Map(pts.map(n=>[n.name,n]));
  for(const [a,b]of pairs){by.get(a).degree++;by.get(b).degree++}
  const groupList=[...groups.entries()].sort((a,b)=>b[1].length-a[1].length);
  groupList.forEach(([group,members],gi)=>{
    const angle=groupList.length===1?0:gi/groupList.length*Math.PI*2;
    const radius=groupList.length===1?0:Math.min(240,90+groupList.length*14);
    const cx=380+radius*Math.cos(angle),cy=210+radius*.58*Math.sin(angle);
    const cols=Math.ceil(Math.sqrt(members.length));
    members.forEach((name,mi)=>{const n=by.get(name),row=Math.floor(mi/cols),col=mi%cols;n.x=cx+(col-(cols-1)/2)*38;n.y=cy+(row-Math.floor(members.length/cols)/2)*38});
  });
  if(pts.length){const xs=pts.map(n=>n.x),ys=pts.map(n=>n.y),xmin=Math.min(...xs),ymin=Math.min(...ys);
    for(const n of pts){n.x=65+(n.x-xmin)*625/(Math.max(...xs)-xmin||1);n.y=38+(n.y-ymin)*330/(Math.max(...ys)-ymin||1)}}
  return pts;
}
function applyView(){ $("network").setAttribute("viewBox",`${view.x} ${view.y} ${view.w} ${view.h}`);updateLabels()}
function zoomAt(factor,clientX,clientY){const map=$("network"),rect=map.getBoundingClientRect();const px=clientX==null?.5:(clientX-rect.left)/rect.width,py=clientY==null?.5:(clientY-rect.top)/rect.height;const worldX=view.x+view.w*px,worldY=view.y+view.h*py;const newW=Math.max(.01,Math.min(1000000000,view.w*factor)),newH=newW*425/760;view.x=worldX-(worldX-view.x)*(newW/view.w);view.y=worldY-(worldY-view.y)*(newH/view.h);view.w=newW;view.h=newH;applyView()}
function fitGraph(){if(!nodes.length){applyView();return}const xs=nodes.map(n=>n.x),ys=nodes.map(n=>n.y),minX=Math.min(...xs)-35,maxX=Math.max(...xs)+35,minY=Math.min(...ys)-35,maxY=Math.max(...ys)+35;view={x:minX,y:minY,w:Math.max(760,maxX-minX),h:Math.max(425,maxY-minY)};applyView()}

function updateLabels(){
  if(!nodes.length)return;
  document.querySelectorAll("#network .node-label").forEach(text=>text.setAttribute("display","none"));
  if(view.w>520)return;
  const visible=nodes.filter(n=>n.x>=view.x-40&&n.x<=view.x+view.w+40&&n.y>=view.y-40&&n.y<=view.y+view.h+40);
  for(const n of visible){
    const group=[...document.querySelectorAll("#network .node")].find(g=>g.dataset.nodeName===n.name);if(!group)continue;
    const text=group.querySelector(".node-label");if(!text)continue;
    text.replaceChildren();
    const radius=7+Math.min(n.degree*.20,5),maxChars=Math.max(4,Math.floor(radius*1.45/3.2));
    const words=n.name.split(/\s+/),lines=[];let line="";
    for(const word of words){const candidate=line?line+" "+word:word;if(candidate.length<=maxChars)line=candidate;else{if(line)lines.push(line);line=word}}
    if(line)lines.push(line);
    const shown=lines.slice(0,2).map(v=>v.length>maxChars?v.slice(0,maxChars-1)+"…":v);
    text.setAttribute("x","0");text.setAttribute("y","0");text.setAttribute("text-anchor","middle");text.setAttribute("dominant-baseline","middle");text.setAttribute("display","inline");
    shown.forEach((value,i)=>{const part=svg("tspan",{x:"0",dy:i===0?String(-(shown.length-1)*5):"10"});part.textContent=value;text.append(part)});
  }
}
function selectNode(name){selected=name;draw();inspect();if(name){const node=nodes.find(n=>n.name===name);if(node){view.w=Math.max(180,view.w*.28);view.h=view.w*425/760;view.x=node.x-view.w/2;view.y=node.y-view.h/2;applyView()}}}
function draw(){
  if(!graph)return;
  const map=$("network"),by=new Map(nodes.map(n=>[n.name,n]));
  map.replaceChildren();
  const used=runTrace?.result?.contexts.flatMap(c=>{const p=c.graph_path;return p?p.evidence.map((id,i)=>[id,p.entities[i],p.entities[i+1]]):[]})||[];
  for(const e of graph.edges){const a=by.get(e.a),b=by.get(e.b);if(!a||!b)continue;const hot=used.some(([id,x,y])=>id===e.passage&&((x===e.a&&y===e.b)||(x===e.b&&y===e.a)));const touch=selected===e.a||selected===e.b;const line=svg("line",{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:hot?"#ffbd73":touch?"#72e0c2":"#697fa4","stroke-width":hot||touch?2:1.4,opacity:hot||touch?.95:.65});line.append(elTitle(e.a+" → "+e.predicate+" → "+e.b));map.append(line)}
  nodes.forEach((n,i)=>{const chosen=selected===n.name,r=7+Math.min(n.degree*.20,5),color=chosen?"#72e0c2":colors[n.community%colors.length];const g=svg("g",{class:"node",transform:"translate("+n.x+" "+n.y+")",tabindex:0,role:"button","aria-label":"Inspect "+n.name});g.dataset.nodeName=n.name;g.append(elTitle(n.name),svg("circle",{r:r+5,fill:color,opacity:chosen?.22:.08}),svg("circle",{r,fill:color,stroke:chosen?"#e4fffa":color,"stroke-width":chosen?2:1}));const t=svg("text",{class:"node-label","text-anchor":"middle","dominant-baseline":"middle",display:"none"});g.append(t);g.onclick=()=>selectNode(n.name);g.onkeydown=e=>{if(["Enter"," "].includes(e.key)){e.preventDefault();selectNode(n.name)}};map.append(g)});
  updateLabels();
}
async function inspect(){
  const box=$("inspector");if(!box)return;box.replaceChildren();
  if(!selected||!graph){box.append(el("p",graph?"Select an entity to inspect its relationships and source passages.":"Waiting for the indexed graph.","muted"));return}
  box.append(el("div","Selected entity","eyebrow"),el("h3",selected),el("p","Loading live Neo4j information…","muted"));
  let live=null;
  try{live=await api("/api/entity/"+encodeURIComponent(selected))}catch(error){box.append(el("p",error.message,"muted"))}
  const facts=live?.facts||graph.edges.filter(e=>e.a===selected||e.b===selected);
  const passages=live?.passages||graph.passages;
  box.replaceChildren();
  box.append(el("div","Selected entity","eyebrow"),el("h3",selected),el("p",facts.length+" linked facts","muted"));
  const incoming=live?.incoming??facts.filter(e=>e.b===selected).length,outgoing=live?.outgoing??facts.filter(e=>e.a===selected).length,grid=el("div","","detail-grid");
  const incomingItem=el("span",""),outgoingItem=el("span","");incomingItem.append(el("strong","Incoming"),el("div",String(incoming)));outgoingItem.append(el("strong","Outgoing"),el("div",String(outgoing)));grid.append(incomingItem,outgoingItem);box.append(grid);
  const neighbors=live?.neighbors||[...new Set(facts.flatMap(e=>[e.a,e.b]).filter(name=>name!==selected))],neighborBox=el("div","","card");neighborBox.append(el("strong","Connected entities"));const neighborLinks=el("div","","neighbor-list");
  neighbors.forEach(name=>{const button=el("button",name);button.onclick=()=>selectNode(name);neighborLinks.append(button)});neighborBox.append(neighborLinks);box.append(neighborBox);
  for(const e of facts){const item=el("div","","card"),passage=passages[e.passage];item.append(el("strong",e.a+" → "+e.predicate+" → "+e.b));if(passage){item.append(el("span","["+e.passage+"] "+passage.source,"source"),el("p",passage.text));if(passage.metadata)item.append(el("pre",JSON.stringify(passage.metadata,null,2),"metadata"));if(passage.triples){const triples=el("pre","","metadata");triples.textContent=passage.triples.map(triple=>triple.join("  →  ")).join("\n");item.append(el("p","All annotations"),triples)}}else item.append(el("p","Source passage is not available in the current corpus.","muted"));box.append(item)}
}

$("zoom-in").onclick=()=>zoomAt(.75);
$("zoom-out").onclick=()=>zoomAt(1.333);
$("zoom-fit").onclick=fitGraph;
const network=$("network");
network.addEventListener("wheel",e=>{e.preventDefault();zoomAt(Math.exp(e.deltaY*.0015),e.clientX,e.clientY)},{passive:false});
network.addEventListener("pointerdown",e=>{if(e.target.closest?.(".node"))return;panning=true;panStart={x:e.clientX,y:e.clientY,viewX:view.x,viewY:view.y};network.setPointerCapture(e.pointerId);network.classList.add("dragging")});
network.addEventListener("pointermove",e=>{if(!panning)return;const rect=network.getBoundingClientRect();view.x=panStart.viewX-(e.clientX-panStart.x)*view.w/rect.width;view.y=panStart.viewY-(e.clientY-panStart.y)*view.h/rect.height;applyView()});
network.addEventListener("pointerup",e=>{panning=false;network.classList.remove("dragging");if(network.hasPointerCapture(e.pointerId))network.releasePointerCapture(e.pointerId)});

function openTab(value){tab=value;traceKey="";document.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));render()}
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=async()=>{openTab(b.dataset.tab);if(tab==="reports"){try{reports=await api("/api/reports");render()}catch(e){$("notice").textContent=e.message}}});
function render(){
  const host=$("timeline");host.replaceChildren();
  if(tab==="index"||tab==="run"){
    const trace=tab==="index"?indexTrace:runTrace;
    if(!trace?.events.length){host.append(el("p",tab==="run"?"Run a question to inspect its retrieval stages.":"Waiting for indexing events.","muted"));return}
    if(trace.error)host.append(el("p",trace.error));
    trace.events.forEach(e=>{const row=el("details","","step"),summary=el("summary",e.title);summary.append(el("span",e.status==="done"?e.ms+" ms":e.status));row.append(summary);const fill=()=>{if(row.children.length>1||!row.open)return;const d=e.data;row.append(el("pre",JSON.stringify(d,null,2)))};row.ontoggle=fill;row.open=false;host.append(row);fill()});return;
  }
  if(tab==="answer"){const r=runTrace?.result;if(!r){host.append(el("p","The completed query answer and its sources appear here.","muted"));return}host.append(el("div",r.answer_mode==="generated"?"Generated answer":"Cited excerpts","eyebrow"),el("p",r.answer,"answer"));r.contexts.forEach((c,i)=>{const card=el("div","","card");card.append(el("strong",(i+1)+". "+c.source+" ["+c.id+"]"),el("p",c.text));if(c.graph_path){const links=el("div","","links");c.graph_path.entities.forEach(n=>{const b=el("button",n);b.onclick=()=>selectNode(n);links.append(b)});card.append(links)}host.append(card)});return}
  if(!reports||!Object.keys(reports).length){host.append(el("p","No evaluation reports loaded.","muted"));return}
  for(const [name,rows]of Object.entries(reports)){host.append(el("h3",name));for(const row of rows){const d=el("details","","step");d.append(el("summary",row.question),el("pre",JSON.stringify(row,null,2)));host.append(d)}}
}
$("reset").onclick=()=>{selectNode(null);fitGraph()};
$("query").onsubmit=async e=>{e.preventDefault();$("submit").disabled=true;$("notice").textContent="";runTrace=null;openTab("run");try{const job=await api("/api/runs",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question:$("question").value,mode:$("mode").value,k:3})});do{runTrace=await api("/api/runs/"+job.id);render();if(runTrace.state==="running")await wait(350)}while(runTrace.state==="running");if(runTrace.error)throw Error(runTrace.error);draw();inspect();openTab("answer")}catch(err){$("notice").textContent=err.message}finally{$("submit").disabled=false}};
async function boot(){inspect();for(;;){try{indexTrace=await api("/api/index");render();$("status").textContent=indexTrace.state==="done"?"Index ready":indexTrace.state==="failed"?"Index failed":"Indexing";if(indexTrace.error){$("notice").textContent=indexTrace.error;return}if(indexTrace.state==="done"){graph=await api("/api/graph?limit=120");nodes=leidensAlgorithmLayout(graph.edges);$("stats").textContent=nodes.length+" entities  /  "+graph.edges.length+" facts  /  "+Object.keys(graph.passages).length+" passages";const initial=[...nodes].sort((a,b)=>b.degree-a.degree)[0];selectNode(initial?.name);fitGraph();$("submit").disabled=false;$("notice").textContent="";return}}catch(err){$("notice").textContent="Waiting for API · "+err.message}await wait(800)}}
boot();

import React,{useLayoutEffect,useRef} from 'react';
import {metroEase} from '../motion.js';

const COPIES=7;
const mod=(n,m)=>((n%m)+m)%m;
const middle=(index,n)=>Math.floor(COPIES/2)*n+mod(index,n);
const nearest=(from,id,n)=>{
  const forward=mod(id-mod(from,n),n);
  return from+(forward>n/2?forward-n:forward);
};
const DURATION=620;

// Every visible label has a world position. The active label is anchored to
// the left edge; the previous label shrinks AND travels off that edge.
// Identical copies permit a seamless, invisible rebase after each transition.
export function panoramaLayout(active,widths,scale,gap,pad,copies=COPIES){
  const n=widths.length,count=n*copies;
  const items=Array.from({length:count},(_,i)=>({
    x:0,scale:i===active?1:scale,emphasis:i===active?1:0
  }));
  const width=i=>widths[mod(i,n)]*items[i].scale;
  items[active].x=pad;
  for(let i=active+1;i<count;i++)items[i].x=items[i-1].x+width(i-1)+gap;
  for(let i=active-1;i>=0;i--)items[i].x=items[i+1].x-width(i)-gap;
  return items;
}
export default function LoopingPanorama({items,activeId,onNavigate}){
  const n=items.length;
  const root=useRef(null),nodes=useRef([]),probes=useRef([]);
  const metrics=useRef(null),visual=useRef(null),target=useRef(middle(items.findIndex(([id])=>id===activeId),n));
  const raf=useRef(0),pending=useRef(null),drag=useRef(null),suppress=useRef(0),wheel=useRef({at:0,sum:0});
  const activeRef=useRef(activeId),navigateRef=useRef(onNavigate);
  activeRef.current=activeId;navigateRef.current=onNavigate;
  function stop(){if(raf.current)cancelAnimationFrame(raf.current);raf.current=0}
  function draw(frame){
    if(!metrics.current)return;
    visual.current=frame;
    frame.forEach((v,i)=>{
      const el=nodes.current[i];if(!el)return;
      el.style.transform='translate3d('+v.x+'px,0,0)';
      el.style.width=Math.max(1,metrics.current.widths[mod(i,n)]*v.scale)+'px';
      const label=el.firstElementChild;
      label.style.transform='scale('+v.scale+')';
      const gray=Math.round(136+119*v.emphasis);
      el.style.color='rgb('+gray+','+gray+','+gray+')';
    });
  }
  function layout(index){
    const m=metrics.current;
    return panoramaLayout(index,m.widths,m.scale,m.gap,m.pad);
  }
  function accessibility(index,moveFocus=false){
    const focused=root.current?.contains(document.activeElement);
    nodes.current.forEach((el,i)=>{
      if(!el)return;
      el.tabIndex=i===index?0:-1;
      if(i===index)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');
      // Only one copy of each logical destination is exposed to assistive tech.
      if(i>=index&&i<index+n)el.removeAttribute('aria-hidden');else el.setAttribute('aria-hidden','true');
    });
    if(moveFocus&&focused)nodes.current[index]?.focus({preventScroll:true});
  }
  function snap(index,focus=false){
    stop();target.current=middle(index,n);draw(layout(target.current));accessibility(target.current,focus);
  }
  function measure(){
    const el=root.current;if(!el||!probes.current[0])return;
    const style=getComputedStyle(el),large=parseFloat(getComputedStyle(probes.current[0]).fontSize);
    const small=parseFloat(getComputedStyle(el.querySelector('.loop-small-probe')).fontSize);
    if(!large||!small)return;
    metrics.current={widths:probes.current.slice(0,n).map(p=>p.getBoundingClientRect().width),scale:small/large,gap:parseFloat(style.columnGap)||12,pad:parseFloat(style.paddingLeft)||0};
    snap(target.current,true);
    el.dataset.ready='true';
  }
  function animate(index){
    if(!metrics.current)return;
    stop();
    if(index<0||index>=n*COPIES){snap(index,true);return}
    const from=visual.current||layout(target.current),to=layout(index);
    target.current=index;accessibility(index,true);
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){snap(index,true);return}
    let start;
    function frame(now){
      if(start===undefined)start=now;
      const t=Math.min(1,(now-start)/DURATION),p=metroEase(t);
      draw(from.map((v,i)=>({
        x:v.x+(to[i].x-v.x)*p,
        scale:v.scale+(to[i].scale-v.scale)*p,
        emphasis:v.emphasis+(to[i].emphasis-v.emphasis)*p
      })));
      if(t<1)raf.current=requestAnimationFrame(frame);
      else {raf.current=0;snap(index,true)}
    }
    raf.current=requestAnimationFrame(frame);
  }
  function request(index){
    if(!metrics.current)return;
    const id=items[mod(index,n)][0];
    if(index<n||index>n*(COPIES-1)-1){
      const delta=index-target.current;snap(target.current,true);index=target.current+delta;
    }
    if(id===activeRef.current){pending.current=null;animate(index);return}
    pending.current=index;navigateRef.current(id);
  }
  useLayoutEffect(()=>{
    measure();
    let live=true;
    const observer=new ResizeObserver(()=>{if(live)measure()});
    observer.observe(root.current);
    if(document.fonts?.status==='loading')document.fonts.ready.then(()=>{if(live)measure()});
    const el=root.current;
    const onWheel=e=>{
      if(e.ctrlKey)return;
      const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;
      if(!delta)return;
      e.preventDefault();
      const now=performance.now(),w=wheel.current;
      if(now-w.at>220)w.sum=0;
      w.sum+=delta*(e.deltaMode===1?16:e.deltaMode===2?100:1);
      if(Math.abs(w.sum)>=28&&now-w.at>180){const direction=Math.sign(w.sum);w.sum=0;w.at=now;request((pending.current??target.current)+direction)}
    };
    el.addEventListener('wheel',onWheel,{passive:false});
    return()=>{live=false;stop();observer.disconnect();el.removeEventListener('wheel',onWheel)};
  },[]);
  useLayoutEffect(()=>{
    const logical=items.findIndex(([id])=>id===activeId);
    if(logical<0||!metrics.current)return;
    const next=pending.current??nearest(target.current,logical,n);
    pending.current=null;
    if(next!==target.current||drag.current)animate(next);
  },[activeId]);
  function down(e){
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if(!visual.current)return;
    drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,base:null,moved:false};
  }
  function move(e){
    const g=drag.current;if(!g||g.id!==e.pointerId)return;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(!g.moved&&Math.abs(dx)>8&&Math.abs(dx)>Math.abs(dy)*1.35){
      g.moved=true;stop();g.base=visual.current;try{root.current.setPointerCapture(e.pointerId)}catch{}
    }
    if(g.moved)draw(g.base.map(v=>({...v,x:v.x+dx})));
  }
  function end(e,cancel=false){
    const g=drag.current;if(!g||g.id!==e.pointerId)return;
    drag.current=null;
    if(!g.moved)return;
    suppress.current=Date.now()+350;
    const dx=e.clientX-g.x;
    if(!cancel&&Math.abs(dx)>=35)request(target.current+(dx<0?1:-1));
    else animate(target.current);
  }
  return <nav ref={root} className="panorama panorama-loop" aria-label="Main navigation"
    onPointerDown={down} onPointerMove={move} onPointerUp={endPointer=>end(endPointer)} onPointerCancel={e=>end(e,true)}
    onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();request(target.current+(e.key==='ArrowRight'?1:-1))}}}>
    <div className="loop-measure" aria-hidden="true">{items.map(([id,label],i)=><span key={id} ref={el=>{probes.current[i]=el}}>{label}</span>)}<span className="loop-small-probe">Music</span></div>
    {Array.from({length:n*COPIES},(_,i)=>{
      const [id,label]=items[mod(i,n)];
      return <button type="button" key={i} ref={el=>{nodes.current[i]=el}} className="loop-item" tabIndex={-1} aria-label={label}
        onClick={()=>{if(Date.now()>suppress.current)request(i)}}><span>{label}</span></button>
    })}
  </nav>;
}

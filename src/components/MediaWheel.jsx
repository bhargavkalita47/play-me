import React,{useLayoutEffect,useEffect,useRef,useState} from 'react';
import {Music2,Play,Pause} from 'lucide-react';
import {metroEase} from '../motion.js';

// Adapted from Minimal PDF PickerWheel.java: fractional position, distance-
// based fading, release velocity and a settled selection. Browsing never
// starts playback or opens a collection without a separate activation.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function wheelGeometry(distance,pitch){
  const a=Math.abs(distance);
  return {y:distance*pitch+Math.sign(distance)*pitch*.30*(1-Math.exp(-a*1.5)),
    scale:.64+.36*Math.exp(-a*a*.72),
    opacity:Math.max(.06,1-a*a*.105),
    depth:Math.round(100-a*10)};
}
export function wheelVelocity(samples,now){
  const points=samples.filter(s=>now-s.t<=115);
  if(points.length<2||now-points.at(-1).t>75)return 0;
  const first=points[0],last=points.at(-1),dt=last.t-first.t;
  return dt<12?0:clamp((first.y-last.y)/dt,-3.8,3.8);
}
export function MediaWheel({items,label='Browse music',initialIndex=0,onFocus,onActivate,activeUri,playing=false,ranked=false,renderActions}){
  const root=useRef(null),nodes=useRef([]),position=useRef(initialIndex),frame=useRef(0),gesture=useRef(null),suppress=useRef(0),timer=useRef(0);
  const [selected,setSelected]=useState(initialIndex);
  const selectedRef=useRef(initialIndex),data=useRef(items),focus=useRef(onFocus),activate=useRef(onActivate);
  data.current=items;focus.current=onFocus;activate.current=onActivate;
  const pitch=useRef(90);
  const key=items.map(t=>t.uri).join('|');
  function stop(){cancelAnimationFrame(frame.current);frame.current=0;clearTimeout(timer.current)}
  function paint(value){
    const count=data.current.length;
    if(!count)return;
    position.current=clamp(value,0,count-1);
    const p=position.current;
    nodes.current.slice(0,count).forEach((node,i)=>{
      if(!node)return;
      const distance=i-p,g=wheelGeometry(distance,pitch.current);
      const visible=Math.abs(distance)<4.5;
      node.style.visibility=visible?'visible':'hidden';
      node.style.transform='translate3d(0,'+g.y+'px,0) scale('+g.scale+')';
      node.style.opacity=String(g.opacity);
      node.style.zIndex=String(g.depth);
      node.style.pointerEvents=visible?'auto':'none';
    });
    const nearest=clamp(Math.round(p),0,count-1);
    if(nearest!==selectedRef.current){selectedRef.current=nearest;setSelected(nearest)}
  }
  function commit(index){
    const i=clamp(Math.round(index),0,Math.max(0,data.current.length-1));
    paint(i);focus.current?.(data.current[i]||null);
  }
  function settle(index,thenActivate=false){
    stop();
    const to=clamp(Math.round(index),0,Math.max(0,data.current.length-1)),from=position.current;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||Math.abs(to-from)<.001){
      commit(to);if(thenActivate&&data.current[to])activate.current?.(data.current[to]);return;
    }
    const duration=Math.min(460,230+Math.abs(to-from)*50);
    let start;
    function tick(now){
      if(start===undefined)start=now;
      const t=Math.min(1,(now-start)/duration);
      paint(from+(to-from)*metroEase(t));
      if(t<1)frame.current=requestAnimationFrame(tick);
      else{frame.current=0;commit(to);if(thenActivate&&data.current[to])activate.current?.(data.current[to])}
    }
    frame.current=requestAnimationFrame(tick);
  }
  function coast(v){
    if(Math.abs(v)<.13||window.matchMedia('(prefers-reduced-motion: reduce)').matches){settle(position.current);return}
    stop();
    let last=performance.now(),start=last;
    function tick(now){
      const dt=Math.max(0,Math.min(64,now-last));last=now;
      const decay=Math.exp(-dt*.0042);
      const travel=v*(1-decay)/.0042;
      const next=position.current+travel/pitch.current;
      v*=decay;paint(next);
      const atEdge=next<0||next>data.current.length-1;
      if(!atEdge&&Math.abs(v)>.055&&now-start<1800)frame.current=requestAnimationFrame(tick);
      else settle(position.current);
    }
    frame.current=requestAnimationFrame(tick);
  }
  useLayoutEffect(()=>{
    if(!root.current)return;
    const el=root.current;
    const measure=()=>{pitch.current=parseFloat(getComputedStyle(el).getPropertyValue('--wheel-pitch'))||90;paint(position.current)};
    measure();const observer=new ResizeObserver(measure);observer.observe(el);
    const scroll=e=>{
      if(e.ctrlKey)return;
      e.preventDefault();stop();
      const delta=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?el.clientHeight:1);
      paint(position.current+delta/pitch.current);
      timer.current=setTimeout(()=>settle(position.current),130);
    };
    el.addEventListener('wheel',scroll,{passive:false});
    return()=>{stop();observer.disconnect();el.removeEventListener('wheel',scroll)};
  },[]);
  useLayoutEffect(()=>{
    stop();nodes.current.length=items.length;
    // Keep the existing focus when paging in more tracks; new collections
    // remount this component using a distinct key in the app.
    commit(clamp(position.current,0,Math.max(0,items.length-1)));
  },[key]);
  useEffect(()=>()=>{focus.current?.(null)},[]);
  function down(e){
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if(!data.current.length)return;
    stop();
    gesture.current={id:e.pointerId,start:e.clientY,last:e.clientY,x:e.clientX,moved:false,samples:[{y:e.clientY,t:performance.now()}]};
  }
  function move(e){
    const g=gesture.current;if(!g||g.id!==e.pointerId)return;
    if(!g.moved&&Math.abs(e.clientY-g.start)>6&&Math.abs(e.clientY-g.start)>Math.abs(e.clientX-g.x)){
      g.moved=true;try{root.current.setPointerCapture(e.pointerId)}catch{}
    }
    if(!g.moved)return;
    const now=performance.now();
    paint(position.current+(g.last-e.clientY)/pitch.current);
    g.last=e.clientY;g.samples.push({y:e.clientY,t:now});g.samples=g.samples.filter(s=>now-s.t<=115);
  }
  function end(e,cancel=false){
    const g=gesture.current;if(!g||g.id!==e.pointerId)return;
    gesture.current=null;
    if(!g.moved){if(cancel)settle(position.current);return}
    suppress.current=Date.now()+400;
    const now=performance.now();
    if(!cancel&&e.clientY!==g.last){paint(position.current+(g.last-e.clientY)/pitch.current);g.samples.push({y:e.clientY,t:now})}
    if(cancel)settle(position.current);else coast(wheelVelocity(g.samples,now));
  }
  const current=items[clamp(selected,0,Math.max(0,items.length-1))];
  if(!items.length)return <p className="empty wheel-empty">Nothing to display yet.</p>;
  return <div className="wheel-scene">
    <div className="media-wheel" ref={root} role="listbox" aria-label={label} aria-activedescendant={'wheel-item-'+selected} tabIndex={0}
      onPointerDown={down} onPointerMove={move} onPointerUp={e=>end(e)} onPointerCancel={e=>end(e,true)} onLostPointerCapture={e=>end(e,true)}
      onKeyDown={e=>{const step={ArrowUp:-1,ArrowDown:1,PageUp:-4,PageDown:4}[e.key];if(step){e.preventDefault();settle(Math.round(position.current)+step)}else if(e.key==='Home'||e.key==='End'){e.preventDefault();settle(e.key==='Home'?0:items.length-1)}else if(e.key==='Enter'||e.key===' '){e.preventDefault();settle(Math.round(position.current),true)}}}>
      {items.map((t,i)=><div id={'wheel-item-'+i} key={t.uri+'-'+i} role="option" aria-selected={i===selected} ref={el=>{nodes.current[i]=el}} className="wheel-item" onClick={()=>{if(Date.now()<=suppress.current)return;const centered=Math.abs(position.current-i)<.025;settle(i,centered)}}>
        {ranked&&<span className="wheel-rank">{String(i+1).padStart(2,'0')}</span>}
        <div className="wheel-art">{t.image?<img src={t.image} alt="" loading={Math.abs(i-initialIndex)<4?'eager':'lazy'} decoding="async" draggable={false}/>:<Music2 size={32} strokeWidth={1.2}/>}</div>
        <div className="wheel-info"><strong>{t.name}</strong><small>{t.artist}</small></div>
        {activeUri===t.uri&&<span className="wheel-playing" aria-label={playing?'Playing':'Paused'}>{playing?<Pause size={20}/>:<Play size={20}/>}</span>}
      </div>)}
    </div>
    <div className="wheel-actions">{current&&renderActions?.(current,selected)}<span className="wheel-count">{String(selected+1).padStart(2,'0')} / {String(items.length).padStart(2,'0')}</span></div>
  </div>;
}

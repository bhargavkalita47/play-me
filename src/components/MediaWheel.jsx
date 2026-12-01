import React,{useId,useLayoutEffect,useRef,useState} from 'react';
import {Music2} from 'lucide-react';
// The carousel uses orbital geometry and responsive settling.

// Adapted from Minimal PDF PickerWheel.java: fractional position, distance-
// based fading, release velocity and a settled selection. Browsing never
// starts playback or opens a collection without a separate activation.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const wrap=(v,n)=>n?((v%n)+n)%n:0;
export function circularDistance(index,position,period){return wrap(index-position+period/2,period)-period/2}
// Project the front arc of a virtual horizontal ring. One angular
// coordinate drives horizontal travel, depth, elevation and tangent turn.
export function wheelGeometry(distance,pitch,width=Infinity,size=pitch/.86){
  const a=Math.abs(distance),angle=Math.atan(distance*1.65);
  const front=Math.cos(angle),recession=1-front;
  // Widen the orbit only as covers occupy more of the viewport, so
  // adjacent foreground sleeves still clear each other at the handoff.
  const radiusFactor=.82+.15*clamp((size/width-.55)/.11,0,1);
  const radius=radiusFactor*Math.max(0,Math.min(size*1.38,width/2-size*.13));
  const scale=1/(1+1.75*recession);
  // Spread the outer silhouettes progressively instead of compressing
  // all rear covers into one edge. Keep the existing close front spacing.
  const fan=clamp((a-1)/2,0,1);
  const spread=size*.09*fan*fan*(3-2*fan);
  const limit=Math.max(0,width/2-4-size*scale*.48);
  const x=Math.sign(distance)*Math.min(limit,Math.abs(radius*Math.sin(angle))+spread);
  const y=-size*(.26*recession+.035*Math.max(0,a-1));
  const turn=29*Math.sin(angle);
  const fade=clamp((4-a)/.8,0,1);
  const opacity=fade*fade*(3-2*fade);
  const shade=.47*recession+.12*clamp((a-1)/2,0,1);
  return {x,y,turn,scale,opacity,shade,recession,depth:Math.round(10000-a*1000)};
}
export function wheelVelocity(samples,now){
  const points=samples.filter(s=>now-s.t<=115);
  if(points.length<2||now-points.at(-1).t>75)return 0;
  const first=points[0],last=points.at(-1),dt=last.t-first.t;
  return dt<12?0:clamp((first.x-last.x)/dt,-3.8,3.8);
}
export function MediaWheel({items,label='Browse music',initialIndex=0,onFocus,onActivate,activeUri,playing=false,ranked=false,renderActions,embedded=false,round=false}){
  const wheelId=useId();
  const root=useRef(null),nodes=useRef([]),position=useRef(initialIndex),frame=useRef(0),gesture=useRef(null),suppress=useRef(0),timer=useRef(0);
  const [selected,setSelected]=useState(initialIndex);
  const visibleSlots=useRef(new Set()),centerSlot=useRef(-1);
  const selectedRef=useRef(initialIndex),data=useRef(items),focus=useRef(onFocus),activate=useRef(onActivate);
  data.current=items;focus.current=onFocus;activate.current=onActivate;
  const pitch=useRef(118),viewportWidth=useRef(0),artSize=useRef(0);
  const dragFrame=useRef(0),dragGoal=useRef(null);
  const dragPitch=()=>Math.max(1,artSize.current*.9);
  const key=items.map(t=>t.uri+'@'+(t.image||'')).join('|');
  const copies=n=>n<=1?1:Math.ceil(9/n);
  const period=n=>n*copies(n);
  const indexAt=p=>wrap(Math.round(p),data.current.length);
  const slotAt=p=>wrap(Math.round(p),period(data.current.length));
  const destination=slot=>position.current+circularDistance(slot,position.current,period(data.current.length));
  function stop(){
    cancelAnimationFrame(frame.current);frame.current=0;
    cancelAnimationFrame(dragFrame.current);dragFrame.current=0;dragGoal.current=null;
    clearTimeout(timer.current);
  }
  function queuePaint(goal){
    dragGoal.current=goal;
    if(dragFrame.current)return;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){paint(goal);return}
    let last=performance.now();
    function tick(now){
      const dt=Math.max(1,Math.min(48,now-last));last=now;
      const target=dragGoal.current;
      if(target===null){dragFrame.current=0;return}
      const remaining=target-position.current;
      if(data.current.length<=1||Math.abs(remaining)<.003){
        paint(target);dragFrame.current=0;return;
      }
      paint(position.current+remaining*(1-Math.exp(-dt/16)));
      dragFrame.current=requestAnimationFrame(tick);
    }
    dragFrame.current=requestAnimationFrame(tick);
  }
  function paint(value){
    const count=data.current.length;
    if(!count)return;
    position.current=count===1?0:value;
    const p=position.current,total=period(count),center=slotAt(p);
    const next=new Set();
    for(let j=Math.floor(p)-3;j<=Math.ceil(p)+3;j++){
      const i=wrap(j,total);
      if(next.has(i))continue;
      const node=nodes.current[i];if(!node)continue;
      const distance=circularDistance(i,p,total);
      if(Math.abs(distance)>=4)continue;
      const g=wheelGeometry(distance,pitch.current,viewportWidth.current,artSize.current);
      next.add(i);
      if(!visibleSlots.current.has(i)){
        node.style.visibility='visible';node.style.pointerEvents='auto';
        const img=node.querySelector('img[data-cover]');
        if(img&&img.getAttribute('src')!==img.dataset.cover)img.src=img.dataset.cover;
      }
      node.style.transform='translate3d('+g.x.toFixed(2)+'px,'+g.y.toFixed(2)+'px,0) perspective(1200px) scale('+g.scale.toFixed(4)+') rotateY('+g.turn.toFixed(2)+'deg)';
      node.style.setProperty('--cover-shade',g.shade.toFixed(3));
      node.style.opacity=g.opacity.toFixed(3);
      const z=String(g.depth);if(node.style.zIndex!==z)node.style.zIndex=z;
    }
    visibleSlots.current.forEach(i=>{if(!next.has(i)&&nodes.current[i]){
      const node=nodes.current[i];node.style.visibility='hidden';node.style.pointerEvents='none';
    }});
    visibleSlots.current=next;
    if(centerSlot.current!==center){
      const prev=nodes.current[centerSlot.current],node=nodes.current[center];
      if(prev){prev.dataset.centered='false';prev.setAttribute('aria-selected','false');prev.setAttribute('aria-hidden','true')}
      if(node){node.dataset.centered='true';node.setAttribute('aria-selected','true');node.setAttribute('aria-hidden','false')}
      centerSlot.current=center;
      root.current?.setAttribute('aria-activedescendant',wheelId+'-item-'+center);
    }
    const nearest=indexAt(p);
    if(nearest!==selectedRef.current){selectedRef.current=nearest;setSelected(nearest)}
  }
  function commit(index){
    const i=Math.round(index);
    // Normalize by the clone period only, preserving visible geometry.
    paint(wrap(i,period(data.current.length)));focus.current?.(data.current[indexAt(i)]||null);
  }
  function settle(index,thenActivate=false,velocity=0){
    stop();
    const to=data.current.length===1?0:Math.round(index),from=position.current;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||Math.abs(to-from)<.001){
      commit(to);if(thenActivate&&data.current[indexAt(to)])activate.current?.(data.current[indexAt(to)]);return;
    }
    const duration=Math.min(620,260+Math.abs(to-from)*100);
    const slope=clamp((velocity*duration)/(dragPitch()*(to-from)),0,.85);
    let start;
    function tick(now){
      if(start===undefined)start=now;
      const t=Math.min(1,(now-start)/duration);
      // Cubic Hermite: continuous entry velocity, zero velocity at rest.
      const eased=t*t*(3-2*t)+slope*t*(1-t)*(1-t);
      paint(from+(to-from)*eased);
      if(t<1)frame.current=requestAnimationFrame(tick);
      else{frame.current=0;commit(to);if(thenActivate&&data.current[indexAt(to)])activate.current?.(data.current[indexAt(to)])}
    }
    frame.current=requestAnimationFrame(tick);
  }
  function coast(v,target=dragGoal.current??position.current){
    // One controlled glide rather than a fast exponential fling followed
    // by a second independent snap animation.
    const p=target;
    if(data.current.length<=1||window.matchMedia('(prefers-reduced-motion: reduce)').matches){settle(p);return}
    const projected=clamp(v*110/dragPitch(),-.85,.85);
    settle(p+projected,false,v);
  }
  useLayoutEffect(()=>{
    if(!root.current)return;
    const el=root.current;
    const measure=()=>{
      // Derive artwork size from the real available viewport, not vh
      // estimates that can put the wheel underneath Chrome's browser bars.
      const width=el.clientWidth,height=el.clientHeight;
      const size=Math.max(1,Math.min(width*.66,width<700?440:580,height*.68));
      const lift=Math.max(0,(height-size)/2-22);
      if(Math.abs(viewportWidth.current-width)<1&&Math.abs(artSize.current-size)<.75){
        el.parentElement?.style.setProperty('--wheel-caption-lift',lift+'px');return;
      }
      viewportWidth.current=width;artSize.current=size;
      el.style.setProperty('--wheel-art-size',size+'px');
      // Keep the caption visually attached to the cover without changing
      // the measured flex height or creating a ResizeObserver feedback loop.
      el.parentElement?.style.setProperty('--wheel-caption-lift',lift+'px');
      pitch.current=Math.max(1,size*.86);
      paint(position.current);
    };
    measure();const observer=new ResizeObserver(measure);observer.observe(el);
    const scroll=e=>{
      if(e.ctrlKey)return;
      // In the home hub, vertical scroll belongs to full-screen sections.
      // Trackpad horizontal scroll and Shift+wheel browse the covers.
      const horizontal=Math.abs(e.deltaX)>Math.abs(e.deltaY);
      if(embedded&&!horizontal&&!e.shiftKey)return;
      const raw=horizontal?e.deltaX:e.deltaY;
      if(!raw)return;
      e.preventDefault();if(frame.current)stop();
      clearTimeout(timer.current);
      const delta=raw*(e.deltaMode===1?18:e.deltaMode===2?el.clientWidth:1);
      queuePaint((dragGoal.current??position.current)+delta/dragPitch());
      timer.current=setTimeout(()=>settle(dragGoal.current??position.current),85);
    };
    // Native touch events keep Android swipes independent of React pointer
    // capture. Only consume horizontal gestures; vertical ones remain native.
    const findTouch=(e,id)=>Array.from(e.changedTouches).find(t=>t.identifier===id);
    const touchStart=e=>{
      if(e.touches.length!==1||!data.current.length)return;
      stop();
      const t=e.changedTouches[0],option=e.target.closest?.('[data-wheel-index]');
      gesture.current={type:'touch',id:t.identifier,start:t.clientX,startY:t.clientY,last:t.clientX,
        axis:null,origin:position.current,index:option?Number(option.dataset.wheelIndex):null,
        samples:[{x:t.clientX,t:performance.now()}]};
    };
    const touchMove=e=>{
      const g=gesture.current;if(g?.type!=='touch')return;
      const t=findTouch(e,g.id);if(!t)return;
      const dx=t.clientX-g.start,dy=t.clientY-g.startY;
      if(!g.axis){
        if(Math.max(Math.abs(dx),Math.abs(dy))<6)return;
        g.axis=Math.abs(dx)>=Math.abs(dy)?'x':'y';
      }
      if(g.axis!=='x')return;
      if(e.cancelable)e.preventDefault();
      const now=performance.now();
      queuePaint(g.origin-dx/dragPitch());
      g.last=t.clientX;g.samples.push({x:t.clientX,t:now});
      g.samples=g.samples.filter(s=>now-s.t<=115);
    };
    const touchFinish=(e,cancel=false)=>{
      const g=gesture.current;if(g?.type!=='touch')return;
      const t=findTouch(e,g.id);if(!t&&!cancel)return;
      gesture.current=null;
      if(cancel||g.axis==='y'){settle(position.current);return}
      if(e.cancelable)e.preventDefault();
      suppress.current=Date.now()+500;
      if(g.axis==='x'){
        const now=performance.now(),dx=t.clientX-g.start;
        const target=g.origin-dx/dragPitch();
        if(t.clientX!==g.last)g.samples.push({x:t.clientX,t:now});
        const v=wheelVelocity(g.samples,now);
        // A deliberate short flick must advance at least one cover even
        // when its displacement is less than half the cover pitch.
        const initial=Math.round(g.origin);
        if(Math.abs(dx)>=18&&Math.round(target+clamp(v*110/dragPitch(),-.85,.85))===initial){
          settle(initial-Math.sign(dx),false,v);
        }else coast(v,target);
      }else if(g.index!==null){
        const to=destination(g.index);
        settle(to,Math.abs(position.current-to)<.025);
      }else settle(position.current);
    };
    const touchEnd=e=>touchFinish(e),touchCancel=e=>touchFinish(e,true);
    el.addEventListener('wheel',scroll,{passive:false});
    el.addEventListener('touchstart',touchStart,{passive:true});
    el.addEventListener('touchmove',touchMove,{passive:false});
    el.addEventListener('touchend',touchEnd,{passive:false});
    el.addEventListener('touchcancel',touchCancel,{passive:true});
    return()=>{stop();observer.disconnect();el.removeEventListener('wheel',scroll);
      el.removeEventListener('touchstart',touchStart);el.removeEventListener('touchmove',touchMove);
      el.removeEventListener('touchend',touchEnd);el.removeEventListener('touchcancel',touchCancel)};

  },[]);
  useLayoutEffect(()=>{
    stop();nodes.current.length=period(items.length);
    visibleSlots.current.forEach(i=>{const node=nodes.current[i];if(node){node.style.visibility='hidden';node.style.pointerEvents='none';node.dataset.centered='false';node.setAttribute('aria-selected','false');node.setAttribute('aria-hidden','true')}});
    visibleSlots.current.clear();centerSlot.current=-1;
    // Keep the existing focus when paging in more tracks; new collections
    // remount this component using a distinct key in the app.
    commit(Math.min(selectedRef.current,Math.max(0,items.length-1)));
  },[key]);
  function down(e){
    if(e.pointerType==='touch'||e.button!==0||!e.isPrimary)return;
    if(!data.current.length)return;
    stop();
    gesture.current={id:e.pointerId,type:'pointer',start:e.clientX,last:e.clientX,y:e.clientY,origin:position.current,moved:false,samples:[{x:e.clientX,t:performance.now()}]};
  }
  function move(e){
    const g=gesture.current;if(!g||g.type!=='pointer'||g.id!==e.pointerId)return;
    if(!g.moved&&Math.abs(e.clientX-g.start)>6&&Math.abs(e.clientX-g.start)>Math.abs(e.clientY-g.y)){
      g.moved=true;try{root.current.setPointerCapture(e.pointerId)}catch{}
    }
    if(!g.moved)return;
    const now=performance.now();
    queuePaint(g.origin-(e.clientX-g.start)/dragPitch());
    g.last=e.clientX;g.samples.push({x:e.clientX,t:now});g.samples=g.samples.filter(s=>now-s.t<=115);
  }
  function end(e,cancel=false){
    const g=gesture.current;if(!g||g.type!=='pointer'||g.id!==e.pointerId)return;
    gesture.current=null;
    if(!g.moved){if(cancel)settle(position.current);return}
    suppress.current=Date.now()+400;
    const now=performance.now();
    if(!cancel&&e.clientX!==g.last)g.samples.push({x:e.clientX,t:now});
    if(cancel)settle(position.current);else coast(wheelVelocity(g.samples,now),g.origin-(e.clientX-g.start)/dragPitch());
  }
  const current=items[wrap(selected,items.length)];
  if(!items.length)return <p className="empty wheel-empty">Nothing to display yet.</p>;
  return <div className={"wheel-scene"+(embedded?" home-wheel":"")}>
    <div className="media-wheel" ref={root} role="listbox" aria-orientation="horizontal" aria-label={label} aria-activedescendant={wheelId+'-item-'+slotAt(position.current)} tabIndex={0}
      onPointerDown={down} onPointerMove={move} onPointerUp={e=>end(e)} onPointerCancel={e=>end(e,true)} onLostPointerCapture={e=>end(e,true)}
      onKeyDown={e=>{const step={ArrowLeft:-1,ArrowRight:1,PageUp:-4,PageDown:4}[e.key];if(step){e.preventDefault();settle(Math.round(position.current)+step)}else if(e.key==='Home'||e.key==='End'){e.preventDefault();settle(position.current+circularDistance(e.key==='Home'?0:items.length-1,position.current,items.length))}else if(e.key==='Enter'||e.key===' '){e.preventDefault();settle(Math.round(position.current),true)}}}>
      {Array.from({length:period(items.length)},(_,i)=>{
        const t=items[i%items.length];
        return <div id={wheelId+'-item-'+i} key={t.uri+'-'+i} role="option" aria-label={t.name+(t.artist?', '+t.artist:'')} data-wheel-index={i} aria-hidden={true} aria-selected={false} ref={el=>{nodes.current[i]=el}} className="wheel-item" onClick={()=>{if(Date.now()<=suppress.current)return;const to=destination(i),centered=Math.abs(position.current-to)<.025;settle(to,centered)}}>
          <div className={"wheel-art"+(round?" wheel-art-round":"")}>{t.image?<img data-cover={t.image} alt="" decoding="async" draggable={false}/>:<Music2 size={44} strokeWidth={1.2}/>}</div>
        </div>
      })}
    </div>
    <div className="wheel-focus-text" aria-live="off">{current&&<><strong>{current.name}</strong><small>{current.artist}</small></>}</div>
    {renderActions&&<div className="wheel-actions">{current&&renderActions(current,selected)}</div>}
  </div>;
}

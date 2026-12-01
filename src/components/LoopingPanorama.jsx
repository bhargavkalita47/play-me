import React,{useLayoutEffect,useRef} from 'react';

const COPIES=7;
const mod=(n,m)=>((n%m)+m)%m;
const middle=(index,n)=>Math.floor(COPIES/2)*n+mod(index,n);
const nearest=(from,id,n)=>{
  const forward=mod(id-mod(from,n),n);
  return from+(forward>n/2?forward-n:forward);
};
const DURATION=340;
const FRICTION=0.0055; // exponential decay per millisecond
const STOP_SPEED=0.055;
const MAX_SPEED=4.5;
const SAMPLE_WINDOW=110;

// Estimate release velocity from the most recent pointer movement, not
// the total gesture. A pause before release should not cause a fling.
export function releaseVelocity(samples,now){
  const recent=samples.filter(sample=>now-sample.t<=SAMPLE_WINDOW);
  if(recent.length<2||now-recent[recent.length-1].t>70)return 0;
  const first=recent[0],last=recent[recent.length-1];
  const dt=last.t-first.t;
  if(dt<12)return 0;
  return Math.max(-MAX_SPEED,Math.min(MAX_SPEED,(first.x-last.x)/dt));
}
export function momentumStep(velocity,dt){
  const decay=Math.exp(-FRICTION*dt);
  return {travel:velocity*(1-decay)/FRICTION,velocity:velocity*decay};
}

// Reserve just enough space after a selected title for the next title's
// expansion. Otherwise a short title followed by a long one (all -> music)
// can push the rest of the strip backwards. Solve the cyclic spacing
// constraints, keeping actual text size and the normal small-title gaps.
export function activeFootprints(widths,scale,gap){
  const slots=widths.slice(),n=slots.length;
  const minimumTravel=Math.max(1,gap);
  for(let pass=0;pass<n;pass++){
    let changed=false;
    for(let i=n-1;i>=0;i--){
      const j=(i+1)%n;
      const needed=slots[j]-widths[j]*scale-gap+minimumTravel;
      if(needed>slots[i]+1e-7){slots[i]=needed;changed=true}
    }
    if(!changed)break;
  }
  return slots;
}
// Every label moves in the same direction between adjacent pivots.
// Width reservations remain part of the settled geometry, so completing
// an animation or rebasing the infinite strip cannot introduce a jump.
export function panoramaLayout(active,widths,scale,gap,pad,copies=COPIES){
  const n=widths.length,count=n*copies,slots=activeFootprints(widths,scale,gap);
  const items=Array.from({length:count},(_,i)=>({
    x:0,scale:i===active?1:scale,emphasis:i===active?1:0
  }));
  const width=i=>i===active?slots[mod(i,n)]:widths[mod(i,n)]*scale;
  items[active].x=pad;
  for(let i=active+1;i<count;i++)items[i].x=items[i-1].x+width(i-1)+gap;
  for(let i=active-1;i>=0;i--)items[i].x=items[i+1].x-width(i)-gap;
  return items;
}
// A fractional index represents the live gesture, not a selected page.
// Blend adjacent settled layouts with no easing during direct manipulation.
export function fractionalLayout(position,widths,scale,gap,pad,copies=COPIES){
  const count=widths.length*copies;
  const p=Math.max(0,Math.min(count-1,position));
  const i=Math.floor(p),f=p-i;
  const a=panoramaLayout(i,widths,scale,gap,pad,copies);
  if(f===0||i===count-1)return a;
  const b=panoramaLayout(i+1,widths,scale,gap,pad,copies);
  return a.map((v,j)=>({
    x:v.x+(b[j].x-v.x)*f,
    scale:v.scale+(b[j].scale-v.scale)*f,
    emphasis:v.emphasis+(b[j].emphasis-v.emphasis)*f
  }));
}
// Each pivot uses the same physical gesture distance, regardless of the
// measured text width. Widths still determine actual label geometry.
export function gestureStride(largeFontSize){
  return Math.max(145,Math.min(240,largeFontSize*2.3));
}
export function advancePosition(position,pixels,stride){
  if(!Number.isFinite(position)||!Number.isFinite(pixels)||!Number.isFinite(stride)||stride<=0)return position;
  return position+pixels/stride;
}
const LoopingPanorama=React.memo(function LoopingPanorama({items,activeId,onNavigate,compact=false}){
  const n=items.length;
  const root=useRef(null),nodes=useRef([]),probes=useRef([]);
  const metrics=useRef(null),visual=useRef(null),target=useRef(middle(items.findIndex(([id])=>id===activeId),n));
  const position=useRef(target.current);
  const compactMix=useRef(compact?1:0),morphFrame=useRef(0),visible=useRef(new Set()),drawWidth=useRef(0);
  const raf=useRef(0),coasting=useRef(false),pending=useRef(null),drag=useRef(null),suppress=useRef(0),wheel=useRef({at:0,sum:0});
  const activeRef=useRef(activeId),navigateRef=useRef(onNavigate);
  activeRef.current=activeId;navigateRef.current=onNavigate;
  function stop(){if(raf.current)cancelAnimationFrame(raf.current);raf.current=0;coasting.current=false}
  function draw(frame){
    if(!metrics.current)return;
    visual.current=frame;
    const next=new Set(),widths=metrics.current.widths,viewport=drawWidth.current;
    frame.forEach((v,i)=>{
      const w=Math.max(1,widths[mod(i,n)]*v.scale);
      if(v.x+w<-32||v.x>viewport+32)return;
      const el=nodes.current[i];if(!el)return;
      next.add(i);
      if(!visible.current.has(i))el.style.visibility='visible';
      el.style.transform='translate3d('+v.x.toFixed(2)+'px,0,0)';
      const width=w.toFixed(2)+'px';
      if(el.style.width!==width)el.style.width=width;
      const label=el.firstElementChild;
      label.style.transform='scale('+v.scale.toFixed(4)+')';
      label.style.opacity=String((.60+.40*v.emphasis)*(1-compactMix.current)+(.65+.35*v.emphasis)*compactMix.current);
    });
    visible.current.forEach(i=>{if(!next.has(i)&&nodes.current[i])nodes.current[i].style.visibility='hidden'});
    visible.current=next;
  }
  function layout(index){
    const m=metrics.current;
    const full=fractionalLayout(index,m.widths,m.scale,m.gap,m.pad),mix=compactMix.current;
    if(mix<=0)return full;
    const small=m.scale*.76;
    const flat=fractionalLayout(index,m.widths.map(w=>w*small),1,m.gap*.9,m.pad);
    return full.map((v,i)=>({
      x:v.x+(flat[i].x-v.x)*mix,
      scale:v.scale+(small-v.scale)*mix,
      emphasis:v.emphasis
    }));
  }
  function renderPosition(index){
    position.current=index;
    draw(layout(index));
  }
  function rebaseDrag(index){
    // Keep the rendered coordinate in the middle copy. Translating by a
    // whole cycle only changes clone identities, never visible geometry.
    const rebased=middle(Math.floor(index),n)+(index-Math.floor(index));
    const shift=rebased-index;
    if(Math.abs(shift)>.5)target.current=nearest(Math.round(rebased),mod(target.current,n),n);
    renderPosition(rebased);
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
    stop();target.current=middle(index,n);renderPosition(target.current);accessibility(target.current,focus);
  }
  function measure(){
    const el=root.current;if(!el||!probes.current[0])return;
    drawWidth.current=el.clientWidth;
    const style=getComputedStyle(el),large=parseFloat(getComputedStyle(probes.current[0]).fontSize);
    const small=parseFloat(getComputedStyle(el.querySelector('.loop-small-probe')).fontSize);
    if(!large||!small)return;
    const next={widths:probes.current.slice(0,n).map(p=>p.getBoundingClientRect().width),scale:small/large,gap:parseFloat(style.columnGap)||12,pad:parseFloat(style.paddingLeft)||0,stride:gestureStride(large)};
    const old=metrics.current;
    // Content changes and scrollbar appearance can trigger ResizeObserver.
    // Ignore them unless actual title geometry changed. Never cancel a
    // running transition or reset a fractional gesture on remeasurement.
    const same=old&&['scale','gap','pad','stride'].every(k=>Math.abs(old[k]-next[k])<.01)&&next.widths.every((w,i)=>Math.abs(w-old.widths[i])<.1);
    if(!same){
      metrics.current=next;
      if(old)renderPosition(position.current);
      else snap(target.current,true);
    }
    if(same)renderPosition(position.current);
    el.dataset.ready='true';
  }
  function animate(index){
    if(!metrics.current)return;
    stop();
    if(index<0||index>=n*COPIES){snap(index,true);return}
    const from=position.current;
    target.current=index;accessibility(index,true);
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){snap(index,true);return}
    let start;
    function frame(now){
      if(start===undefined)start=now;
      const t=Math.min(1,(now-start)/DURATION),p=1-Math.pow(1-t,3);
      renderPosition(from+(index-from)*p);
      if(t<1)raf.current=requestAnimationFrame(frame);
      else {raf.current=0;snap(index,true)}
    }
    raf.current=requestAnimationFrame(frame);
  }
  function coast(velocity){
    if(!metrics.current||window.matchMedia('(prefers-reduced-motion: reduce)').matches||Math.abs(velocity)<.17){
      request(Math.round(position.current));return;
    }
    stop();coasting.current=true;
    let previous=performance.now(),started=previous;
    function frame(now){
      const dt=Math.max(0,now-previous);previous=now;
      const step=momentumStep(velocity,dt);
      velocity=step.velocity;
      const m=metrics.current;
      rebaseDrag(advancePosition(position.current,step.travel,m.stride));
      if(Math.abs(velocity)>STOP_SPEED&&now-started<1000){
        raf.current=requestAnimationFrame(frame);
      }else{
        raf.current=0;coasting.current=false;
        request(Math.round(position.current));
      }
    }
    raf.current=requestAnimationFrame(frame);
  }
  function request(index){
    if(!metrics.current)return;
    const id=items[mod(index,n)][0];
    if(index<n||index>n*(COPIES-1)-1){
      const shift=middle(Math.floor(position.current),n)-Math.floor(position.current);
      renderPosition(position.current+shift);target.current+=shift;index+=shift;
    }
    if(id===activeRef.current){pending.current=null;animate(index);return}
    pending.current=index;navigateRef.current(id);
  }
  useLayoutEffect(()=>{
    measure();
    let live=true;
    const observer=new ResizeObserver(entries=>{if(live&&Math.abs(entries[0].contentRect.width+parseFloat(getComputedStyle(root.current).paddingLeft||0)+parseFloat(getComputedStyle(root.current).paddingRight||0)-drawWidth.current)>1)measure()});
    observer.observe(root.current);
    const viewportResize=()=>{if(live)measure()};window.addEventListener('resize',viewportResize,{passive:true});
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
    return()=>{live=false;stop();observer.disconnect();window.removeEventListener('resize',viewportResize);el.removeEventListener('wheel',onWheel)};
  },[]);
  useLayoutEffect(()=>{
    const logical=items.findIndex(([id])=>id===activeId);
    if(logical<0||!metrics.current)return;
    const next=pending.current??nearest(Math.round(position.current),logical,n);
    pending.current=null;
    if(next!==target.current||Math.abs(position.current-next)>1e-5)animate(next);
  },[activeId]);
  useLayoutEffect(()=>{
    cancelAnimationFrame(morphFrame.current);
    const from=compactMix.current,to=compact?1:0;
    if(Math.abs(from-to)<.001)return;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      compactMix.current=to;if(metrics.current)renderPosition(position.current);return;
    }
    let start;
    function tick(now){
      if(start===undefined)start=now;
      const t=Math.min(1,(now-start)/300),eased=t*t*(3-2*t);
      compactMix.current=from+(to-from)*eased;
      if(metrics.current)renderPosition(position.current);
      if(t<1)morphFrame.current=requestAnimationFrame(tick);
    }
    morphFrame.current=requestAnimationFrame(tick);
    return()=>cancelAnimationFrame(morphFrame.current);
  },[compact]);
  function down(e){
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if(!visual.current)return;
    const interrupted=coasting.current;
    if(interrupted){stop();pending.current=null}
    drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,moved:false,interrupted,samples:[{x:e.clientX,t:performance.now()}]};
  }
  function move(e){
    const g=drag.current;if(!g||g.id!==e.pointerId)return;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(!g.moved&&Math.abs(dx)>8&&Math.abs(dx)>Math.abs(dy)*1.35){
      g.moved=true;stop();pending.current=null;try{root.current.setPointerCapture(e.pointerId)}catch{}
    }
    if(g.moved){
      const m=metrics.current,travel=g.lastX-e.clientX;
      g.lastX=e.clientX;
      const now=performance.now();
      g.samples.push({x:e.clientX,t:now});
      g.samples=g.samples.filter(sample=>now-sample.t<=SAMPLE_WINDOW);
      if(travel)rebaseDrag(advancePosition(position.current,travel,m.stride));
    }
  }
  function end(e,cancel=false){
    const g=drag.current;if(!g||g.id!==e.pointerId)return;
    drag.current=null;
    if(!g.moved){
      if(g.interrupted){suppress.current=Date.now()+350;request(Math.round(position.current))}
      return;
    }
    suppress.current=Date.now()+350;
    const m=metrics.current,now=performance.now();
    if(!cancel&&e.clientX!==g.lastX){
      rebaseDrag(advancePosition(position.current,g.lastX-e.clientX,m.stride));
      g.samples.push({x:e.clientX,t:now});
    }
    if(cancel){
      const selected=items.findIndex(([id])=>id===activeRef.current);
      request(nearest(Math.round(position.current),selected,n));return;
    }
    // Only the final resting title changes the page; no API fetch per crossed item.
    coast(releaseVelocity(g.samples,now));
  }
  return <nav ref={root} className="panorama panorama-loop" aria-label="Main navigation"
    onPointerDown={down} onPointerMove={move} onPointerUp={endPointer=>end(endPointer)} onPointerCancel={e=>end(e,true)}
    onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();request(Math.round(position.current)+(e.key==='ArrowRight'?1:-1))}}}>
    <div className="loop-measure" aria-hidden="true">{items.map(([id,label],i)=><span key={id} ref={el=>{probes.current[i]=el}}>{label}</span>)}<span className="loop-small-probe">Music</span></div>
    {Array.from({length:n*COPIES},(_,i)=>{
      const [id,label]=items[mod(i,n)];
      return <button type="button" key={i} ref={el=>{nodes.current[i]=el}} className="loop-item" tabIndex={-1} aria-label={label}
        onClick={()=>{if(Date.now()>suppress.current)request(i)}}><span>{label}</span></button>
    })}
  </nav>;
});
export default LoopingPanorama;

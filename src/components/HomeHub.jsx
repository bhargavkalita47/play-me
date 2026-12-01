import React,{useLayoutEffect,useRef,useState,useMemo} from 'react';
import {ChevronRight,Search} from 'lucide-react';
import {MediaWheel} from './MediaWheel.jsx';

export const HOME_SECTIONS=[
 ['all','all'],['top','music'],['recent','history'],['artists','artists'],['albums','albums'],['playlists','playlists'],['mixes','mixes'],['liked','liked'],['rediscover','rediscover'],['explore','explore']
];
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export function sectionMotion(distance){
 const d=Math.min(1,Math.abs(distance));
 return {titleScale:1-.42*d,titleOpacity:1-d,bodyOpacity:1-d*.94,bodyY:distance*24};
}
function unique(items){return [...new Map(items.filter(t=>t?.uri).map(t=>[t.uri,t])).values()]}
function Rail({items,onActivate,onFocus,label,round=false,initialIndex=0}){
 return <MediaWheel embedded items={items} label={label} round={round} initialIndex={initialIndex}
   onFocus={onFocus} onActivate={t=>onActivate(t,items)}/>;
}
export const HomeHub=React.memo(function HomeHub({data,loading,errors,allowed,authenticated,request,onSection,onArtwork,onJump,onOpen,onActivate,onConnect,onRetry,onExplore,onScrollDirection}){
 const root=useRef(null),sections=useRef([]),frame=useRef(0),motion=useRef(0),settleTimer=useRef(0),program=useRef(false),last=useRef(-1),callbacks=useRef({});
 callbacks.current={onSection,onArtwork,onScrollDirection};
 const scrollAnchor=useRef(0),lastDirection=useRef(null),painted=useRef(new Map());
 const [windowIndex,setWindowIndex]=useState(()=>Math.max(0,HOME_SECTIONS.findIndex(([id])=>id===(request?.id||'all'))));
 const windowRef=useRef(windowIndex);
 function direction(next){if(lastDirection.current!==next){lastDirection.current=next;callbacks.current.onScrollDirection?.(next)}}
 const ids=HOME_SECTIONS.map(([id])=>id);
 const groups=useMemo(()=>{
 const top=data.top||[],recent=unique(data.recent||[]),artists=data.artists||[],albums=data.albums||[],playlists=data.playlists||[],liked=data.liked||[];
 const mixes=playlists.filter(t=>/\b(mix|radio|daily mix|on repeat|repeat rewind|discover weekly|release radar)\b/i.test(t.name));
 const known=new Set([...top,...recent].map(t=>t.uri));
 const rediscover=(data.longTerm||[]).filter(t=>!known.has(t.uri));
 return {all:unique([...recent,...top]).slice(0,8),top,recent,artists,albums,playlists,mixes,liked,rediscover,explore:[]};
 },[data]);
 const {artists}=groups;
 const groupRef=useRef(groups);groupRef.current=groups;
 const sectionFocus=useRef({});
 function artworkFor(id){const list=groupRef.current[id]||[];return (list.find(t=>t.uri===sectionFocus.current[id]?.uri)||list[0])?.image||null}
 function focusSection(id,t){sectionFocus.current[id]=t;if(ids[last.current]===id)callbacks.current.onArtwork?.(artworkFor(id))}
 function publish(index){
   const id=ids[index];if(!id)return;
   callbacks.current.onSection?.(id);
   callbacks.current.onArtwork?.(artworkFor(id));
   last.current=index;
 }
 function paint(){
   const el=root.current;if(!el)return;
   const h=Math.max(1,el.clientHeight),p=el.scrollTop/h;
   sections.current.forEach((node,i)=>{
     if(!node)return;
     const distance=clamp(i-p,-1,1);
     if(painted.current.get(i)===distance)return;
     painted.current.set(i,distance);
     const g=sectionMotion(distance);
     node.style.setProperty('--section-title-scale',String(g.titleScale));
     node.style.setProperty('--section-title-opacity',String(g.titleOpacity));
     node.style.setProperty('--section-body-opacity',String(g.bodyOpacity));
     node.style.setProperty('--section-body-y',g.bodyY+'px');
   });
   const index=clamp(Math.round(p),0,ids.length-1);
   if(index!==windowRef.current){windowRef.current=index;setWindowIndex(index)}
   if(!program.current&&index!==last.current)publish(index);
 }
 function stop(){
   cancelAnimationFrame(motion.current);motion.current=0;program.current=false;
   if(root.current)root.current.style.scrollSnapType='';
 }
 function go(id,immediate=false){
   const el=root.current,index=ids.indexOf(id);if(!el||index<0)return;
   stop();
   const from=el.scrollTop,to=index*el.clientHeight;
   if(immediate||window.matchMedia('(prefers-reduced-motion: reduce)').matches||Math.abs(to-from)<2){
      el.scrollTop=to;scrollAnchor.current=el.scrollTop;paint();publish(index);return;
   }
   direction(to>from?'down':'up');
   program.current=true;el.style.scrollSnapType='none';
   // Preserve the current position even for a distant navigation jump.
   // Scale the travel duration moderately with distance.
   const duration=Math.min(740,340+Math.max(0,Math.abs(to-from)/Math.max(1,el.clientHeight)-1)*70);
   const startPos=el.scrollTop;let start;
   function tick(now){
     if(start===undefined)start=now;
     const t=clamp((now-start)/duration,0,1);
     el.scrollTop=startPos+(to-startPos)*(1-Math.pow(1-t,3));scrollAnchor.current=el.scrollTop;paint();
     if(t<1)motion.current=requestAnimationFrame(tick);
     else{motion.current=0;el.scrollTop=to;scrollAnchor.current=el.scrollTop;program.current=false;el.style.scrollSnapType='';paint();publish(index)}
   }
   motion.current=requestAnimationFrame(tick);
 }
 useLayoutEffect(()=>{
   const el=root.current;if(!el)return;
   const scroll=()=>{
     const y=el.scrollTop,delta=y-scrollAnchor.current;
     if(program.current){scrollAnchor.current=y}
     else if(Math.abs(delta)>=6){
       scrollAnchor.current=y;direction(delta>0?'down':'up');
     }
     if(!program.current&&!frame.current)frame.current=requestAnimationFrame(()=>{frame.current=0;paint()});
   };
   // Also reveal navigation when pulling down at the very top, where
   // the native scroller cannot emit a scroll event.
   let touchOrigin=null,revealed=false;
   const touchStart=e=>{const t=e.touches[0];touchOrigin=t?{x:t.clientX,y:t.clientY}:null;revealed=false};
   const touchMove=e=>{const t=e.touches[0];if(!t||!touchOrigin||revealed||el.scrollTop>1)return;
     const dy=t.clientY-touchOrigin.y,dx=t.clientX-touchOrigin.x;
     if(dy>18&&dy>Math.abs(dx)*1.4){revealed=true;direction('up')}
   };
   const topWheel=e=>{if(!e.ctrlKey&&el.scrollTop<=1&&e.deltaY<-6&&Math.abs(e.deltaY)>Math.abs(e.deltaX))direction('up')};
   const interrupt=()=>{if(program.current)stop()};
   let height=el.clientHeight;
   const resize=new ResizeObserver(()=>{if(el.clientHeight===height)return;height=el.clientHeight;const i=last.current<0?0:last.current;go(ids[i],true)});
   el.addEventListener('scroll',scroll,{passive:true});el.addEventListener('touchstart',interrupt,{passive:true});el.addEventListener('wheel',interrupt,{passive:true});el.addEventListener('pointerdown',interrupt);
   el.addEventListener('touchstart',touchStart,{passive:true});el.addEventListener('touchmove',touchMove,{passive:true});el.addEventListener('wheel',topWheel,{passive:true});
   resize.observe(el);
   return()=>{el.removeEventListener('touchstart',touchStart);el.removeEventListener('touchmove',touchMove);el.removeEventListener('wheel',topWheel);stop();cancelAnimationFrame(frame.current);clearTimeout(settleTimer.current);resize.disconnect();el.removeEventListener('scroll',scroll);el.removeEventListener('touchstart',interrupt);el.removeEventListener('wheel',interrupt);el.removeEventListener('pointerdown',interrupt)};
 },[]);
 const initialized=useRef(false);
 useLayoutEffect(()=>{go(request?.id||'all',!initialized.current);initialized.current=true},[request?.seq]);
 useLayoutEffect(()=>{const id=ids[last.current];if(id)callbacks.current.onArtwork?.(artworkFor(id))},[data]);
 const titles={all:'jump back in',top:'on repeat',recent:'recently played',artists:'your favourite artists',albums:'your albums',playlists:'your playlists',mixes:'your saved mixes',liked:'recently added',rediscover:'rediscover',explore:'explore'};
 const sub={all:'',top:'Your Spotify top tracks',recent:'',artists:'',albums:'Saved albums',playlists:'',mixes:'Saved mix and radio playlists',liked:'Your recently liked songs',rediscover:'Long-term favourites outside your current top tracks and recent listening',explore:'Search the Spotify catalogue'};
 const source={all:'recent',top:'top',recent:'recent',artists:'artists',albums:'albums',playlists:'playlists',mixes:'playlists',liked:'liked',rediscover:'longTerm'};
 return <div className="home-panels" ref={root} aria-label="Music home" tabIndex={0} onKeyDown={e=>{if(e.target!==root.current)return;const d={ArrowDown:1,PageDown:1,ArrowUp:-1,PageUp:-1}[e.key];if(d){e.preventDefault();onJump(ids[clamp(last.current+d,0,ids.length-1)])}}}>
 {HOME_SECTIONS.map(([id],i)=>{
  const list=groups[id],kind=source[id],empty=!list.length,near=Math.abs(i-windowIndex)<=1;
  const initialIndex=Math.max(0,list.slice(0,20).findIndex(t=>t.uri===sectionFocus.current[id]?.uri));
  return <section className={"home-panel"+(near?" home-panel-near":"")} key={id} ref={el=>{sections.current[i]=el}} aria-label={titles[id]}>
   <div className="home-heading"><h1>{titles[id]}</h1>{sub[id]&&<p>{sub[id]}</p>}</div>
   <div className="home-body">
    {id==='explore'?<div className="hub-discovery">
      {['indie','rock','metal','hip hop','jazz','classical','electronic','bollywood'].map(genre=><button key={genre} onClick={()=>onExplore('genre:'+genre)}><Search size={18} strokeWidth={1.4}/>{genre}</button>)}
      {artists.slice(0,4).map(t=><button key={t.uri} onClick={()=>onExplore('artist:'+t.name)}><Search size={18} strokeWidth={1.4}/>{t.name}</button>)}
    </div>:empty?<div className="home-empty"><p>{!allowed?'Connect Spotify to see your music.':loading[kind]?'Loading…':errors[kind]?'Could not load this collection.':id==='mixes'?'No saved mixes or radio playlists found.':id==='rediscover'?'No additional long-term favourites available.':'Nothing here yet.'}</p>{!allowed?<button onClick={onConnect}>{authenticated?'grant access':'connect Spotify'}</button>:errors[kind]?<button onClick={()=>onRetry(kind)}>retry</button>:null}</div> :near?<Rail items={list.slice(0,20)} label={titles[id]} round={id==='artists'} initialIndex={initialIndex} onActivate={onActivate} onFocus={t=>focusSection(id,t)}/>:<div className="wheel-scene home-wheel" aria-hidden="true"/>}
    {kind&&id!=='all'&&id!=='mixes'&&id!=='rediscover'&&<button className="home-view-all" onClick={()=>onOpen(kind)}>browse all <ChevronRight size={19}/></button>}
    {id==='mixes'&&<button className="home-view-all" onClick={()=>onOpen('playlists')}>browse playlists <ChevronRight size={19}/></button>}
   </div>
   {i<HOME_SECTIONS.length-1&&<button className="home-next" onClick={()=>onJump(ids[i+1])} aria-label={'Next: '+titles[ids[i+1]]}><span>{titles[ids[i+1]]}</span><ChevronRight size={15}/></button>}
  </section>
 })}
 </div>;
});

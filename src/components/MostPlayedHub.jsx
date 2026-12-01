import React,{useLayoutEffect,useRef} from 'react';
import {Play,Pause,Music2,ChevronRight} from 'lucide-react';

// Web port of Minimal PDF's PageScrubber.java: follow fractional scroll
// progress with time-based exponential damping; direct finger tracking
// while scrubbing, and fade out after inactivity.
export function dampedPosition(displayed,target,elapsed){
  const ms=Math.max(1,Math.min(40,elapsed));
  return displayed+(target-displayed)*(1-Math.exp(-ms/85));
}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
function Artwork({track,className=''}){
  return <div className={'album-art '+className}>{track?.image?<img src={track.image} alt="" loading="lazy" decoding="async"/>:<Music2 size={36} strokeWidth={1.3} aria-hidden="true"/>}</div>;
}
function RankedScroll({tracks,track,playing,connected,busy,onPlay}){
  const list=useRef(null),scrubber=useRef(null),thumb=useRef(null);
  useLayoutEffect(()=>{
    const viewport=list.current,rail=scrubber.current,pill=thumb.current;
    if(!viewport||!rail||!pill||!tracks.length)return;
    let raf=0,previous=0,displayed=0,target=0,fade=0,dragging=false;
    let max=0,visibleRank=0;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
    function paint(){
      const fraction=max?clamp(displayed/max,0,1):0;
      const travel=Math.max(0,rail.clientHeight-32);
      pill.style.transform='translate3d(0,'+(fraction*travel)+'px,0)';
      pill.textContent=String(visibleRank+1).padStart(2,'0');
      rail.setAttribute('aria-valuemax',String(Math.round(max)));
      rail.setAttribute('aria-valuenow',String(Math.round(target)));
      rail.setAttribute('aria-valuetext','Track '+(visibleRank+1)+' of '+tracks.length);
    }
    function show(){
      rail.dataset.visible='true';clearTimeout(fade);
      if(!dragging)fade=setTimeout(()=>{rail.dataset.visible='false'},1350);
    }
    function frame(now){
      raf=0;
      const dt=previous?now-previous:16.67;previous=now;
      displayed=reduced.matches?target:dampedPosition(displayed,target,dt);
      if(Math.abs(target-displayed)<.5)displayed=target;
      paint();
      if(displayed!==target)raf=requestAnimationFrame(frame);else previous=0;
    }
    function sync(reveal=true){
      max=Math.max(0,viewport.scrollHeight-viewport.clientHeight);
      target=clamp(viewport.scrollTop,0,max);
      const rows=viewport.querySelectorAll('[data-rank]');
      // Like the PDF reader's first visible page, the label changes as a row
      // leaves the viewport. The actual thumb follows fractional scroll pixels.
      let rank=0;
      for(let i=0;i<rows.length;i++){
        if(rows[i].offsetTop+rows[i].offsetHeight>target+2){rank=i;break}
        rank=i;
      }
      visibleRank=rank;
      rail.hidden=max<1;
      if(dragging||reduced.matches){displayed=target;paint()}
      else if(!raf)raf=requestAnimationFrame(frame);
      if(reveal)show();
    }
    function seek(e){
      const rect=rail.getBoundingClientRect();
      const fraction=clamp((e.clientY-rect.top-16)/Math.max(1,rect.height-32),0,1);
      viewport.scrollTop=fraction*max;sync();
    }
    const scroll=()=>sync();
    const down=e=>{if(e.pointerType==='mouse'&&e.button!==0)return;e.preventDefault();dragging=true;rail.setPointerCapture(e.pointerId);show();seek(e)};
    const move=e=>{if(dragging)seek(e)};
    const up=e=>{if(!dragging)return;dragging=false;show();if(rail.hasPointerCapture(e.pointerId))rail.releasePointerCapture(e.pointerId)};
    const key=e=>{
      const steps={ArrowUp:-70,ArrowDown:70,PageUp:-viewport.clientHeight,PageDown:viewport.clientHeight,Home:-max,End:max};
      if(!(e.key in steps))return;e.preventDefault();viewport.scrollTop=clamp(viewport.scrollTop+steps[e.key],0,max);sync();
    };
    viewport.addEventListener('scroll',scroll,{passive:true});
    rail.addEventListener('pointerdown',down);rail.addEventListener('pointermove',move);
    rail.addEventListener('pointerup',up);rail.addEventListener('pointercancel',up);rail.addEventListener('lostpointercapture',up);
    rail.addEventListener('keydown',key);rail.addEventListener('focus',show);
    const observer=new ResizeObserver(()=>sync(false));observer.observe(viewport);
    sync(false);displayed=target;paint();
    return()=>{clearTimeout(fade);cancelAnimationFrame(raf);observer.disconnect();viewport.removeEventListener('scroll',scroll);rail.removeEventListener('pointerdown',down);rail.removeEventListener('pointermove',move);rail.removeEventListener('pointerup',up);rail.removeEventListener('pointercancel',up);rail.removeEventListener('lostpointercapture',up);rail.removeEventListener('keydown',key);rail.removeEventListener('focus',show)};
  },[tracks]);
  return <div className="ranked-scroll-shell">
    <div className="ranked-scroll" ref={list} tabIndex={0} aria-label="Most played songs">
      {tracks.map((t,i)=><button className={'ranked-track '+(track?.uri===t.uri?'is-current':'')} data-rank={i} key={t.uri+'-'+i} disabled={!connected||busy} onClick={()=>onPlay(t,tracks)} aria-label={'Play rank '+(i+1)+': '+t.name}>
        <span className="rank-number">{String(i+1).padStart(2,'0')}</span><Artwork track={t}/><span className="rank-track-info"><strong>{t.name}</strong><small>{t.artist}</small></span><span className="rank-play">{track?.uri===t.uri&&playing?<span className="equalizer" aria-hidden="true"><i/><i/><i/></span>:<Play size={18} fill="currentColor"/>}</span>
      </button>)}
    </div>
    <div className="rank-scrubber" ref={scrubber} role="slider" tabIndex={0} aria-label="Scroll through ranked songs" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={0} aria-valuenow={0}><span className="scrubber-line"/><span className="scrubber-pill" ref={thumb}>01</span></div>
  </div>;
}
export default function MostPlayedHub({tracks,loading,error,track,playing,connected,allowed,authenticated,busy,onNavigate,onPlay,onConnect,onRetry,onToggle}){
  const featured=tracks[0];
  const backdrop=track?.image||featured?.image;
  return <section className="glass-hub" aria-label="Most played music">
    {backdrop&&<div className="glass-ambient" aria-hidden="true"><img src={backdrop} alt=""/></div>}
    <div className="glass-feature">
      <div className="glass-feature-art"><Artwork track={featured} className="featured-cover"/>{featured&&<span className="featured-rank">01</span>}</div>
      <div className="glass-feature-text"><p className="glass-kicker">your top track</p><h2>{featured?.name||'Your music'}</h2><p>{featured?.artist||'Your favourites, in one place.'}</p>
        {featured&&<button className="glass-play" disabled={!connected||busy} onClick={()=>track?.uri===featured.uri?onToggle():onPlay(featured,tracks)} aria-label={track?.uri===featured.uri&&playing?'Pause':'Play top track'}>{track?.uri===featured.uri&&playing?<Pause size={25} fill="currentColor"/>:<Play size={25} fill="currentColor"/>}</button>}
        {!allowed&&<button className="metro-action" onClick={onConnect}>{authenticated?'grant library access':'connect Spotify'}</button>}
      </div>
    </div>
    <div className="glass-list">
      <div className="glass-list-heading"><div><h2>most played</h2><p>your Spotify top tracks</p></div><button className="text-link" onClick={()=>onNavigate('top')}>all music <ChevronRight size={16}/></button></div>
      {tracks.length?<RankedScroll tracks={tracks} track={track} playing={playing} connected={connected} busy={busy} onPlay={onPlay}/>:<div className="glass-empty"><p>{loading?'Loading your music…':error?'Your top tracks could not be loaded.':allowed?'No top tracks available yet.':'Connect Spotify to see your top tracks.'}</p>{error&&<button className="text-link" onClick={onRetry}>retry</button>}</div>}
    </div>
  </section>;
}

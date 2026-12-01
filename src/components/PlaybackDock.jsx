import React,{useRef} from 'react';
import {Play,Pause,SkipBack,SkipForward,Shuffle,Repeat,Repeat1,Heart,Maximize2,Music2} from 'lucide-react';

export function formatTime(ms=0){
  const seconds=Math.max(0,Math.floor((Number(ms)||0)/1000));
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}

// UI-only media primitives: the Spotify SDK remains the playback provider.
// Native range semantics provide keyboard, touch and screen-reader support.
export function ControlButton({icon:Icon,label,onClick,disabled,pressed,primary=false}){
  return <button type="button" className={'key media-button'+(primary?' orange':'')+(pressed?' selected':'')} title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}><Icon size={primary?24:21} aria-hidden="true"/></button>;
}
const RANGE_KEYS=new Set(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown']);
export function MediaRange({label,max,value,disabled,onChange,onCommit,onGesture=()=>{},onCancel=()=>{},step=1,valueText}){
  const inputRef=useRef(null), gesture=useRef(null);
  const limit=Math.max(1,Number(max)||1), current=Math.max(0,Math.min(limit,Number(value)||0));
  const commit=el=>{
    if(!gesture.current)return;
    gesture.current=null;onGesture(false);onCommit(Number(el.value));
  };
  return <input ref={inputRef} type="range" className="media-range" min={0} max={limit} step={step} value={current} aria-label={label} aria-valuetext={valueText} disabled={disabled} style={{'--range-progress':(current/limit*100)+'%'}}
    onPointerDown={e=>{if(e.button!==0)return;gesture.current='pointer';onGesture(true);try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}}}
    onPointerUp={e=>commit(e.currentTarget)}
    onPointerCancel={()=>{if(gesture.current==='pointer'){gesture.current=null;onGesture(false);onCancel()}}}
    onLostPointerCapture={()=>{if(gesture.current==='pointer'&&inputRef.current)commit(inputRef.current)}}
    onKeyDown={e=>{if(RANGE_KEYS.has(e.key)&&!gesture.current){gesture.current='key';onGesture(true)}}}
    onKeyUp={e=>{if(RANGE_KEYS.has(e.key)&&gesture.current==='key')commit(e.currentTarget)}}
    onBlur={e=>{if(gesture.current==='key')commit(e.currentTarget)}}
    onChange={e=>{const n=Number(e.currentTarget.value);onChange(n);if(!gesture.current)onCommit(n)}}/>;
}
export function PlaybackDock({track,state,position,setPosition,setDragging,busy,allowed,liked,saving,onLike,send,onStart,canStart=false,immersive=false,onExpand,concealed=false,pendingTrack=null}){
  const enabled=state.connected&&!busy;
  const duration=track?.duration||0;
  const displayTrack=pendingTrack||track;
  const canExpand=!immersive&&!!onExpand;
  const repeat=state.repeat||'off';
  const button=(Icon,label,action,value,pressed,primary=false)=><ControlButton icon={Icon} label={label} disabled={!enabled} pressed={pressed} primary={primary} onClick={()=>send(action,value)}/>;
  return <div className={"player-dock"+(immersive?" immersive-dock":"")} role="region" aria-label="Music playback controls" aria-busy={busy} inert={concealed||undefined} aria-hidden={concealed||undefined} style={concealed?{visibility:"hidden"}:undefined}>
    <span className="sr-only" role="status">{busy?'Updating playback controls':''}</span>
    <section className="module playback">
      <div className="dock-now">
        {canExpand?<button type="button" className="dock-track" onClick={onExpand} aria-label={'Open now playing: '+(displayTrack?.name||'Nothing playing')}>
          <span className="dock-thumb">{displayTrack?.image?<img src={displayTrack.image} alt="" draggable={false}/>:<Music2 size={19}/>}</span>
          <span className="dock-track-copy"><small>now playing</small><strong>{displayTrack?.name||'Nothing playing'}</strong>{displayTrack?.artist&&<span>{displayTrack.artist}</span>}</span>
          <Maximize2 className="dock-open-icon" size={16} aria-hidden="true"/>
        </button>:<div className="dock-track">
          {!immersive&&<span className="dock-thumb">{displayTrack?.image?<img src={displayTrack.image} alt="" draggable={false}/>:<Music2 size={19}/>}</span>}
          <span className="dock-track-copy"><small>{pendingTrack?'starting playback':'now playing'}</small><strong>{displayTrack?.name||'Nothing playing'}</strong>{displayTrack?.artist&&<span>{displayTrack.artist}</span>}</span>
        </div>}
      </div>
      <div className="seek"><span className="seek-time">{track?formatTime(position):""}</span>
        <MediaRange label="Playback position" max={duration} value={position} disabled={!state.connected||!duration||busy} onChange={setPosition} onGesture={setDragging} onCommit={async n=>{setPosition(n);if(!await send('seek',n))setPosition(state.position||0)}} onCancel={()=>setPosition(state.position||0)} valueText={formatTime(position)+' of '+formatTime(duration)}/>
        <span className="seek-time">{track?formatTime(duration):""}</span>
      </div>
      <div className="transport transport-revamp">
        {button(Shuffle,state.shuffle?'Turn shuffle off':'Turn shuffle on','shuffle',!state.shuffle,!!state.shuffle)}
        {button(SkipBack,'Previous track','previous')}
        <ControlButton icon={state.playing?Pause:Play} label={state.playing?'Pause':'Play'} disabled={!enabled||(!track&&!canStart)} primary onClick={()=>track?send('toggle'):onStart?.()}/>
        {button(SkipForward,'Next track','next')}
        {button(repeat==='track'?Repeat1:Repeat,'Repeat: '+(repeat==='context'?'all tracks':repeat==='track'?'one track':'off'),'repeat',repeat==='off'?'context':repeat==='context'?'track':'off',repeat!=='off')}
      </div>
    </section>

  </div>;
}

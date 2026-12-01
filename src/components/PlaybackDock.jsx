import React,{useRef} from 'react';
import {Play,Pause,SkipBack,SkipForward,Shuffle,Repeat,Repeat1,Volume2,VolumeX,Disc3,Heart} from 'lucide-react';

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
export function PlaybackDock({track,state,position,setPosition,setDragging,volume,setVolume,busy,allowed,liked,saving,onLike,send}){
  const committedVolume=useRef(volume),lastAudible=useRef(volume||50);
  const enabled=state.connected&&!busy;
  const duration=track?.duration||0;
  const repeat=state.repeat||'off';
  async function commitVolume(n){
    setVolume(n);
    if(await send('volume',n)){committedVolume.current=n;if(n>0)lastAudible.current=n}
    else setVolume(committedVolume.current);
  }
  const button=(Icon,label,action,value,pressed,primary=false)=><ControlButton icon={Icon} label={label} disabled={!enabled} pressed={pressed} primary={primary} onClick={()=>send(action,value)}/>;
  return <div className="player-dock" role="region" aria-label="Music playback controls" aria-busy={busy}>
    <span className="sr-only" role="status">{busy?'Updating playback controls':''}</span>
    <section className="module playback">
      <div className="now">
        <div className="thumb large">{track?.image?<img src={track.image} alt="Album artwork"/>:<Disc3 size={30} aria-hidden="true"/>}</div>
        <div className="track-text"><div className="small-heading">Now playing</div><h1>{track?<a href={track.url||'https://open.spotify.com/track/'+track.uri.split(':').pop()} target="_blank" rel="noreferrer">{track.name}</a>:'No track loaded'}</h1><p>{track?.artist||'Connect your Spotify player'}</p></div>
        <button type="button" className="favorite" onClick={()=>onLike(track)} disabled={!track||!allowed||saving} aria-label={liked?'Remove from liked songs':'Add to liked songs'} aria-pressed={!!liked}><Heart fill={liked?'currentColor':'none'} aria-hidden="true"/></button>
      </div>
      <div className="seek"><span>{formatTime(position)}</span>
        <MediaRange label="Playback position" max={duration} value={position} disabled={!state.connected||!duration} onChange={setPosition} onGesture={setDragging} onCommit={async n=>{setPosition(n);if(!await send('seek',n))setPosition(state.position||0)}} onCancel={()=>setPosition(state.position||0)} valueText={formatTime(position)+' of '+formatTime(duration)}/>
        <span>{formatTime(duration)}</span>
      </div>
      <div className="transport">
        {button(Shuffle,state.shuffle?'Turn shuffle off':'Turn shuffle on','shuffle',!state.shuffle,!!state.shuffle)}
        {button(SkipBack,'Previous track','previous')}
        {button(state.playing?Pause:Play,state.playing?'Pause':'Play','toggle',undefined,undefined,true)}
        {button(SkipForward,'Next track','next')}
        {button(repeat==='track'?Repeat1:Repeat,'Repeat: '+(repeat==='context'?'all tracks':repeat==='track'?'one track':'off'),'repeat',repeat==='off'?'context':repeat==='context'?'track':'off',repeat!=='off')}
      </div>
    </section>
    <section className="module controls" aria-label="Volume">
      <span>Volume</span><ControlButton icon={volume===0?VolumeX:Volume2} label={volume===0?'Unmute':'Mute'} disabled={!enabled} pressed={volume===0} onClick={()=>commitVolume(volume===0?lastAudible.current:0)}/>
      <MediaRange label="Volume" max={100} value={volume} disabled={!state.connected} onChange={setVolume} onCommit={commitVolume} onCancel={()=>setVolume(committedVolume.current)} valueText={volume+' percent'}/><b>{volume}%</b>
    </section>
  </div>;
}

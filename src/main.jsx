import React,{useState,useEffect,useLayoutEffect,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {Play,Shuffle,Library,Search,Heart,Plus,Radio,ExternalLink,ChevronRight,Music2} from 'lucide-react';
import './style.css';
import {PlaybackDock} from './components/PlaybackDock.jsx';
import {animatePanorama} from './motion.js';
import {api,login,logout,activateAudio,subscribe,reconcile} from './spotify.js';
const initial={connected:false,status:'initializing Spotify',track:null,queue:[],position:0,playing:false};
function Cassette({track,playing,position}){
return <section className={'tape-stage '+(playing?'running':'')} aria-label="Cassette player">
  <div className="poster-grid" aria-hidden="true"/>
  <div className="poster-top"><span>PM / 001</span><span>ANALOG SERIES · SIDE A</span></div>
  <div className="poster-word" aria-hidden="true">ON<br/>REPEAT.</div>
  <svg className="poster-scribble" viewBox="0 0 400 300" aria-hidden="true"><path d="M10 220 Q90 50 195 95 T365 205 M30 230 C125 130 315 18 370 89 M270 20 l42 36 -62 12" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/></svg>
  <div className="tape-shell">
    <div className="tape-label"><div className="tape-label-top"><b>PLAY<br/>ME.</b><span>HIGH BIAS<br/>TYPE II / 60</span></div><div className="tape-window"><div className="spool"><i/></div><div className="tape-strip"/><div className="spool"><i/></div></div><div className="tape-label-bottom"><span>{track?.name||'NO TRACK LOADED'}</span><b>A</b></div></div>
    <div className="tape-bottom"><i/><span>STEREO / SIDE A</span><i/></div>
    <span className="tape-screw tl"/><span className="tape-screw tr"/><span className="tape-screw bl"/><span className="tape-screw br"/>
  </div>
  <div className="tape-sticker" aria-hidden="true">PLAY<br/>IT LOUD<span>✳</span></div>
  <div className="poster-bottom"><span><i className={'led '+(playing?'lit':'')}/> {playing?'ON AIR':'STANDBY'}</span><span className="digits">{String(Math.floor(position/1000)).padStart(4,'0')}</span></div>
</section>}
const NAV=[['all','ALL'],['top','Music'],['playlists','Playlists'],['albums','Albums'],['artists','Artists'],['liked','Liked'],['recent','Recent'],['search','Search'],['player','Playing'],['settings','Settings']];
const librarySections=new Set(['top','playlists','albums','artists','liked','recent']);
function App(){
const [state,setState]=useState(initial),[error,setError]=useState(''),[q,setQ]=useState(''),[results,setResults]=useState([]),[loading,setLoading]=useState(false),[page,setPage]=useState('all'),[art,setArt]=useState(null),[volume,setVolume]=useState(50),[saved,setSaved]=useState(()=>{try{return JSON.parse(sessionStorage.getItem('play-me-library')||'[]')}catch{return []}}),[pos,setPos]=useState(0),[dragging,setDragging]=useState(false),[busy,setBusy]=useState(false);
const menuRef=useRef(null),gesture=useRef(null),suppressClick=useRef(0),searchRef=useRef(0),libRef=useRef(0),commandLock=useRef(false),likeLocks=useRef(new Set());
const [section,setSection]=useState('liked'),[collection,setCollection]=useState(null),[items,setItems]=useState([]),[more,setMore]=useState(false),[offset,setOffset]=useState(0),[libLoading,setLibLoading]=useState(false),[likes,setLikes]=useState({}),[libError,setLibError]=useState('');
const [saving,setSaving]=useState({});
const auth=state.authenticated,allowed=state.libraryAccess;
const activeNav=page==='library'?(section==='playlist'?'playlists':section==='album'?'albums':section):page;
function navigate(id){if(librarySections.has(id)){if(page!=='library'||activeNav!==id)changeSection(id);setPage('library')}else setPage(id)}
const navigationMotion=useRef(null);
useLayoutEffect(()=>{
 const menu=menuRef.current,current=menu?.querySelector('[aria-current="page"]');if(!current||!menu)return;
 const align=(instant=false)=>{navigationMotion.current?.();navigationMotion.current=animatePanorama(menu,current,instant?0:620)};
 align();
 let width=menu.clientWidth;
 const observer=new ResizeObserver(()=>{if(menu.clientWidth!==width){width=menu.clientWidth;align(true)}});
 observer.observe(menu);
 let disposed=false;
 // Only re-align for a real font load; an already-resolved fonts.ready
 // promise must not cancel every new navigation transition.
 if(document.fonts?.status==='loading')document.fonts.ready.then(()=>{if(!disposed)align()});
 return()=>{disposed=true;observer.disconnect();navigationMotion.current?.()};
},[activeNav]);
function swipeStart(e){
 if(e.pointerType==='mouse'&&e.button!==0)return;
 navigationMotion.current?.();
 gesture.current={x:e.clientX,y:e.clientY,id:e.pointerId,scroll:menuRef.current.scrollLeft,dragging:false};
}
function swipeMove(e){
 const g=gesture.current,menu=menuRef.current;if(!g||g.id!==e.pointerId||!menu)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(!g.dragging&&Math.abs(dx)>8&&Math.abs(dx)>Math.abs(dy)*1.35){g.dragging=true;try{menu.setPointerCapture(e.pointerId)}catch{}}
 if(g.dragging)menu.scrollLeft=g.scroll-dx;
}
function settleNavigation(){
 const menu=menuRef.current,current=menu?.querySelector('[aria-current="page"]');
 if(menu&&current){navigationMotion.current?.();navigationMotion.current=animatePanorama(menu,current,620)}
}
function swipeEnd(e){
 const g=gesture.current;gesture.current=null;if(!g||g.id!==e.pointerId)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(g.dragging){suppressClick.current=Date.now()+350;const index=NAV.findIndex(([id])=>id===activeNav);const next=Math.abs(dx)>=35&&Math.abs(dx)>Math.abs(dy)*1.35?Math.max(0,Math.min(NAV.length-1,index+(dx<0?1:-1))):index;if(next===index)settleNavigation();else navigate(NAV[next][0])}
 else settleNavigation();
}

async function loadLibrary(kind=section,entry=collection,start=0){
 if(!allowed)return;
 const id=++libRef.current;setLibLoading(true);setLibError('');
 try{const query=new URLSearchParams({kind,offset:String(start),...(entry?{id:entry.uri.split(':').pop()}:{})});const d=await api('library?'+query);if(id!==libRef.current)return;setItems(prev=>start?[...prev,...d.items]:d.items);setMore(d.more);setOffset(d.nextOffset);if(kind==='liked')setLikes(prev=>({...prev,...Object.fromEntries(d.items.map(t=>[t.uri,true]))}));}
 catch(e){if(id===libRef.current){setLibError(e.message);setMore(false);}}
 finally{if(id===libRef.current)setLibLoading(false)}
}
function changeSection(kind,entry=null){libRef.current++;setSection(kind);setCollection(entry);setItems([]);setMore(false);setOffset(0)}
useEffect(()=>{if(page==='library'&&allowed)loadLibrary(section,collection,0);else libRef.current++;return()=>{libRef.current++}},[page,section,collection?.uri,allowed]);
const heartUris=[...new Set([state.track?.uri,...(page==='search'?results:page==='library'?items:[]).map(t=>t.uri)].filter(u=>u?.startsWith('spotify:track:')))].slice(0,40).join(',');
useEffect(()=>{if(!allowed||!heartUris)return;let alive=true;api('contains',{body:JSON.stringify({uris:heartUris.split(',')})}).then(d=>{if(alive)setLikes(old=>({...old,...Object.fromEntries(Object.entries(d).filter(([u])=>!likeLocks.current.has(u)))}))}).catch(()=>{});return()=>{alive=false}},[allowed,heartUris]);

async function refresh(){try{setState(await api('status'))}catch{setState({...initial,status:'Spotify unavailable'})}}
useEffect(()=>{const unsub=subscribe(setState);refresh();const t=setInterval(()=>{if(!commandLock.current)reconcile()},12000);return()=>{unsub();clearInterval(t)}},[]);

useEffect(()=>{if(!dragging)setPos(state.position||0)},[state.position,state.track?.uri]);
useEffect(()=>{if(!state.playing||dragging)return;let i=setInterval(()=>setPos(p=>Math.min(state.track?.duration||Infinity,p+250)),250);return()=>clearInterval(i)},[state.playing,dragging,state.track?.duration]);
useEffect(()=>{let alive=true;setArt(null);if(state.track?.uri)api('artwork?uri='+encodeURIComponent(state.track.uri)).then(d=>{if(alive)setArt(d)}).catch(()=>{});return()=>{alive=false}},[state.track?.uri]);
const track=state.track?{...art,...state.track,image:art?.image||state.track.image,duration:state.track.duration||art?.duration||0}:null;
async function send(action,value){if(!state.connected){setError('Sign in and wait for the browser player to connect.');return false}if(commandLock.current)return false;commandLock.current=true;setBusy(true);setError('');try{if(['play','play-list','context','toggle','transfer'].includes(action))await activateAudio();await api('command',{body:JSON.stringify({action,value})});return true}catch(e){setError(e.message);return false}finally{commandLock.current=false;setBusy(false)}}
function playRow(t,list){
 if(collection&&page==='library'&&['playlist','album'].includes(section))return send('context',{uri:collection.uri,offset:t.uri});
 const tracks=list.filter(x=>x.uri?.startsWith('spotify:track:'));const i=tracks.findIndex(x=>x.uri===t.uri);
 if(i<0)return send('play',t.uri);
 const start=Math.max(0,i-50),chunk=tracks.slice(start,start+100);
 return send('play-list',{uris:chunk.map(x=>x.uri),position:i-start});
}
function playCollection(shuffle=false){if(!items.length&&!collection)return;let run;
 if(collection)run=send('context',{uri:collection.uri});
 else{const tracks=items.filter(t=>t.uri?.startsWith('spotify:track:')).slice(0,100);if(!tracks.length)return;const position=shuffle?Math.floor(Math.random()*tracks.length):0;run=send('play-list',{uris:tracks.map(t=>t.uri),position})}
 if(shuffle)run.then(ok=>{if(ok)send('shuffle',true)});
}

async function runSearch(query){if(query.trim().length<2)return;const id=++searchRef.current;setLoading(true);setPage('search');setError('');try{let d=await api('search?q='+encodeURIComponent(query.trim()));if(id===searchRef.current)setResults(d.tracks)}catch(e){if(id===searchRef.current)setError(e.message)}finally{if(id===searchRef.current)setLoading(false)}}
function search(e){e.preventDefault();runSearch(q)}
function searchArtist(name){runSearch('artist:'+name)}
async function save(t){if(!t||likeLocks.current.has(t.uri))return;if(!allowed){setError('Reconnect Spotify to grant library permissions.');return}likeLocks.current.add(t.uri);setSaving(p=>({...p,[t.uri]:true}));try{const known=likes[t.uri]===undefined?await api('contains',{body:JSON.stringify({uris:[t.uri]})}):likes;const next=!known[t.uri];await api('save',{body:JSON.stringify({uri:t.uri,saved:next})});setLikes(p=>({...p,[t.uri]:next}));if(page==='library'&&section==='liked'&&!next)setItems(p=>p.filter(x=>x.uri!==t.uri));}catch(e){setError(e.message)}finally{likeLocks.current.delete(t.uri);setSaving(p=>({...p,[t.uri]:false}))}}
const rows=(list)=>list.length?list.map((t,i)=><div className="track-row" key={t.uri+'-'+i}><div className="thumb">{t.image?<img src={t.image} alt=""/>:<Music2 size={17}/>}</div><div className="track-text"><strong><a href={t.url||"https://open.spotify.com/track/"+t.uri.split(":").pop()} target="_blank" rel="noreferrer">{t.name}</a></strong><small>{t.artist}</small></div><button title="Play track" aria-label={'Play '+t.name} disabled={!state.connected||busy} onClick={()=>list===state.queue?send('play',t.uri):playRow(t,list)}><Play size={16}/></button><button title="Add to queue" aria-label={'Queue '+t.name} disabled={!state.connected||busy} onClick={()=>send('queue',t.uri)}><Plus size={17}/></button><button title="Toggle Spotify liked song" aria-label={'Toggle like for '+t.name} disabled={!allowed||saving[t.uri]} onClick={()=>save(t)}><Heart size={17} fill={likes[t.uri]?'currentColor':'none'}/></button></div>):<p className="empty">Nothing loaded.</p>;
const groups=section==='playlists'||section==='albums'||section==='artists';
const collectionRows=items.map(t=><div className="track-row collection-row" key={t.uri}><div className="thumb">{t.image?<img src={t.image} alt=""/>:<Library size={17}/>}</div><button className="collection-title" onClick={()=>{if(section==='artists'){setQ('artist:'+t.name);searchArtist(t.name)}else changeSection(section==='playlists'?'playlist':'album',t)}}><strong>{t.name}</strong><small>{t.artist}</small></button>{section==='artists'?<button onClick={()=>{setQ('artist:'+t.name);searchArtist(t.name)}} aria-label={'Search '+t.name}><Search size={18}/></button>:<button disabled={!state.connected||busy} onClick={()=>send('context',{uri:t.uri})} aria-label={'Play '+t.name}><Play size={18}/></button>}<a href={t.url} target="_blank" rel="noreferrer" aria-label="Open in Spotify"><ExternalLink size={16}/></a></div>);
return <div className="app"><header><button className="brand" onClick={()=>navigate("all")} aria-label="Play Me home"><span>PLAY ME<span className="brand-dot">.</span></span><small>PERSONAL MUSIC SYSTEM / 01</small></button><form onSubmit={search} className="search"><Search size={18}/><input aria-label="Search Spotify" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search music, artists, tracks"/><button type="submit">GO</button></form><div className="connection"><i className={'led '+(state.connected?'lit':'')}/><span>{state.connected?'SPOTIFY LINKED':state.status.toUpperCase()}</span>{!state.authenticated&&<button className="spotify-login" onClick={()=>login().catch(e=>setError(e.message))}>CONNECT</button>}</div></header><nav className="panorama" ref={menuRef} aria-label="Main navigation" onPointerDown={swipeStart} onPointerMove={swipeMove} onPointerUp={swipeEnd} onPointerCancel={()=>{gesture.current=null;settleNavigation()}} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();const i=NAV.findIndex(([id])=>id===activeNav);navigate(NAV[Math.max(0,Math.min(NAV.length-1,i+(e.key==='ArrowRight'?1:-1)))][0])}}}>{NAV.map(([id,label])=><button key={id} className={'panorama-item '+(activeNav===id?'active':'')} aria-current={activeNav===id?'page':undefined} onClick={()=>{if(Date.now()>suppressClick.current)navigate(id)}}>{label}</button>)}<span className="panorama-tail" aria-hidden="true"/></nav><div className="layout"><main key={activeNav} className="section-enter">
{error&&<div role="alert" className="notice">{error}<button onClick={()=>setError('')}>×</button></div>}
{(page==='player'||page==='all')?<>{!state.authenticated&&<div className="notice"><span>Connect your Spotify Premium account to play full tracks here.</span><button className="spotify-login" onClick={()=>login().catch(e=>setError(e.message))}>LOG IN</button></div>}<Cassette track={track} playing={state.playing} position={pos}/>{page==='all'&&<div className="home-links" aria-label="Browse your music">{[['top','Your rotation'],['playlists','Playlists'],['liked','Liked songs'],['recent','Recently played']].map(([id,label])=><button key={id} onClick={()=>navigate(id)}>{label}<ChevronRight size={18}/></button>)}</div>}</>:<section className="module content"><div className="small-heading">{page==='search'?'SPOTIFY / SEARCH':page==='library'?'YOUR SPOTIFY LIBRARY':'ACCOUNT / CONNECTION'}</div>{page==='search'?loading?<p>Searching catalogue…</p>:rows(results):page==='library'?<>{!allowed?<div className="notice"><span>Authorize library access to sync your Spotify account.</span><button className="spotify-login" onClick={()=>login().catch(e=>setError(e.message))}>RECONNECT</button></div>:<><div className="library-tabs">{section==='top'&&<span className="library-label">Your top tracks</span>}{section==='artists'&&<span className="library-label">Your top artists</span>}</div>{collection&&<div className="library-context"><button onClick={()=>changeSection(section==='playlist'?'playlists':'albums')}>← Back</button><strong>{collection.name}</strong></div>}{section==='top'&&<p className="empty">Your personalized top tracks from Spotify, not new-track recommendations.</p>}{!groups&&<div className="library-actions"><button className="link-button" disabled={!state.connected||busy||(!items.length&&!collection)} onClick={()=>playCollection(false)}><Play size={17}/> Play {collection?'collection':'loaded tracks'}</button><button className="link-button" disabled={!state.connected||busy||(!items.length&&!collection)} onClick={()=>playCollection(true)}><Shuffle size={17}/> Shuffle {collection?'collection':'loaded tracks'}</button></div>}<button className="library-refresh" disabled={libLoading} onClick={()=>loadLibrary(section,collection,0)}>Refresh Spotify library</button>{libError&&<p role="alert">{libError}{collection&&' — You can still open this collection in Spotify if access is restricted.'}</p>}{groups?collectionRows:rows(items)}{libLoading&&<p>Loading Spotify library…</p>}{more&&!libLoading&&<button className="link-button" onClick={()=>loadLibrary(section,collection,offset)}>Load more</button>}</>}</>:<><p>Stream Spotify Premium directly in this browser. Your account is authorized securely on Spotify.</p><p>Status: {state.status}</p>{state.authenticated&&!allowed&&<button className="link-button" onClick={()=>login().catch(e=>setError(e.message))}>Grant Spotify library access</button>}{state.authenticated?<><button className="link-button" disabled={!state.connected||busy} onClick={()=>send("transfer")}>Play on this browser</button><button className="link-button" onClick={()=>{logout();setResults([]);setSaved([]);setLikes({});setItems([]);setArt(null);refresh()}}>Disconnect Spotify</button></>:<button className="link-button" onClick={()=>login().catch(e=>setError(e.message))}>Connect Spotify</button>}<a className="link-button" href="https://open.spotify.com/" target="_blank" rel="noreferrer">Open Spotify <ExternalLink size={16}/></a><button className="link-button" onClick={refresh}>Refresh status</button></>}</section>}
</main><aside className="queue module"><div className="small-heading">02 / CONTINUOUS PLAY</div><h2>up next<span>.</span> <small>{String(state.queue.length).padStart(2,"0")}</small></h2>{rows(state.queue)}<div className="queue-note"><Radio size={18}/> Audio streamed by Spotify Web Playback SDK.</div></aside></div><PlaybackDock track={track} state={state} position={pos} setPosition={setPos} setDragging={setDragging} volume={volume} setVolume={setVolume} busy={busy} allowed={allowed} liked={!!likes[track?.uri]} saving={!!saving[track?.uri]} onLike={save} send={send}/></div>}
createRoot(document.getElementById('root')).render(<App/>);

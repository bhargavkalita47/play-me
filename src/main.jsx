import React,{useState,useEffect,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {Play,Pause,Shuffle,Search,Heart,Plus,ExternalLink,ChevronRight,Music2} from 'lucide-react';
import './style.css';
import {PlaybackDock} from './components/PlaybackDock.jsx';
import LoopingPanorama from './components/LoopingPanorama.jsx';
import {MediaWheel} from './components/MediaWheel.jsx';
import {api,login,logout,activateAudio,subscribe,reconcile} from './spotify.js';
const initial={connected:false,status:'initializing Spotify',track:null,queue:[],position:0,playing:false};
function Artwork({track,className=''}) {
 return <div className={'album-art '+className}>{track?.image?<img src={track.image} alt={track.name+' artwork'}/>:<Music2 size={56} strokeWidth={1.25} aria-hidden="true"/>}</div>
}
function NowPlaying({track,state,navigate}){
 return <section className="now-screen">
   <Artwork track={track} className="now-cover"/>
   <div className="now-detail"><p className="eyebrow">{state.playing?'now playing':'paused'}</p><h1>{track?.name||'Nothing playing'}</h1><p className="artist-name">{track?.artist||'Choose a song from your collection.'}</p>{track?.album&&<p className="album-name">{track.album}</p>}<button className="text-link" onClick={()=>navigate('top')}>browse music <ChevronRight size={18}/></button></div>
 </section>
}
const NAV=[['all','all'],['top','music'],['artists','artists'],['albums','albums'],['playlists','playlists'],['liked','liked'],['recent','history'],['player','playing'],['queue','queue'],['search','search'],['settings','settings']];
const librarySections=new Set(['top','playlists','albums','artists','liked','recent']);
function App(){
const [state,setState]=useState(initial),[error,setError]=useState(''),[q,setQ]=useState(''),[results,setResults]=useState([]),[loading,setLoading]=useState(false),[page,setPage]=useState('all'),[art,setArt]=useState(null),[volume,setVolume]=useState(50),[saved,setSaved]=useState(()=>{try{return JSON.parse(sessionStorage.getItem('play-me-library')||'[]')}catch{return []}}),[pos,setPos]=useState(0),[dragging,setDragging]=useState(false),[busy,setBusy]=useState(false);
const searchRef=useRef(0),libRef=useRef(0),commandLock=useRef(false),likeLocks=useRef(new Set());
const [section,setSection]=useState('liked'),[collection,setCollection]=useState(null),[items,setItems]=useState([]),[more,setMore]=useState(false),[offset,setOffset]=useState(0),[libLoading,setLibLoading]=useState(false),[likes,setLikes]=useState({}),[libError,setLibError]=useState('');
const [saving,setSaving]=useState({});
const [focusArt,setFocusArt]=useState(null);
const [topTracks,setTopTracks]=useState([]),[topLoading,setTopLoading]=useState(false),[topError,setTopError]=useState(false),[topRefresh,setTopRefresh]=useState(0);
const auth=state.authenticated,allowed=state.libraryAccess;
useEffect(()=>{
 if(!allowed){setTopTracks([]);setTopLoading(false);setTopError(false);return}
 if(page!=='all')return;
 let alive=true;setTopLoading(true);setTopError(false);
 api('library?kind=top&offset=0').then(d=>{if(alive)setTopTracks(d.items||[])}).catch(()=>{if(alive)setTopError(true)}).finally(()=>{if(alive)setTopLoading(false)});
 return()=>{alive=false};
},[allowed,page,topRefresh]);
const activeNav=page==='library'?(section==='playlist'?'playlists':section==='album'?'albums':section):page;
function navigate(id){if(librarySections.has(id)){if(page!=='library'||activeNav!==id)changeSection(id);setPage('library')}else setPage(id)}
async function loadLibrary(kind=section,entry=collection,start=0){
 if(!allowed)return;
 const id=++libRef.current;setLibLoading(true);setLibError('');
 try{const query=new URLSearchParams({kind,offset:String(start),...(entry?{id:entry.uri.split(':').pop()}:{})});const d=await api('library?'+query);if(id!==libRef.current)return;setItems(prev=>start?[...prev,...d.items]:d.items);setMore(d.more);setOffset(d.nextOffset);if(kind==='liked')setLikes(prev=>({...prev,...Object.fromEntries(d.items.map(t=>[t.uri,true]))}));}
 catch(e){if(id===libRef.current){setLibError(e.message);setMore(false);}}
 finally{if(id===libRef.current)setLibLoading(false)}
}
function changeSection(kind,entry=null){libRef.current++;setSection(kind);setCollection(entry);setItems([]);setMore(false);setOffset(0)}
useEffect(()=>{if(page==='library'&&allowed)loadLibrary(section,collection,0);else libRef.current++;return()=>{libRef.current++}},[page,section,collection?.uri,allowed]);
const heartUris=[...new Set([state.track?.uri,...(page==='all'?topTracks:page==='queue'?state.queue:page==='search'?results:page==='library'?items:[]).map(t=>t.uri)].filter(u=>u?.startsWith('spotify:track:')))].slice(0,40).join(',');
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
const groups=page==='library'&&['playlists','albums','artists'].includes(section);
const wheelItems=page==='all'?topTracks:page==='search'?results:page==='queue'?state.queue:page==='library'?items:[];
const wheelKey=activeNav+(collection&&page==='library'?':'+collection.uri:'');
const focusedImage=focusArt?.key===wheelKey?focusArt.image:null;
const ambient=page==='player'?track?.image:focusedImage||wheelItems[0]?.image||track?.image;
function activateItem(t){
 if(!t)return;
 if(groups){
   if(section==='artists'){setQ('artist:'+t.name);searchArtist(t.name)}
   else changeSection(section==='playlists'?'playlist':'album',t);
 }else if(page==='queue'){send('play',t.uri)}
 else if(t.uri===track?.uri){send('toggle')}
 else playRow(t,wheelItems);
}
function itemActions(t){
 if(groups)return <><button className="wheel-control" onClick={()=>activateItem(t)}>{section==='artists'?'browse artist':'open '+(section==='albums'?'album':'playlist')}<ChevronRight size={18}/></button>{section!=='artists'&&<button className="wheel-control" disabled={!state.connected||busy} onClick={()=>send('context',{uri:t.uri})}><Play size={19}/> play</button>}{t.url&&<a className="wheel-control" href={t.url} target="_blank" rel="noreferrer" aria-label="Open in Spotify"><ExternalLink size={18}/></a>}</>;
 return <><button className="wheel-control" disabled={!state.connected||busy} onClick={()=>activateItem(t)} aria-label={t.uri===track?.uri&&state.playing?'Pause':'Play'}>{t.uri===track?.uri&&state.playing?<Pause size={20} fill="currentColor"/>:<Play size={20} fill="currentColor"/>} {t.uri===track?.uri&&state.playing?'pause':'play'}</button><button className="wheel-control" disabled={!state.connected||busy} onClick={()=>send('queue',t.uri)} aria-label="Add to queue"><Plus size={21}/></button><button className="wheel-control" disabled={!allowed||saving[t.uri]} onClick={()=>save(t)} aria-label={likes[t.uri]?'Remove from liked songs':'Like song'}><Heart size={20} fill={likes[t.uri]?'currentColor':'none'}/></button>{t.url&&<a className="wheel-control" href={t.url} target="_blank" rel="noreferrer" aria-label="Open in Spotify"><ExternalLink size={17}/></a>}</>;
}
const wheel=wheelItems.length>0?<MediaWheel key={wheelKey} items={wheelItems} ranked={page==='all'||(page==='library'&&section==='top')} activeUri={track?.uri} playing={state.playing} label={page==='all'?'Most played songs':activeNav} onFocus={t=>setFocusArt({key:wheelKey,image:t?.image||null})} onActivate={activateItem} renderActions={itemActions}/>:null;
return <div className={"app unified-app "+(wheel?"wheel-mode":"")}>
<div className="ambient-world" aria-hidden="true">{ambient&&<img key={ambient} src={ambient} alt=""/>}</div>
<header className="system-bar"><span className="system-title">music</span><div className="connection"><i className={'led '+(state.connected?'lit':'')}/><span>{state.connected?'connected':state.status}</span>{!auth&&<button className="spotify-login" onClick={()=>login().catch(e=>setError(e.message))}>connect</button>}</div><button className="system-search" aria-label="Search music" onClick={()=>navigate('search')}><Search size={22} strokeWidth={1.6}/></button></header>
<LoopingPanorama items={NAV} activeId={activeNav} onNavigate={navigate}/>
<main key={wheelKey} className="section-enter unified-content">
{error&&<div role="alert" className="notice">{error}<button onClick={()=>setError('')}>×</button></div>}
{page==='all'?<>
 <div className="wheel-caption"><span>most played</span>{topTracks.length>0&&<button className="text-link" onClick={()=>navigate('top')}>all music <ChevronRight size={16}/></button>}</div>
 {wheel||<div className="wheel-empty"><p>{topLoading?'Loading your music…':topError?'Your top tracks could not be loaded.':allowed?'No top tracks available yet.':'Connect Spotify to see your top tracks.'}</p>{topError?<button className="text-link" onClick={()=>setTopRefresh(n=>n+1)}>retry</button>:!allowed&&<button className="metro-action" onClick={()=>login().catch(e=>setError(e.message))}>{auth?'grant access':'connect Spotify'}</button>}</div>}
</>:page==='player'?<NowPlaying track={track} state={state} navigate={navigate}/>:page==='queue'?<>
 <div className="wheel-caption"><span>up next</span></div>{wheel||<p className="wheel-empty empty">Your queue is empty.</p>}
</>:page==='search'?<>
 <form onSubmit={search} className="search metro-search"><input aria-label="Search Spotify" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search music" autoComplete="off"/><button type="submit" aria-label="Search"><Search size={23}/></button></form>
 {loading?<p className="wheel-empty empty">searching…</p>:wheel||<p className="wheel-empty empty">{q?'No results loaded.':'Search for songs or artists.'}</p>}
</>:page==='library'?<>
 {!allowed?<div className="wheel-empty"><p>Authorize library access to sync your Spotify account.</p><button className="spotify-login" onClick={()=>login().catch(e=>setError(e.message))}>reconnect</button></div>:<>
 <div className="wheel-caption library-caption">{collection?<><button className="text-link" onClick={()=>changeSection(section==='playlist'?'playlists':'albums')}>← back</button><span>{collection.name}</span></>:<span>{section==='top'?'most played':section==='artists'?'your top artists':section==='recent'?'recently played':section==='liked'?'liked songs':'your collection'}</span>}
 <button className="text-link" disabled={libLoading} onClick={()=>loadLibrary(section,collection,0)}>refresh</button></div>
 {libError&&<p role="alert">{libError}</p>}
 {wheel||<p className="wheel-empty empty">{libLoading?'Loading your library…':'Nothing to display yet.'}</p>}
 <div className="library-footer">{!groups&&<><button className="wheel-control" disabled={!state.connected||busy||(!items.length&&!collection)} onClick={()=>playCollection(false)}><Play size={17}/> play all</button><button className="wheel-control" disabled={!state.connected||busy||(!items.length&&!collection)} onClick={()=>playCollection(true)}><Shuffle size={17}/> shuffle</button></>}{more&&<button className="text-link" disabled={libLoading} onClick={()=>loadLibrary(section,collection,offset)}>{libLoading?'loading…':'load more'}</button>}</div>
 </>}
</>:<div className="settings-flow"><p>Stream Spotify Premium directly in this browser.</p><p className="empty">{state.status}</p>{auth&&!allowed&&<button className="link-button" onClick={()=>login().catch(e=>setError(e.message))}>Grant Spotify library access</button>}{auth?<><button className="link-button" disabled={!state.connected||busy} onClick={()=>send('transfer')}>Play on this browser</button><button className="link-button" onClick={()=>{logout();setResults([]);setSaved([]);setLikes({});setItems([]);setTopTracks([]);setArt(null);setFocusArt(null);refresh()}}>Disconnect Spotify</button></>:<button className="link-button" onClick={()=>login().catch(e=>setError(e.message))}>Connect Spotify</button>}<a className="link-button" href="https://open.spotify.com/" target="_blank" rel="noreferrer">Open Spotify <ExternalLink size={16}/></a><button className="link-button" onClick={refresh}>Refresh status</button></div>}
</main>
<PlaybackDock track={track} state={state} position={pos} setPosition={setPos} setDragging={setDragging} volume={volume} setVolume={setVolume} busy={busy} allowed={allowed} liked={!!likes[track?.uri]} saving={!!saving[track?.uri]} onLike={save} send={send}/>
</div>}

createRoot(document.getElementById('root')).render(<App/>);

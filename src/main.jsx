import React,{useState,useEffect,useRef,useCallback} from 'react';
import {createRoot} from 'react-dom/client';
import {Play,Pause,Shuffle,Search,Heart,Plus,ExternalLink,ChevronRight,Music2,ArrowLeft,Ellipsis,LogIn,RefreshCw,ListMusic} from 'lucide-react';
import './style.css';
import {PlaybackDock} from './components/PlaybackDock.jsx';
import LoopingPanorama from './components/LoopingPanorama.jsx';
import {MediaWheel} from './components/MediaWheel.jsx';
import {HomeHub,HOME_SECTIONS} from './components/HomeHub.jsx';
import {api,login,logout,activateAudio,subscribe,reconcile} from './spotify.js';
const initial={connected:false,status:'initializing Spotify',track:null,queue:[],position:0,playing:false};
function Artwork({track,className=''}) {
 return <div className={'album-art '+className}>{track?.image?<img src={track.image} alt={track.name+' artwork'}/>:<Music2 size={56} strokeWidth={1.25} aria-hidden="true"/>}</div>
}
function NowPlaying({track,liked,allowed,saving,onLike,onClose,onQueue,onAdd,pending,children}){
 return <section className="immersive-player" role="dialog" aria-modal="true" aria-label="Now playing">
   {track?.image&&<img className="immersive-backdrop" src={track.image} alt="" aria-hidden="true"/>}
   <Artwork track={track} className="immersive-cover"/>
   <div className="immersive-shade" aria-hidden="true"/>
   <header className="immersive-header"><button autoFocus className="wheel-control" aria-label="Back to browsing" onClick={onClose}><ArrowLeft size={26}/></button><span>now playing</span></header>
   <div className="immersive-bottom"><div className="immersive-info">
    {track&&<div className="immersive-extra">
      <button className="wheel-control" aria-label={liked?'Remove from liked songs':'Like song'} disabled={!allowed||saving||pending} onClick={()=>onLike(track)}><Heart size={24} fill={liked?'currentColor':'none'}/></button>
      <button className="wheel-control" aria-label="Add to queue" disabled={pending} onClick={()=>onAdd(track)}><Plus size={25}/></button>
      <button className="wheel-control" aria-label="View queue" onClick={onQueue}><ListMusic size={25}/></button>
      {track.url&&<a className="wheel-control" href={track.url} target="_blank" rel="noreferrer" aria-label="Open in Spotify"><ExternalLink size={21}/></a>}
    </div>}
   </div>{children}</div>
 </section>
}
const NAV=[...HOME_SECTIONS,['player','playing'],['queue','queue'],['search','search'],['settings','settings']];
const homeIds=new Set(HOME_SECTIONS.map(([id])=>id));
const librarySections=new Set(['top','playlists','albums','artists','liked','recent']);
function useEvent(fn){
 const ref=useRef(fn);ref.current=fn;
 return useCallback((...args)=>ref.current(...args),[]);
}
function App(){
const [state,setState]=useState(initial),[error,setError]=useState(''),[q,setQ]=useState(''),[results,setResults]=useState([]),[loading,setLoading]=useState(false),[page,setPage]=useState('all'),[art,setArt]=useState(null),[saved,setSaved]=useState(()=>{try{return JSON.parse(sessionStorage.getItem('play-me-library')||'[]')}catch{return []}}),[pos,setPos]=useState(0),[dragging,setDragging]=useState(false),[busy,setBusy]=useState(false);
const searchRef=useRef(0),libRef=useRef(0),commandLock=useRef(false),likeLocks=useRef(new Set());
const [section,setSection]=useState('liked'),[collection,setCollection]=useState(null),[items,setItems]=useState([]),[more,setMore]=useState(false),[offset,setOffset]=useState(0),[libLoading,setLibLoading]=useState(false),[likes,setLikes]=useState({}),[libError,setLibError]=useState('');
const [saving,setSaving]=useState({});
const [focusArt,setFocusArt]=useState(null);
const [playerOpen,setPlayerOpen]=useState(false),[pendingTrack,setPendingTrack]=useState(null);
const playerTrigger=useRef(null),playerRequest=useRef(0);
function openPlayer(){if(!playerOpen)playerTrigger.current=document.activeElement;setPlayerOpen(true)}
function closePlayer(){setPlayerOpen(false);requestAnimationFrame(()=>playerTrigger.current?.focus?.({preventScroll:true}))}
useEffect(()=>{if(!playerOpen)return;const key=e=>{if(e.key==='Escape'){e.preventDefault();closePlayer()}else if(e.key==='Tab'){const dialog=document.querySelector('.immersive-player');const nodes=[...(dialog?.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled)')||[])];if(nodes.length&&((e.shiftKey&&document.activeElement===nodes[0])||(!e.shiftKey&&document.activeElement===nodes.at(-1)))){e.preventDefault();(e.shiftKey?nodes.at(-1):nodes[0]).focus()}}};document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key)},[playerOpen]);
const [homeData,setHomeData]=useState({}),[homeLoading,setHomeLoading]=useState({}),[homeErrors,setHomeErrors]=useState({});
const [homeSection,setHomeSection]=useState('all'),[homeRequest,setHomeRequest]=useState({id:'all',seq:0}),[homeArtwork,setHomeArtwork]=useState(null);
const [homeNavExpanded,setHomeNavExpanded]=useState(true);
function homeNavDirection(direction){
 setHomeNavExpanded(direction==='up');
}
useEffect(()=>{
 if(page==='all')setHomeNavExpanded(true);
},[page]);
const homeGeneration=useRef(0),homeCache=useRef({}),homeInFlight=useRef(new Map());
const auth=state.authenticated,allowed=state.libraryAccess,topTracks=homeData.top||[];
async function fetchHome(kind,force=false){
 if(!allowed||(!force&&homeCache.current[kind])||homeInFlight.current.has(kind))return;
 const generation=homeGeneration.current,token={};
 homeInFlight.current.set(kind,token);
 setHomeLoading(p=>({...p,[kind]:true}));setHomeErrors(p=>({...p,[kind]:false}));
 try{
   const query=kind==='longTerm'?'kind=top&offset=0&time_range=long_term':'kind='+kind+'&offset=0';
   const d=await api('library?'+query);
   if(generation!==homeGeneration.current)return;
   const list=d.items||[];homeCache.current[kind]=list;setHomeData(p=>({...p,[kind]:list}));
 }catch(e){if(generation===homeGeneration.current)setHomeErrors(p=>({...p,[kind]:true}))}
 finally{if(homeInFlight.current.get(kind)===token){homeInFlight.current.delete(kind);if(generation===homeGeneration.current)setHomeLoading(p=>({...p,[kind]:false}))}}
}
useEffect(()=>{
 if(!allowed){homeGeneration.current++;homeCache.current={};homeInFlight.current.clear();setHomeData({});setHomeLoading({});setHomeErrors({});return}
 if(page!=='all')return;
 let alive=true;
 (async()=>{for(const batch of [['top','recent','playlists'],['artists','albums','liked'],['longTerm']]){if(!alive)break;await Promise.all(batch.map(k=>fetchHome(k)))}})();
 return()=>{alive=false};
},[allowed,page]);
const activeNav=page==='all'?homeSection:page==='library'?(section==='playlist'?'playlists':section==='album'?'albums':section):page;
function jumpHome(id){
 if(!homeIds.has(id))return;
 setHomeSection(id);setHomeRequest(p=>({id,seq:p.seq+1}));setPage('all');
}
function navigate(id){if(id==='player'){openPlayer();return}if(playerOpen)closePlayer();if(homeIds.has(id))jumpHome(id);else setPage(id)}
function openLibrary(kind,entry=null){changeSection(kind,entry);setPage('library')}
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
useEffect(()=>{if(!pendingTrack)return;if(track?.uri===pendingTrack.uri){setPendingTrack(null);return}const timer=setTimeout(()=>setPendingTrack(null),10000);return()=>clearTimeout(timer)},[pendingTrack,track?.uri]);
const playerPending=!!pendingTrack&&pendingTrack.uri!==track?.uri;
const playerTrack=playerPending?pendingTrack:track;
async function playAndOpen(t,action){if(!t)return;if(t.uri===track?.uri){openPlayer();return}if(commandLock.current)return;const request=++playerRequest.current;setPendingTrack(t);openPlayer();const ok=await action();if(request===playerRequest.current&&!ok){setPendingTrack(null);setPlayerOpen(false)}}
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
const ambient=page==='all'?homeArtwork||topTracks[0]?.image||track?.image:page==='player'?track?.image:focusedImage||wheelItems[0]?.image||track?.image;
function activateHome(t,list){if(!t)return;if(t.uri.startsWith('spotify:artist:')){setQ('artist:'+t.name);searchArtist(t.name)}else if(t.uri.startsWith('spotify:album:'))openLibrary('album',t);else if(t.uri.startsWith('spotify:playlist:'))openLibrary('playlist',t);else playAndOpen(t,()=>playRow(t,list))}
function explore(query){setQ(query);runSearch(query)}
function activateItem(t){
 if(!t)return;
 if(groups){
   if(section==='artists'){setQ('artist:'+t.name);searchArtist(t.name)}
   else changeSection(section==='playlists'?'playlist':'album',t);
 }else if(page==='queue'){send('play',t.uri)}
 else if(t.uri===track?.uri){send('toggle')}
 else playRow(t,wheelItems);
}
function openFocused(t){if(!t)return;if(groups){activateItem(t);return}playAndOpen(t,()=>page==='queue'?send('play',t.uri):playRow(t,wheelItems))}
function itemActions(t){
 if(groups)return <><button className="wheel-control" onClick={()=>activateItem(t)} aria-label={section==='artists'?'Browse artist':'Open collection'} title="Open"><ChevronRight size={22}/></button>{section!=='artists'&&<button className="wheel-control" disabled={!state.connected||busy} onClick={()=>send('context',{uri:t.uri})} aria-label="Play collection" title="Play collection"><Play size={20}/></button>}{t.url&&<a className="wheel-control" href={t.url} target="_blank" rel="noreferrer" aria-label="Open in Spotify"><ExternalLink size={18}/></a>}</>;
 return <><button className="wheel-control" disabled={!state.connected||busy} onClick={()=>activateItem(t)} aria-label={t.uri===track?.uri&&state.playing?'Pause':'Play'}>{t.uri===track?.uri&&state.playing?<Pause size={20} fill="currentColor"/>:<Play size={20} fill="currentColor"/>}</button><button className="wheel-control" disabled={!state.connected||busy} onClick={()=>send('queue',t.uri)} aria-label="Add to queue"><Plus size={21}/></button><button className="wheel-control" disabled={!allowed||saving[t.uri]} onClick={()=>save(t)} aria-label={likes[t.uri]?'Remove from liked songs':'Like song'}><Heart size={20} fill={likes[t.uri]?'currentColor':'none'}/></button>{t.url&&<a className="wheel-control" href={t.url} target="_blank" rel="noreferrer" aria-label="Open in Spotify"><ExternalLink size={17}/></a>}</>;
}
const navNavigate=useEvent(navigate),navDirection=useEvent(homeNavDirection),homeJump=useEvent(jumpHome),homeOpen=useEvent(openLibrary),homeActivate=useEvent(activateHome),homeConnect=useEvent(()=>login().catch(e=>setError(e.message))),homeRetry=useEvent(k=>fetchHome(k,true)),homeExplore=useEvent(explore);
const wheel=page!=='all'&&wheelItems.length>0?<MediaWheel key={wheelKey} items={wheelItems} ranked={page==='all'||(page==='library'&&section==='top')} activeUri={track?.uri} playing={state.playing} label={page==='all'?'Most played songs':activeNav} onFocus={t=>setFocusArt({key:wheelKey,image:t?.image||null,item:t})} onActivate={openFocused} renderActions={itemActions}/>:null;
return <div className={"app unified-app "+(page==='all'?"home-mode "+(homeNavExpanded?"home-nav-expanded":"home-nav-compact"):wheel?"wheel-mode":"")}>
<div className="ambient-world" aria-hidden="true">{ambient&&<img key={ambient} src={ambient} alt="" decoding="async"/>}</div>
<header className="system-bar minimal-header" inert={playerOpen||undefined}><span className="sr-only" role="status">{state.status}</span>{!auth&&<button className="system-search" aria-label="Connect Spotify" onClick={()=>login().catch(e=>setError(e.message))}><LogIn size={21}/></button>}<button className="system-search" aria-label="Search music" onClick={()=>navigate('search')}><Search size={22} strokeWidth={1.6}/></button></header>
<div className="browse-panorama" inert={playerOpen||undefined}><LoopingPanorama items={NAV} activeId={playerOpen?"player":activeNav} onNavigate={navNavigate} compact={page==='all'&&!homeNavExpanded}/></div>
<main inert={playerOpen||undefined} key={page==='all'?'home':wheelKey} className={page==='all'?"unified-content home-content":"section-enter unified-content"}>
{error&&<div role="alert" className="notice">{error}<button onClick={()=>setError('')}>×</button></div>}
{page==='all'?<HomeHub data={homeData} loading={homeLoading} errors={homeErrors} allowed={allowed} authenticated={auth} request={homeRequest} onSection={setHomeSection} onArtwork={setHomeArtwork} onScrollDirection={navDirection} onJump={homeJump} onOpen={homeOpen} onActivate={homeActivate} onConnect={homeConnect} onRetry={homeRetry} onExplore={homeExplore}/>:page==='queue'?<>
 {wheel||<p className="wheel-empty empty">Your queue is empty.</p>}
</>:page==='search'?<>
 <form onSubmit={search} className="search metro-search"><input aria-label="Search Spotify" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search music" autoComplete="off"/><button type="submit" aria-label="Search"><Search size={23}/></button></form>
 {loading?<p className="wheel-empty empty">searching…</p>:wheel||<p className="wheel-empty empty">{q?'No results loaded.':'Search for songs or artists.'}</p>}
</>:page==='library'?<>
 {!allowed?<div className="wheel-empty"><p>Authorize library access to sync your Spotify account.</p><button className="spotify-login" onClick={()=>login().catch(e=>setError(e.message))}>reconnect</button></div>:<>
 <div className="collection-back"><button className="wheel-control" aria-label={collection?'Back to collection list':'Back to home'} onClick={()=>collection?changeSection(section==='playlist'?'playlists':'albums'):jumpHome(activeNav)}><ArrowLeft size={22}/></button></div>
 {libError&&<p role="alert">{libError}</p>}
 {wheel||<p className="wheel-empty empty">{libLoading?'Loading your library…':'Nothing to display yet.'}</p>}
 <details className="library-more"><summary aria-label="Library options" title="Library options"><Ellipsis size={23}/></summary><div className="library-menu">{!groups&&<><button className="wheel-control" disabled={!state.connected||busy||(!items.length&&!collection)} onClick={e=>{e.currentTarget.closest('details').open=false;playCollection(false)}} aria-label="Play all" title="Play all"><Play size={19}/></button><button className="wheel-control" disabled={!state.connected||busy||(!items.length&&!collection)} onClick={e=>{e.currentTarget.closest('details').open=false;playCollection(true)}} aria-label="Shuffle collection" title="Shuffle collection"><Shuffle size={19}/></button></>}<button className="wheel-control" disabled={libLoading} onClick={e=>{e.currentTarget.closest('details').open=false;loadLibrary(section,collection,0)}} aria-label="Refresh library" title="Refresh library"><RefreshCw size={19}/></button>{more&&<button className="wheel-control" disabled={libLoading} onClick={e=>{e.currentTarget.closest('details').open=false;loadLibrary(section,collection,offset)}} aria-label="Load more items" title="Load more"><Plus size={21}/></button>}</div></details>
 </>}
</>:<div className="settings-flow"><p>Stream Spotify Premium directly in this browser.</p><p className="empty">{state.status}</p>{auth&&!allowed&&<button className="link-button" onClick={()=>login().catch(e=>setError(e.message))}>Grant Spotify library access</button>}{auth?<><button className="link-button" disabled={!state.connected||busy} onClick={()=>send('transfer')}>Play on this browser</button><button className="link-button" onClick={()=>{logout();setResults([]);setSaved([]);setLikes({});setItems([]);homeGeneration.current++;homeCache.current={};homeInFlight.current.clear();setHomeData({});setHomeArtwork(null);setArt(null);setFocusArt(null);refresh()}}>Disconnect Spotify</button></>:<button className="link-button" onClick={()=>login().catch(e=>setError(e.message))}>Connect Spotify</button>}<a className="link-button" href="https://open.spotify.com/" target="_blank" rel="noreferrer">Open Spotify <ExternalLink size={16}/></a><button className="link-button" onClick={refresh}>Refresh status</button></div>}
</main>
<PlaybackDock track={track} state={state} position={pos} setPosition={setPos} setDragging={setDragging} busy={busy} allowed={allowed} liked={!!likes[track?.uri]} saving={!!saving[track?.uri]} onLike={save} send={send} onStart={()=>page==='all'?activateHome(topTracks[0],topTracks):activateItem(focusArt?.key===wheelKey&&focusArt.item?focusArt.item:wheelItems[0])} canStart={!!wheelItems.length&&!groups} concealed={playerOpen} onExpand={track?openPlayer:undefined}/>
{playerOpen&&<NowPlaying track={playerTrack} liked={!!likes[playerTrack?.uri]} allowed={allowed} saving={!!saving[playerTrack?.uri]} onLike={save} onClose={closePlayer} onQueue={()=>{closePlayer();setPage('queue')}} onAdd={t=>send('queue',t.uri)} pending={playerPending}><PlaybackDock track={track} state={state} position={pos} setPosition={setPos} setDragging={setDragging} busy={busy||(playerOpen&&playerPending)} allowed={allowed} liked={!!likes[track?.uri]} saving={!!saving[track?.uri]} onLike={save} send={send} onStart={()=>page==='all'?activateHome(topTracks[0],topTracks):activateItem(focusArt?.key===wheelKey&&focusArt.item?focusArt.item:wheelItems[0])} canStart={!!wheelItems.length&&!groups} immersive pendingTrack={playerPending?playerTrack:null}/></NowPlaying>}

</div>}

createRoot(document.getElementById('root')).render(<App/>);

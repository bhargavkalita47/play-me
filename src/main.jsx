import React,{useState,useEffect,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {Play,Shuffle,Library,Search,Heart,Plus,Radio,ExternalLink,ChevronRight,Music2} from 'lucide-react';
import './style.css';
import {PlaybackDock} from './components/PlaybackDock.jsx';
import LoopingPanorama from './components/LoopingPanorama.jsx';
import {api,login,logout,activateAudio,subscribe,reconcile} from './spotify.js';
const initial={connected:false,status:'initializing Spotify',track:null,queue:[],position:0,playing:false};
function Artwork({track,className=''}) {
 return <div className={'album-art '+className}>{track?.image?<img src={track.image} alt={track.name+' artwork'}/>:<Music2 size={56} strokeWidth={1.25} aria-hidden="true"/>}</div>
}
function MusicHub({track,history,historyLoading,historyError,connected,authenticated,busy,navigate,play,onConnect}){
 const sections=[['top','music'],['artists','artists'],['albums','albums'],['playlists','playlists'],['liked','liked songs'],['recent','history']];
 return <div className="music-hub">
   <section className="hub-library"><h2 className="metro-heading">collection</h2><div className="hub-menu">{sections.map(([id,label])=><button key={id} onClick={()=>navigate(id)}>{label}</button>)}</div>{!authenticated&&<button className="metro-action" onClick={onConnect}>connect Spotify</button>}</section>
   <div className="hub-feed">
    {track&&<section className="hub-current"><h2 className="metro-heading">now playing</h2><button className="now-tile" onClick={()=>navigate('player')}><Artwork track={track}/><div className="tile-caption"><strong>{track.name}</strong><span>{track.artist}</span></div></button></section>}
    <section className="hub-history"><h2 className="metro-heading">history</h2>{history.length?<div className="history-grid">{history.slice(0,6).map((t,i)=><div className="history-item" key={t.uri+'-'+i}><button className="history-cover" disabled={!connected||busy} onClick={()=>play(t,history)} aria-label={'Play '+t.name}><Artwork track={t}/><span className="tile-play"><Play size={21} fill="currentColor"/></span></button><strong>{t.name}</strong><span>{t.artist}</span></div>)}</div>:<p className="empty">{historyLoading?'loading history…':historyError?'History is temporarily unavailable.':authenticated?'Your recently played music will appear here.':'Connect your account to see your listening history.'}</p>}{history.length>0&&<button className="text-link" onClick={()=>navigate('recent')}>see all history <ChevronRight size={16}/></button>}</section>
   </div>
 </div>
}
function NowPlaying({track,state,navigate}){
 return <section className="now-screen">
   <Artwork track={track} className="now-cover"/>
   <div className="now-detail"><p className="eyebrow">{state.playing?'now playing':'paused'}</p><h1>{track?.name||'Nothing playing'}</h1><p className="artist-name">{track?.artist||'Choose a song from your collection.'}</p>{track?.album&&<p className="album-name">{track.album}</p>}<button className="text-link" onClick={()=>navigate('top')}>browse music <ChevronRight size={18}/></button></div>
 </section>
}
const NAV=[['all','all'],['top','music'],['artists','artists'],['albums','albums'],['playlists','playlists'],['liked','liked'],['recent','history'],['player','playing'],['search','search'],['settings','settings']];
const librarySections=new Set(['top','playlists','albums','artists','liked','recent']);
function App(){
const [state,setState]=useState(initial),[error,setError]=useState(''),[q,setQ]=useState(''),[results,setResults]=useState([]),[loading,setLoading]=useState(false),[page,setPage]=useState('all'),[art,setArt]=useState(null),[volume,setVolume]=useState(50),[saved,setSaved]=useState(()=>{try{return JSON.parse(sessionStorage.getItem('play-me-library')||'[]')}catch{return []}}),[pos,setPos]=useState(0),[dragging,setDragging]=useState(false),[busy,setBusy]=useState(false);
const searchRef=useRef(0),libRef=useRef(0),commandLock=useRef(false),likeLocks=useRef(new Set());
const [section,setSection]=useState('liked'),[collection,setCollection]=useState(null),[items,setItems]=useState([]),[more,setMore]=useState(false),[offset,setOffset]=useState(0),[libLoading,setLibLoading]=useState(false),[likes,setLikes]=useState({}),[libError,setLibError]=useState('');
const [saving,setSaving]=useState({});
const [history,setHistory]=useState([]),[historyLoading,setHistoryLoading]=useState(false),[historyError,setHistoryError]=useState(false);
const auth=state.authenticated,allowed=state.libraryAccess;
useEffect(()=>{if(!allowed){setHistory([]);setHistoryLoading(false);return}if(page!=='all')return;let alive=true;setHistoryLoading(true);setHistoryError(false);api('library?kind=recent&offset=0').then(d=>{if(alive)setHistory(d.items||[])}).catch(()=>{if(alive)setHistoryError(true)}).finally(()=>{if(alive)setHistoryLoading(false)});return()=>{alive=false}},[allowed,page,state.track?.uri]);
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
const rows=(list)=>list.length?list.map((t,i)=><div className="track-row" key={t.uri+'-'+i}><div className="thumb">{t.image?<img src={t.image} alt=""/>:<Music2 size={17}/>}</div><div className="track-text"><strong><button className="track-name" disabled={!state.connected||busy} onClick={()=>list===state.queue?send('play',t.uri):playRow(t,list)}>{t.name}</button></strong><small>{t.artist}</small></div><button title="Play track" aria-label={'Play '+t.name} disabled={!state.connected||busy} onClick={()=>list===state.queue?send('play',t.uri):playRow(t,list)}><Play size={16}/></button><button title="Add to queue" aria-label={'Queue '+t.name} disabled={!state.connected||busy} onClick={()=>send('queue',t.uri)}><Plus size={17}/></button><button title="Toggle Spotify liked song" aria-label={'Toggle like for '+t.name} disabled={!allowed||saving[t.uri]} onClick={()=>save(t)}><Heart size={17} fill={likes[t.uri]?'currentColor':'none'}/></button></div>):<p className="empty">Nothing loaded.</p>;
const groups=section==='playlists'||section==='albums'||section==='artists';
const collectionRows=items.map(t=><div className="track-row collection-row" key={t.uri}><div className="thumb">{t.image?<img src={t.image} alt=""/>:<Library size={17}/>}</div><button className="collection-title" onClick={()=>{if(section==='artists'){setQ('artist:'+t.name);searchArtist(t.name)}else changeSection(section==='playlists'?'playlist':'album',t)}}><strong>{t.name}</strong><small>{t.artist}</small></button>{section==='artists'?<button onClick={()=>{setQ('artist:'+t.name);searchArtist(t.name)}} aria-label={'Search '+t.name}><Search size={18}/></button>:<button disabled={!state.connected||busy} onClick={()=>send('context',{uri:t.uri})} aria-label={'Play '+t.name}><Play size={18}/></button>}<a href={t.url} target="_blank" rel="noreferrer" aria-label="Open in Spotify"><ExternalLink size={16}/></a></div>);
return <div className="app"><header className="system-bar"><span className="system-title">music</span><div className="connection"><i className={'led '+(state.connected?'lit':'')}/><span>{state.connected?'connected':state.status}</span>{!state.authenticated&&<button className="spotify-login" onClick={()=>login().catch(e=>setError(e.message))}>connect</button>}</div><button className="system-search" aria-label="Search music" onClick={()=>navigate('search')}><Search size={22} strokeWidth={1.6}/></button></header><LoopingPanorama items={NAV} activeId={activeNav} onNavigate={navigate}/><div className={"layout "+(page==='all'?'hub-layout':'')}><main key={activeNav} className="section-enter">
{error&&<div role="alert" className="notice">{error}<button onClick={()=>setError('')}>×</button></div>}
{page==='all'?<MusicHub track={track} history={history} historyLoading={historyLoading} historyError={historyError} connected={state.connected} authenticated={auth} busy={busy} navigate={navigate} play={playRow} onConnect={()=>login().catch(e=>setError(e.message))}/>:page==='player'?<NowPlaying track={track} state={state} navigate={navigate}/>: <section className="module content">{page==='search'?<><form onSubmit={search} className="search metro-search"><input aria-label="Search Spotify" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search music" autoComplete="off"/><button type="submit" aria-label="Search"><Search size={23}/></button></form>{loading?<p>searching…</p>:results.length?rows(results):<p className="empty">{q?'No results loaded.':'Search for songs or artists.'}</p>}</>:page==='library'?<>{!allowed?<div className="notice"><span>Authorize library access to sync your Spotify account.</span><button className="spotify-login" onClick={()=>login().catch(e=>setError(e.message))}>RECONNECT</button></div>:<><div className="library-tabs">{section==='top'&&<span className="library-label">Your top tracks</span>}{section==='artists'&&<span className="library-label">Your top artists</span>}</div>{collection&&<div className="library-context"><button onClick={()=>changeSection(section==='playlist'?'playlists':'albums')}>← Back</button><strong>{collection.name}</strong></div>}{section==='top'&&<p className="empty">Your most played tracks.</p>}{!groups&&<div className="library-actions"><button className="link-button" disabled={!state.connected||busy||(!items.length&&!collection)} onClick={()=>playCollection(false)}><Play size={17}/> play all</button><button className="link-button" disabled={!state.connected||busy||(!items.length&&!collection)} onClick={()=>playCollection(true)}><Shuffle size={17}/> shuffle</button></div>}<button className="library-refresh" disabled={libLoading} onClick={()=>loadLibrary(section,collection,0)}>refresh</button>{libError&&<p role="alert">{libError}{collection&&' — You can still open this collection in Spotify if access is restricted.'}</p>}{groups?collectionRows:rows(items)}{libLoading&&<p>Loading Spotify library…</p>}{more&&!libLoading&&<button className="link-button" onClick={()=>loadLibrary(section,collection,offset)}>load more</button>}</>}</>:<><p>Stream Spotify Premium directly in this browser. Your account is authorized securely on Spotify.</p><p>Status: {state.status}</p>{state.authenticated&&!allowed&&<button className="link-button" onClick={()=>login().catch(e=>setError(e.message))}>Grant Spotify library access</button>}{state.authenticated?<><button className="link-button" disabled={!state.connected||busy} onClick={()=>send("transfer")}>Play on this browser</button><button className="link-button" onClick={()=>{logout();setResults([]);setSaved([]);setLikes({});setItems([]);setArt(null);refresh()}}>Disconnect Spotify</button></>:<button className="link-button" onClick={()=>login().catch(e=>setError(e.message))}>Connect Spotify</button>}<a className="link-button" href="https://open.spotify.com/" target="_blank" rel="noreferrer">Open Spotify <ExternalLink size={16}/></a><button className="link-button" onClick={refresh}>Refresh status</button></>}</section>}
</main><aside className="queue module"><h2 className="metro-heading">up next</h2>{state.queue.length?rows(state.queue):<p className="empty">Your queue is empty.</p>}</aside></div><PlaybackDock track={track} state={state} position={pos} setPosition={setPos} setDragging={setDragging} volume={volume} setVolume={setVolume} busy={busy} allowed={allowed} liked={!!likes[track?.uri]} saving={!!saving[track?.uri]} onLike={save} send={send}/></div>}
createRoot(document.getElementById('root')).render(<App/>);

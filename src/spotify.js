// Official Spotify OAuth PKCE and Web Playback SDK. No cookies or client secret.
const CLIENT_ID = import.meta.env.VITE_SPOTIFY_CLIENT_ID || 'd52838a8a96e4611b291becab9dfe3e5';
const REDIRECT = location.origin + '/callback';
const SCOPE = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing user-library-read user-library-modify playlist-read-private playlist-read-collaborative user-top-read user-read-recently-played';
const KEY='playme.spotify.session', PKCE='playme.spotify.pkce';
let tokens=null;
try { tokens=JSON.parse(sessionStorage.getItem(KEY)||'null') } catch {}
let player=null,device=null,latest=null,status='sign in to Spotify',init=null,renew=null;
let generation=0, stamp=Date.now();
const listeners=new Set();
export function subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
function snapshot(){const x=latest;return {authenticated:!!tokens,libraryAccess:!!tokens&&['user-library-read','user-library-modify','playlist-read-private','user-top-read','user-read-recently-played'].every(k=>(tokens.scope||'').split(' ').includes(k)),connected:!!device,status,track:normalize(x?.track_window?.current_track),queue:(x?.track_window?.next_tracks||[]).map(normalize).filter(Boolean),position:Math.min(x?.duration||Infinity,(x?.position||0)+(x&&!x.paused?Date.now()-stamp:0)),playing:!!x&&!x.paused,shuffle:!!x?.shuffle,repeat:['off','context','track'][x?.repeat_mode||0]||'off'}}
function emit(){const value=snapshot();listeners.forEach(fn=>fn(value))}
function update(s){latest=s;stamp=Date.now();emit()}
function patch(p){if(latest){const position=snapshot().position;update({...latest,position,...p})}}

const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random=()=>base64url(crypto.getRandomValues(new Uint8Array(48)));
function store(t){tokens=t;sessionStorage.setItem(KEY,JSON.stringify(t))}
export async function login(){
  const verifier=random(),state=random();
  const challenge=base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  sessionStorage.setItem(PKCE,JSON.stringify({verifier,state,created:Date.now()}));
  location.assign('https://accounts.spotify.com/authorize?'+new URLSearchParams({client_id:CLIENT_ID,response_type:'code',redirect_uri:REDIRECT,scope:SCOPE,show_dialog:'true',state,code_challenge_method:'S256',code_challenge:challenge}));
}
export function logout(){
  generation++;player?.disconnect();player=null;device=null;latest=null;tokens=null;init=null;renew=null;
  sessionStorage.removeItem(KEY);sessionStorage.removeItem(PKCE);sessionStorage.removeItem('play-me-library');status='sign in to Spotify';emit();
}
async function exchange(params){
  const res=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:CLIENT_ID,...params})});
  if(!res.ok)throw new Error('Spotify authorization failed ('+res.status+'). Sign in again.');
  const data=await res.json().catch(()=>null);
  if(!data?.access_token||!Number.isFinite(data.expires_in))throw new Error('Spotify returned an invalid authorization response. Sign in again.');
  return {...data,expires_at:Date.now()+data.expires_in*1000};
}
async function access(){
  if(!tokens)throw new Error('Sign in to Spotify first.');
  if(tokens.expires_at>Date.now()+60000)return tokens.access_token;
  if(!tokens.refresh_token){logout();throw new Error('Session expired. Sign in again.')}
  if(!renew){
    const previous=tokens,epoch=generation;
    renew=exchange({grant_type:'refresh_token',refresh_token:previous.refresh_token})
      .then(t=>{if(epoch!==generation)throw new Error('Session closed');store({...t,scope:t.scope||previous.scope,refresh_token:t.refresh_token||previous.refresh_token});return tokens.access_token})
      .catch(e=>{if(epoch===generation)logout();throw e})
      .finally(()=>{if(epoch===generation)renew=null});
  }
  return renew;
}
async function web(path,method='GET',body){
  let r=await fetch('https://api.spotify.com/v1'+path,{method,headers:{Authorization:'Bearer '+await access(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  if(r.status===401&&tokens){tokens.expires_at=0;r=await fetch('https://api.spotify.com/v1'+path,{method,headers:{Authorization:'Bearer '+await access(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})})}
  if(r.status===429)throw new Error('Spotify rate limit reached. Retry after '+(r.headers.get('Retry-After')||'a few')+' seconds.');
  if(!r.ok){let e=await r.json().catch(()=>null);throw new Error(e?.error?.message||'Spotify request failed ('+r.status+')')}
  // Playback and library mutations only require a successful HTTP status.
  // Spotify may return an empty body or an opaque acknowledgement.
  if(r.status===204||method!=='GET')return {};
  const content=await r.text();
  if(!content.trim())throw new Error('Spotify returned an empty data response. Try again.');
  try{return JSON.parse(content)}catch{
    throw new Error('Spotify returned an unexpected data response ('+r.status+'). Try again.');
  }
}
function normalize(t){
  if(!t?.uri||!t.uri.startsWith('spotify:track:'))return null;
  return {uri:t.uri,name:t.name||'Unknown track',artist:(t.artists||[]).map(a=>a.name).join(', '),album:t.album?.name||'',image:t.album?.images?.[0]?.url||null,duration:t.duration_ms||0,url:t.external_urls?.spotify||'https://open.spotify.com/track/'+t.uri.split(':').pop()};
}
function sdk(){
  if(window.Spotify?.Player)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Spotify SDK did not load. Check browser settings.')),20000);
    window.onSpotifyWebPlaybackSDKReady=()=>{clearTimeout(timer);resolve()};
    const existing=document.querySelector('script[data-playme-sdk]');
    if(existing)existing.remove();
    const s=document.createElement('script');s.src='https://sdk.scdn.co/spotify-player.js';s.async=true;s.dataset.playmeSdk='1';
    s.onerror=()=>{clearTimeout(timer);reject(new Error('Spotify SDK unavailable.'))};document.head.append(s);
  });
}
async function boot(){
  const params=new URLSearchParams(location.search);
  if(location.pathname==='/callback'){
    const code=params.get('code'),err=params.get('error');
    let pending=null;try{pending=JSON.parse(sessionStorage.getItem(PKCE)||'null')}catch{}
    sessionStorage.removeItem(PKCE);history.replaceState(null,'','/');
    if(err)throw new Error('Spotify authorization was denied.');
    if(!code||!pending||pending.state!==params.get('state')||Date.now()-pending.created>600000)throw new Error('Authorization request expired or invalid. Sign in again.');
    store(await exchange({grant_type:'authorization_code',code,redirect_uri:REDIRECT,code_verifier:pending.verifier}));
  }
  if(!tokens){emit();return;}
  emit();
  status='connecting browser audio';
  const epoch=generation;
  await sdk();
  if(epoch!==generation)return;
  const p=new window.Spotify.Player({name:'PLAY ME',volume:1,getOAuthToken:cb=>{access().then(cb).catch(e=>{status=e.message})}});
  player=p;
  p.addListener('ready',({device_id})=>{if(player===p){device=device_id;status='ready to stream';emit()}});
  p.addListener('not_ready',()=>{if(player===p){device=null;status='browser player offline';update(null)}});
  p.addListener('player_state_changed',s=>{if(player===p)update(s)});
  for(const event of ['initialization_error','authentication_error','account_error','playback_error'])p.addListener(event,({message})=>{if(player===p){status=message;if(event!=='playback_error')device=null;emit();}});
  p.addListener('autoplay_failed',()=>{status='Tap play to enable audio';emit()});
  const ok=await p.connect();
  if(!ok)throw new Error('Spotify could not connect this browser.');
}
async function ready(){
  if(!init)init=boot().catch(e=>{status=e.message;emit();});
  await init;
}
export async function activateAudio(){
  // Called from the actual click before awaiting other network work.
  if(player?.activateElement)await player.activateElement();
}
const suffix=()=>'?device_id='+encodeURIComponent(device);
async function command({action,value}){
  if(!player||!device)throw new Error('Browser player is not ready.');
  switch(action){
    case 'transfer':await web('/me/player','PUT',{device_ids:[device],play:false});break;
    case 'play':if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(value))throw new Error('Invalid track');await web('/me/player/play'+suffix(),'PUT',{uris:[value]});break;
    case 'toggle':if(!latest){await web('/me/player/play'+suffix(),'PUT')}else {const paused=!latest.paused;await (paused?player.pause():player.resume());patch({paused})}break;
    case 'next':await player.nextTrack();break;
    case 'previous':await player.previousTrack();break;
    case 'seek':{const position=Math.max(0,Math.min(latest?.duration||Infinity,Math.round(Number(value))));await player.seek(position);patch({position});break;}
    case 'shuffle':await web('/me/player/shuffle?state='+Boolean(value)+'&device_id='+encodeURIComponent(device),'PUT');patch({shuffle:!!value});break;
    case 'repeat':if(!['off','context','track'].includes(value))throw new Error('Invalid repeat mode');await web('/me/player/repeat?state='+value+'&device_id='+encodeURIComponent(device),'PUT');patch({repeat_mode:['off','context','track'].indexOf(value)});break;
    case 'context':{
      if(!/^spotify:(playlist|album):[A-Za-z0-9]{22}$/.test(value?.uri))throw new Error('Invalid context');
      const body={context_uri:value.uri};
      if(/^spotify:track:[A-Za-z0-9]{22}$/.test(value.offset||''))body.offset={uri:value.offset};
      await web('/me/player/play'+suffix(),'PUT',body);break;
    }
    case 'play-list':{
      const uris=Array.isArray(value?.uris)?value.uris.filter(x=>/^spotify:track:[A-Za-z0-9]{22}$/.test(x)).slice(0,100):[];
      if(!uris.length)throw new Error('No playable tracks');
      const position=Math.max(0,Math.min(uris.length-1,Number(value.position)||0));
      await web('/me/player/play'+suffix(),'PUT',{uris,offset:{position}});break;
    }
    case 'queue':if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(value))throw new Error('Invalid track');await web('/me/player/queue?uri='+encodeURIComponent(value)+'&device_id='+encodeURIComponent(device),'POST');break;
    default:throw new Error('Unknown playback action');
  }
  return {ok:true};
}
export async function api(path,options){
  await ready();
  if(path==='status'){
    return snapshot();
  }
  if(path.startsWith('search?')){
    const q=new URLSearchParams(path.split('?')[1]).get('q');
    const d=await web('/search?'+new URLSearchParams({q,type:'track',limit:'10'}));
    return {tracks:(d.tracks?.items||[]).map(normalize).filter(Boolean)};
  }
  if(path.startsWith('artwork?')){
    const uri=new URLSearchParams(path.split('?')[1]).get('uri');
    if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri))throw new Error('Invalid track');
    const current=normalize(latest?.track_window?.current_track);
    return current?.uri===uri?current:normalize(await web('/tracks/'+uri.split(':').pop()));
  }
  if(path==='command')return command(JSON.parse(options.body));
  const params=new URLSearchParams(path.split('?')[1]||'');
  if(path.startsWith('library?')){
    const kind=params.get('kind'),offset=Math.max(0,Number(params.get('offset'))||0);
    const routes={liked:'/me/tracks',playlists:'/me/playlists',albums:'/me/albums',recent:'/me/player/recently-played',top:'/me/top/tracks',artists:'/me/top/artists'};
    let route=routes[kind];
    const id=params.get('id');
    if(kind==='playlist'&&/^[A-Za-z0-9]{22}$/.test(id||''))route='/playlists/'+id+'/items';
    if(kind==='album'&&/^[A-Za-z0-9]{22}$/.test(id||''))route='/albums/'+id+'/tracks';
    if(!route)throw new Error('Invalid library section');
    const range=params.get('time_range');
    const timeRange=(kind==='top'||kind==='artists')&&['short_term','medium_term','long_term'].includes(range)?'&time_range='+range:'';
    const d=await web(route+'?limit=20'+(kind==='recent'?'':'&offset='+offset)+timeRange);
    const items=(d.items||[]).map(x=>{
      if(kind==='artists'){if(!x?.uri)return null;return {uri:x.uri,name:x.name,artist:'Artist',image:x.images?.[0]?.url,url:x.external_urls?.spotify||'https://open.spotify.com/artist/'+x.id}}
      if(kind==='playlists'||kind==='albums'){const y=x.album||x;if(!y?.uri)return null;return {uri:y.uri,name:y.name,artist:kind==='playlists'?(y.owner?.display_name||'Playlist'):(y.artists||[]).map(a=>a.name).join(', '),image:y.images?.[0]?.url,url:y.external_urls?.spotify||'https://open.spotify.com/'+(kind==='playlists'?'playlist/':'album/')+y.id}}
      return normalize(x.item||x.track||x);
    }).filter(Boolean);
    return {items,more:kind!=='recent'&&!!d.next,nextOffset:offset+(d.items||[]).length};
  }
  if(path==='contains'){
    const uris=JSON.parse(options.body).uris.filter(x=>/^spotify:track:[A-Za-z0-9]{22}$/.test(x)).slice(0,40);
    if(!uris.length)return {};
    const data=await web('/me/library/contains?'+new URLSearchParams({uris:uris.join(',')}));
    return Object.fromEntries(uris.map((u,i)=>[u,!!data[i]]));
  }
  if(path==='save'){
    const {uri,saved}=JSON.parse(options.body);
    if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri))throw new Error('Invalid track');
    await web('/me/library?'+new URLSearchParams({uris:uri}),saved?'PUT':'DELETE');
    return {ok:true};
  }
  throw new Error('Unknown request');
}

// Low-frequency SDK reconciliation is a fallback for missed events, not the UI clock.
export async function reconcile(){if(player&&device){try{const s=await player.getCurrentState();update(s)}catch{}}}

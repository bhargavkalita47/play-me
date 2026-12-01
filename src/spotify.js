// Official Spotify OAuth PKCE and Web Playback SDK. No cookies or client secret.
const CLIENT_ID = import.meta.env.VITE_SPOTIFY_CLIENT_ID || 'd52838a8a96e4611b291becab9dfe3e5';
const REDIRECT = location.origin + '/callback';
const SCOPE = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing';
const KEY='playme.spotify.session', PKCE='playme.spotify.pkce';
let tokens=null;
try { tokens=JSON.parse(sessionStorage.getItem(KEY)||'null') } catch {}
let player=null,device=null,latest=null,status='sign in to Spotify',init=null,renew=null;
let generation=0;
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random=()=>base64url(crypto.getRandomValues(new Uint8Array(48)));
function store(t){tokens=t;sessionStorage.setItem(KEY,JSON.stringify(t))}
export async function login(){
  const verifier=random(),state=random();
  const challenge=base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  sessionStorage.setItem(PKCE,JSON.stringify({verifier,state,created:Date.now()}));
  location.assign('https://accounts.spotify.com/authorize?'+new URLSearchParams({client_id:CLIENT_ID,response_type:'code',redirect_uri:REDIRECT,scope:SCOPE,state,code_challenge_method:'S256',code_challenge:challenge}));
}
export function logout(){
  generation++;player?.disconnect();player=null;device=null;latest=null;tokens=null;init=null;renew=null;
  sessionStorage.removeItem(KEY);sessionStorage.removeItem(PKCE);sessionStorage.removeItem('play-me-library');status='sign in to Spotify';
}
async function exchange(params){
  const res=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:CLIENT_ID,...params})});
  if(!res.ok)throw new Error('Spotify authorization failed ('+res.status+'). Sign in again.');
  const data=await res.json();
  return {...data,expires_at:Date.now()+data.expires_in*1000};
}
async function access(){
  if(!tokens)throw new Error('Sign in to Spotify first.');
  if(tokens.expires_at>Date.now()+60000)return tokens.access_token;
  if(!tokens.refresh_token){logout();throw new Error('Session expired. Sign in again.')}
  if(!renew){
    const previous=tokens,epoch=generation;
    renew=exchange({grant_type:'refresh_token',refresh_token:previous.refresh_token})
      .then(t=>{if(epoch!==generation)throw new Error('Session closed');store({...t,refresh_token:t.refresh_token||previous.refresh_token});return tokens.access_token})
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
  if(r.status===204)return {};
  const content=await r.text();return content?JSON.parse(content):{};
}
function normalize(t){
  if(!t?.uri)return null;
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
  if(!tokens)return;
  status='connecting browser audio';
  const epoch=generation;
  await sdk();
  if(epoch!==generation)return;
  const p=new window.Spotify.Player({name:'PLAY ME',volume:0.5,getOAuthToken:cb=>{access().then(cb).catch(e=>{status=e.message})}});
  player=p;
  p.addListener('ready',({device_id})=>{if(player===p){device=device_id;status='ready to stream'}});
  p.addListener('not_ready',()=>{if(player===p){device=null;status='browser player offline'}});
  p.addListener('player_state_changed',s=>{if(player===p)latest=s});
  for(const event of ['initialization_error','authentication_error','account_error','playback_error'])p.addListener(event,({message})=>{if(player===p){status=message;if(event!=='playback_error')device=null;}});
  p.addListener('autoplay_failed',()=>{status='Tap play to enable audio'});
  const ok=await p.connect();
  if(!ok)throw new Error('Spotify could not connect this browser.');
}
async function ready(){
  if(!init)init=boot().catch(e=>{status=e.message;});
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
    case 'toggle':if(!latest){await web('/me/player','PUT',{device_ids:[device],play:false});await web('/me/player/play'+suffix(),'PUT')}else await player.togglePlay();break;
    case 'next':await player.nextTrack();break;
    case 'previous':await player.previousTrack();break;
    case 'seek':await player.seek(Math.max(0,Number(value)));break;
    case 'volume':await player.setVolume(Math.min(1,Math.max(0,Number(value)/100)));break;
    case 'shuffle':await web('/me/player/shuffle?state='+Boolean(value)+'&device_id='+encodeURIComponent(device),'PUT');break;
    case 'repeat':if(!['off','context','track'].includes(value))throw new Error('Invalid repeat mode');await web('/me/player/repeat?state='+value+'&device_id='+encodeURIComponent(device),'PUT');break;
    case 'queue':if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(value))throw new Error('Invalid track');await web('/me/player/queue?uri='+encodeURIComponent(value)+'&device_id='+encodeURIComponent(device),'POST');break;
    default:throw new Error('Unknown playback action');
  }
  return {ok:true};
}
export async function api(path,options){
  await ready();
  if(path==='status'){
    if(player&&device){try{latest=await player.getCurrentState()}catch{}}
    const s=latest,track=normalize(s?.track_window?.current_track);
    return {authenticated:!!tokens,connected:!!device,status,track,queue:(s?.track_window?.next_tracks||[]).map(normalize).filter(Boolean),position:s?.position||0,playing:!!s&&!s.paused,shuffle:!!s?.shuffle,repeat:['off','context','track'][s?.repeat_mode||0]||'off'};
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
  throw new Error('Unknown request');
}

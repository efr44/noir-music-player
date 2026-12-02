const $ = s => document.querySelector(s);
const audio = $("#audio");
let tracks = [], playlists = [], current = null, queue = [], queueIndex = -1, lyricsLines = [], currentView = "home";
const placeholder = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="#202923"/><text x="50%" y="53%" text-anchor="middle" font-size="76" fill="#a9c8b3" font-family="Arial">n.</text></svg>');
function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2200)}
function esc(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function api(url,opts={}){const r=await fetch(url,opts);if(!r.ok)throw new Error((await r.text()).slice(0,180));return r.json()}
function cover(t){return t.cover_url || (t.cover_path && t.source==="online" ? t.cover_path : placeholder)}
function trackCard(t){return `<div class="track-card" data-play="${t.id}"><img src="${esc(cover(t))}" onerror="this.src='${placeholder}'"><b>${esc(t.title)}</b><span>${esc(t.artist||"Неизвестный исполнитель")}</span></div>`}
function trackRow(t){return `<div class="track-row" data-play="${t.id}"><img src="${esc(cover(t))}" onerror="this.src='${placeholder}'"><div><b>${esc(t.title)}</b><span>${esc(t.artist||"Неизвестный исполнитель")}</span></div><span>${esc(t.album||"—")}</span><button class="row-action fav-btn" data-fav="${t.id}" title="В избранное">${t.favorite?"♥":"♡"}</button><button class="row-action" data-add="${t.id}" title="В плейлист">＋</button></div>`}
function playlistCard(p){return `<div class="playlist-card" data-pl="${p.id}"><div class="playlist-symbol">▧</div><b>${esc(p.name)}</b><span>${p.count} треков</span></div>`}
async function refresh(){
  [tracks,playlists]=await Promise.all([api("/api/tracks"),api("/api/playlists")]);
  $("#recentGrid").innerHTML=tracks.slice(0,6).map(trackCard).join("")||'<p class="muted">Здесь пока пусто. Добавь первый трек.</p>';
  $("#libraryList").innerHTML=tracks.map(trackRow).join("")||'<p class="muted">Библиотека пока пуста.</p>';
  $("#homePlaylists").innerHTML=playlists.slice(0,4).map(playlistCard).join("")||'<p class="muted">Создай свой первый плейлист.</p>';
  $("#playlistGrid").innerHTML=playlists.map(playlistCard).join("")||'<p class="muted">Плейлистов пока нет.</p>';
  $("#favoriteList").innerHTML=tracks.filter(t=>t.favorite).map(trackRow).join("")||'<p class="muted">В избранном пока пусто.</p>';
}
function show(view){
  currentView=view;
  ["homeView","libraryView","playlistsView","favoritesView","playlistDetail","nowPlayingView"].forEach(id=>$("#"+id).classList.add("hidden"));
  const map={home:"homeView",library:"libraryView",playlists:"playlistsView",favorites:"favoritesView"};
  $("#"+(map[view]||view)).classList.remove("hidden");
  document.querySelectorAll(".nav").forEach(n=>n.classList.toggle("active",n.dataset.view===view));
  $("#crumb").textContent=({home:"Главная",library:"Библиотека",playlists:"Плейлисты",favorites:"Избранное",playlistDetail:"Плейлист",nowPlayingView:"Сейчас играет"})[view]||"NOIR";
}
async function playTrack(t,list=tracks){
  current=t;queue=list;queueIndex=list.findIndex(x=>x.id===t.id);
  audio.src=t.audio_url;audio.play().catch(()=>toast("Не удалось воспроизвести аудио. Проверь ссылку или формат."));
  $("#miniTitle").textContent=t.title;$("#miniArtist").textContent=t.artist||"Неизвестный исполнитель";
  $("#miniCover").src=cover(t);$("#bigCover").src=cover(t);$("#lyricsTitle").textContent=t.title;
  $("#likeCurrent").textContent=t.favorite?"♥":"♡";
  $("#play").textContent="Ⅱ";show("nowPlayingView");await loadLyrics(t);
}
async function loadLyrics(t){
  $("#lyricsBox").innerHTML='<p class="muted">Для этого трека нет текста .lrc.</p>';lyricsLines=[];
  if(!t.lyrics_url)return;
  try{
    const raw=await (await fetch(t.lyrics_url)).text();
    lyricsLines=raw.split(/\r?\n/).map(line=>{
      const m=[...line.matchAll(/\[(\d{2}):(\d{2})(?:[.:](\d{2,3}))?\]/g)];
      const text=line.replace(/(\[[0-9:.]+\])/g,"").trim();
      return m.map(x=>({time:Number(x[1])*60+Number(x[2])+Number((x[3]||"0").padEnd(3,"0"))/1000,text})).filter(x=>x.text);
    }).flat().sort((a,b)=>a.time-b.time);
    $("#lyricsBox").innerHTML=lyricsLines.length?lyricsLines.map((l,i)=>`<div class="lyric-line" data-line="${i}">${esc(l.text)}</div>`).join(""):'<p class="muted">Не удалось распознать LRC-файл.</p>';
  }catch(e){console.warn(e)}
}
function formatTime(s){if(!isFinite(s))return"0:00";return Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0")}
audio.addEventListener("timeupdate",()=>{
  const d=audio.duration||0;$("#seek").value=d?audio.currentTime/d*100:0;
  $("#elapsed").textContent=formatTime(audio.currentTime);$("#duration").textContent=formatTime(d);
  if(lyricsLines.length){let idx=-1;for(let i=0;i<lyricsLines.length;i++)if(lyricsLines[i].time<=audio.currentTime)idx=i;
    document.querySelectorAll(".lyric-line").forEach((el,i)=>el.classList.toggle("active",i===idx));
    const active=document.querySelector(".lyric-line.active");if(active)active.scrollIntoView({block:"center",behavior:"smooth"});
  }
});
audio.addEventListener("ended",()=>next());
$("#play").onclick=()=>{if(!audio.src)return;if(audio.paused)audio.play();else audio.pause();$("#play").textContent=audio.paused?"▶":"Ⅱ"};
audio.addEventListener("play",()=>$("#play").textContent="Ⅱ");audio.addEventListener("pause",()=>$("#play").textContent="▶");
$("#seek").oninput=e=>{if(audio.duration)audio.currentTime=audio.duration*e.target.value/100};
$("#volume").oninput=e=>audio.volume=e.target.value;
function next(){if(queue.length){queueIndex=(queueIndex+1)%queue.length;playTrack(queue[queueIndex],queue)}}
function prev(){if(audio.currentTime>3){audio.currentTime=0;return}if(queue.length){queueIndex=(queueIndex-1+queue.length)%queue.length;playTrack(queue[queueIndex],queue)}}
$("#next").onclick=next;$("#prev").onclick=prev;
document.body.addEventListener("click",async e=>{
  const play=e.target.closest("[data-play]");if(play){const t=tracks.find(x=>x.id===play.dataset.play);if(t)playTrack(t,tracks);return}
  const fav=e.target.closest("[data-fav]");if(fav){await api("/api/favorites/"+fav.dataset.fav,{method:"POST"});await refresh();if(current&&current.id===fav.dataset.fav){current.favorite=!current.favorite;$("#likeCurrent").textContent=current.favorite?"♥":"♡"}return}
  const add=e.target.closest("[data-add]");if(add){if(!playlists.length){toast("Сначала создай плейлист");return}const p=prompt("Введи номер плейлиста:\n"+playlists.map((x,i)=>`${i+1}. ${x.name}`).join("\n"));const chosen=playlists[Number(p)-1];if(chosen){await api(`/api/playlists/${chosen.id}/tracks/${add.dataset.add}`,{method:"POST"});toast("Добавлено в "+chosen.name)}return}
  const pl=e.target.closest("[data-pl]");if(pl){const p=playlists.find(x=>x.id===pl.dataset.pl);if(!p)return;const list=await api(`/api/playlists/${p.id}/tracks`);$("#playlistName").textContent=p.name;$("#playlistTrackList").innerHTML=list.map(trackRow).join("")||'<p class="muted">В плейлисте пока нет песен.</p>';show("playlistDetail");return}
  const go=e.target.closest("[data-go]");if(go)show(go.dataset.go);
});
document.querySelectorAll(".nav").forEach(n=>n.onclick=()=>show(n.dataset.view));
$("#createPlaylist").onclick=$("#createPlaylist").onclick=async()=>{const name=prompt("Название плейлиста:");if(name?.trim()){await api("/api/playlists",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name})});await refresh();toast("Плейлист создан")}};
$("#backPlaylists").onclick=()=>show("playlists");$("#backFromNow").onclick=()=>show("library");$("#showLyrics").onclick=()=>show("nowPlayingView");
$("#likeCurrent").onclick=async()=>{if(!current)return;const r=await api("/api/favorites/"+current.id,{method:"POST"});current.favorite=r.favorite;$("#likeCurrent").textContent=r.favorite?"♥":"♡";await refresh()};
function openUpload(){$("#uploadModal").classList.remove("hidden")}
$("#openUpload").onclick=$("#heroAdd").onclick=$("#libraryAdd").onclick=openUpload;
$("#closeUpload").onclick=()=>$("#uploadModal").classList.add("hidden");
document.querySelectorAll(".tab").forEach(tab=>tab.onclick=()=>{
  document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===tab));
  $("#localForm").classList.toggle("hidden",tab.dataset.tab!=="localForm");$("#onlineForm").classList.toggle("hidden",tab.dataset.tab!=="onlineForm");
});
$("#localForm").onsubmit=async e=>{
  e.preventDefault();const fd=new FormData(e.target);
  try{await api("/api/tracks/upload",{method:"POST",body:fd});e.target.reset();$("#uploadModal").classList.add("hidden");await refresh();toast("Трек добавлен")}
  catch(err){toast("Ошибка: "+err.message)}
};
$("#onlineForm").onsubmit=async e=>{
  e.preventDefault();const f=new FormData(e.target),body=Object.fromEntries(f.entries());
  try{await api("/api/tracks/online",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});e.target.reset();$("#uploadModal").classList.add("hidden");await refresh();toast("Ссылка добавлена")}
  catch(err){toast("Ошибка: "+err.message)}
};
$("#search").oninput=e=>{const q=e.target.value.toLowerCase();$("#libraryList").innerHTML=tracks.filter(t=>(t.title+" "+t.artist+" "+t.album).toLowerCase().includes(q)).map(trackRow).join("")};
$("#backFromNow").onclick=()=>show("library");
refresh().catch(e=>toast("Не удалось загрузить библиотеку: "+e.message));

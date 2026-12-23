const STORAGE_KEY='tabbycatSongsV1';
const V1_KEY='localSongbookV1';
const MOM_COVER_PACK_KEY='tabbycatMomCoverPackV1';
const WATCH_SCAN_KEY='songbookWatchLastScanV2';
const DB_NAME='TabbycatHandlesV1';
const makeId=()=>{try{if(globalThis.crypto?.randomUUID)return crypto.randomUUID()}catch(e){} return 'song-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10)};
const $=s=>document.querySelector(s);
const NOTE_ORDER=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const FLAT_TO_SHARP={'Db':'C#','Eb':'D#','Gb':'F#','Ab':'G#','Bb':'A#'};
const SECTION_RE=/^\s*\[(Intro|Verse|Chorus|Bridge|Pre[- ]?Chorus|Outro|Solo|Instrumental|Interlude|Break|Refrain)([^\]]*)\](.*)$/i;
const TAB_RE=/^\s*(?:[eEBGDA]\|)|\|[-0-9hHpPbBrRsSxX\\/().~^]+\|?/;
const CHORD_RE=/^[A-G](?:#|b)?(?:(?:maj|min|m|dim|aug|sus|add|no|\+|°|ø)?\d*(?:[#b+\-]\d+)*){0,2}(?:\([^)]*\))?(?:\/[A-G](?:#|b)?)?$/i;
const NON_CHORD_OK_RE=/^(?:x\d+|\(x\d+\)|N\.?C\.?|[-–—|:]+)$/i;
// ==PARSER-START== pure functions, no DOM access (tested in Node)
const KNOWN_EXT_RE=/\.(?:txt|text|cho|crd|chopro|chordpro|pro|md)$/i;
const HEADER_RE=/^\s*(title|artist|key|capo|tuning)\s*:\s*(.*?)\s*$/i;
const BARE_TAG_RE=/^\s*\[([^\]\n]+)\]\s*$/;
const NC_RE=/^N\.?C\.?$/i;
const NOTE_RE=/^\s*\([^)]{3,}\)\s*$/;
const expandTabs=s=>String(s).replace(/\t/g,'    ');
function tokenizeNonspace(line){return line.match(/\S+/g)||[];}
function isChordToken(tok){const x=String(tok).replace(/[,.]$/,'');return /^[A-G]/.test(x)&&CHORD_RE.test(x);}
function isChordInner(s){const t=String(s).trim();return isChordToken(t)||NC_RE.test(t);}
function isChordLine(line){
  if(!line.trim()||SECTION_RE.test(line)||TAB_RE.test(line))return false;
  const toks=tokenizeNonspace(line); if(!toks.length)return false;
  let chords=0, bad=0;
  toks.forEach(t=>{if(isChordToken(t))chords++;else if(!NON_CHORD_OK_RE.test(t))bad++;});
  return chords>=1 && bad===0;
}

/* Imported filename -> clean title. "chords.In My Own Way.txt" -> "In My Own Way".
   Only known text extensions are stripped, so "chords.Home" keeps "Home". */
function cleanImportName(name){
  let s=String(name||'').replace(/^.*[\\/]/,'').trim(),prev;
  do{prev=s;s=s.replace(KNOWN_EXT_RE,'').trim().replace(/^chords\.\s*/i,'').trim();}while(s!==prev);
  return s;
}
function metadataFromFilename(name){
  const base=cleanImportName(name); if(/^lyrics_tmp(?:[\s_\-()0-9.]*)?$/i.test(base))return {title:'',artist:''};
  const parts=base.split(/\s+-\s+/); if(parts.length===2)return {artist:parts[0].trim(),title:parts[1].trim()}; return {title:base,artist:''};
}

/* Leading Title/Artist/Key/Capo/Tuning lines. Title/Artist/Key/Capo move into fields;
   a Tuning line stays in the body (shown as a note) so nothing is lost. */
function splitHeaders(lines){
  const meta={}, kept=[]; let i=0;
  for(;i<lines.length;i++){
    const ln=lines[i];
    if(!ln.trim())continue;
    const m=ln.match(HEADER_RE); if(!m)break;
    const k=m[1].toLowerCase();
    if(k==='tuning'){kept.push('Tuning: '+m[2]);if(!meta.tuning)meta.tuning=m[2];continue;}
    if(m[2]&&!(k in meta))meta[k]=m[2];
  }
  return {meta,rest:kept.length?[...kept,'',...lines.slice(i)]:lines.slice(i)};
}

/* Inline ChordPro: "[D]word" -> segments {c:chord,l:lyric up to next chord}. Brackets that are not
   chords stay in the lyric text and are counted in stray. */
function inlineSegments(line){
  const segs=[]; let cur={c:'',l:''}, last=0, found=0, stray=0, m; const re=/\[([^\]\n]*)\]/g;
  while((m=re.exec(line))){
    if(isChordInner(m[1])){cur.l+=line.slice(last,m.index);segs.push(cur);cur={c:m[1].trim(),l:''};last=re.lastIndex;found++;}
    else stray++;
  }
  cur.l+=line.slice(last); segs.push(cur);
  if(segs.length&&!segs[0].c&&!segs[0].l)segs.shift();
  return {segs,found,stray};
}
/* Stacked: chord line over lyric line -> same segments, cut at each chord's column. */
function pairSegments(chordLine,lyricLine){
  const cl=expandTabs(chordLine), ly=expandTabs(lyricLine).replace(/\s+$/,'');
  const marks=[]; const re=/\S+/g; let m; while((m=re.exec(cl)))marks.push({c:m[0],i:m.index});
  const segs=[]; if(marks[0].i>0)segs.push({c:'',l:ly.slice(0,marks[0].i)});
  marks.forEach((mk,k)=>segs.push({c:mk.c,l:ly.slice(mk.i,k+1<marks.length?marks[k+1].i:ly.length)}));
  return segs;
}
function isLyricCandidate(line){
  if(line===undefined||!line.trim())return false;
  if(SECTION_RE.test(line)||TAB_RE.test(line)||isChordLine(line))return false;
  const bare=line.match(BARE_TAG_RE); if(bare&&!isChordInner(bare[1]))return false;
  return inlineSegments(line).found===0;
}
function pairBlock(segs,src){
  if(!segs.some(s=>s.l.trim()))return {type:'chords',text:segs.map(s=>s.c).filter(Boolean).join('  ')};
  return {type:'pair',segs,src};
}

/* body text -> blocks. Never drops a line. */
function parseSong(body){
  const lines=String(body||'').replace(/^\uFEFF/,'').split(/\r?\n/);
  const blocks=[], stats={stacked:0,inline:0,chordOnly:0,stray:0}; let head=true;
  for(let i=0;i<lines.length;i++){
    const raw=lines[i];
    if(head){
      if(HEADER_RE.test(raw)){blocks.push({type:'note',text:raw.trim()});continue;}
      if(!raw.trim()){blocks.push({type:'blank'});continue;}
      head=false;
    }
    if(!raw.trim()){blocks.push({type:'blank'});continue;}
    const sec=raw.match(SECTION_RE);
    if(sec){blocks.push({type:'section',text:'['+sec[1]+sec[2]+']'+(sec[3]||'')});continue;}
    const bare=raw.match(BARE_TAG_RE);
    if(bare&&!isChordInner(bare[1])){blocks.push({type:'section',text:'['+bare[1].trim()+']'});continue;}
    if(TAB_RE.test(raw)){blocks.push({type:'tab',text:raw});continue;}
    if(isChordLine(raw)){
      if(isLyricCandidate(lines[i+1])){blocks.push(pairBlock(pairSegments(raw,lines[i+1]),'stacked'));stats.stacked++;stats.stray+=inlineSegments(lines[i+1]).stray;i++;}
      else{blocks.push({type:'chords',text:raw});stats.chordOnly++;}
      continue;
    }
    const inl=inlineSegments(raw); stats.stray+=inl.stray;
    if(inl.found){const b=pairBlock(inl.segs,'inline');blocks.push(b);if(b.type==='pair')stats.inline++;else stats.chordOnly++;continue;}
    blocks.push({type:NOTE_RE.test(raw)?'note':'lyric',text:raw});
  }
  return {blocks,stats};
}
function firstChord(body){
  for(const b of parseSong(body).blocks){
    let t='';
    if(b.type==='chords')t=tokenizeNonspace(b.text).find(isChordToken)||'';
    else if(b.type==='pair')t=(b.segs.find(s=>s.c&&isChordToken(s.c))||{}).c||'';
    if(t)return t.match(/^[A-G][#b]?/)?.[0]||'';
  }
  return '';
}

/* Whole imported file -> fields + body + short messages for the import dialog. */
function parseImport(raw,fileName){
  const text=String(raw||'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const {meta,rest}=splitHeaders(text.split('\n'));
  const body=rest.map(l=>l.replace(/\s+$/,'')).join('\n').replace(/^\n+|\n+$/g,'');
  const fn=metadataFromFilename(fileName||'');
  const {stats}=parseSong(body);
  const capoNum=meta.capo==null?'':((String(meta.capo).match(/\d+/)||[''])[0]);
  const read=['Title','Artist','Key','Capo'].filter(k=>meta[k.toLowerCase()]);
  const warnings=[];
  if(!meta.title)warnings.push('No Title: header, used the filename.');
  if(!meta.artist)warnings.push(fn.artist?'No Artist: header, used the filename.':'No Artist: header, artist left blank.');
  if(stats.stacked&&stats.inline)warnings.push(`Mixed formatting: ${stats.stacked} stacked and ${stats.inline} [bracket] lines. Both are shown.`);
  if(!stats.stacked&&!stats.inline&&!stats.chordOnly)warnings.push('No chords detected. Imported as plain text.');
  if(stats.stray)warnings.push(`${stats.stray} [bracket] tag${stats.stray>1?'s':''} are not chords. Left as text.`);
  return {
    body, title:meta.title||fn.title||'', artist:meta.artist||fn.artist||'',
    key:meta.key||firstChord(body), capo:capoNum||'0',
    info:read.length?'Read from file: '+read.join(', ')+'.':'', warnings, stats
  };
}
// ==PARSER-END==
const defaultSongs=[{id:makeId(),title:'Example song',artist:'',key:'C',capo:'0',tags:['demo'],source:'',body:'[Verse 1]\nC              G\nPlain text stays plain text\nAm             F\nChords live above the words\n\n[Chorus]\nC       G       F\nStage mode, scroll, and play'}];

function momCoverSongs(){
  const source='Tabbycat Mom Covers pack';
  const tags=['mom-cover','practice'];
  return [
    {
      id:makeId(),title:'Ripple',artist:'Grateful Dead',key:'G',capo:'0',tags:[...tags],source,format:'plain',
      body:'[Intro]\nG C G D\n\n[Verse]\nG C G C\nG D C G\n\n[Refrain]\nAm D C G\nA7 D\n\n[Verse]\nG C G C\nG D C G\n\n[Outro]\nG C G D G\n\n(Keep it loose and warm. Start with one easy down-strum per beat, then add a light boom-chuck feel.)'
    },
    {
      id:makeId(),title:'Beautiful Day',artist:'U2',key:'A',capo:'0',tags:[...tags],source,format:'plain',
      body:'[Intro]\nA Bm D G D A\n\n[Verse]\nA Bm D G D A\n\n[Chorus]\nA Bm D G D A\n\n[Bridge]\nF#m G D A\nF#m G D A\n\n[Interlude]\nEm D A\n\n[Chorus]\nA Bm D G D A\n\n(Play the verse lightly and let the chorus open up. If the vocal sits too high, use Tabbycat transpose.)'
    },
    {
      id:makeId(),title:'Stand',artist:'R.E.M.',key:'E',capo:'0',tags:[...tags],source,format:'plain',
      body:'[Intro]\nE A B A\n\n[Verse]\nE A E A\nE B A B\n\n[Chorus]\nE A B A\nE A B\n\n[Bridge]\nF# B C# B\n\n[Outro]\nG# C# D# C#\n\n(Keep the rhythm bright and clipped. The late key changes are optional while learning.)'
    },
    {
      id:makeId(),title:'Your Love Oh Lord',artist:'Third Day',key:'G',capo:'0',tags:[...tags],source,format:'plain',
      body:'[Intro]\nG C D/F# Em7\n\n[Verse]\nG C D/F# Em7\nG C D/F# Em7\n\n[Chorus]\nD C G\nD C G\nD C Am7 D\n\n[Verse]\nG C D/F# Em7\n\n[Chorus]\nD C G\nD C G\nD C Am7 D\n\n(Works well with a gentle steady strum or a simple thumb-led picking pattern.)'
    },
    {
      id:makeId(),title:"I've Always Loved You",artist:'Third Day',key:'E',capo:'4',tags:[...tags],source,format:'plain',
      body:'[Intro]\nC G F C\n\n[Verse]\nC G F C\nC G F\n\n[Chorus]\nC G Am7 F\nC G F\n\n[Bridge]\nAm7 G F\nAm7 G F\n\n[Chorus]\nC G Am7 F\nC G F C\n\n(Capo 4, play C-shape chords. Keep this one soft and direct.)'
    }
  ];
}
function installMomCoverPack(existing){
  try{
    if(localStorage.getItem(MOM_COVER_PACK_KEY)==='1')return existing;
    const norm=s=>String(s||'').trim().toLowerCase();
    const additions=momCoverSongs().filter(candidate=>!existing.some(song=>norm(song.title)===norm(candidate.title)&&norm(song.artist)===norm(candidate.artist)));
    const next=[...additions,...existing];
    localStorage.setItem(STORAGE_KEY,JSON.stringify(next));
    localStorage.setItem(MOM_COVER_PACK_KEY,'1');
    return next;
  }catch(e){return existing;}
}

const TITLE_BACKUP_KEY='tabbycatSongsPreTitleCleanV1';
function cleanStoredTitles(list){
  try{
    const dirty=list.filter(s=>/^\s*chords\./i.test(s.title||''));
    if(!dirty.length)return list;
    if(!localStorage.getItem(TITLE_BACKUP_KEY))localStorage.setItem(TITLE_BACKUP_KEY,JSON.stringify(list));
    dirty.forEach(s=>{const t=cleanImportName(s.title);if(t)s.title=t;});
    localStorage.setItem(STORAGE_KEY,JSON.stringify(list));
  }catch(e){}
  return list;
}
const HEADER_BACKUP_KEY='tabbycatSongsPreHeaderLiftV1';
function liftStoredHeaders(list){
  /* imported songs saved before header parsing: move Title/Artist/Key/Capo lines out of the body into the fields (backup first) */
  try{
    const todo=[];
    list.forEach(s=>{
      if(!(s.tags||[]).includes('imported')||!s.body)return;
      const {meta,rest}=splitHeaders(s.body.split(/\r?\n/));
      if(['title','artist','key','capo'].some(k=>meta[k]))todo.push({s,meta,rest});
    });
    if(!todo.length)return list;
    if(!localStorage.getItem(HEADER_BACKUP_KEY))localStorage.setItem(HEADER_BACKUP_KEY,JSON.stringify(list));
    todo.forEach(({s,meta,rest})=>{
      const detected=firstChord(s.body);
      if(meta.key&&(!s.key||s.key===detected))s.key=meta.key;
      if(meta.artist&&!s.artist)s.artist=meta.artist;
      const cn=(String(meta.capo||'').match(/\d+/)||[''])[0];
      if(cn&&(!s.capo||s.capo==='0'))s.capo=cn;
      s.body=rest.join('\n').replace(/^\n+/,'');
    });
    localStorage.setItem(STORAGE_KEY,JSON.stringify(list));
  }catch(e){}
  return list;
}
let songs=liftStoredHeaders(cleanStoredTitles(installMomCoverPack(loadSongs()))); let currentId=songs[0]?.id||null; let transpose=0; let scrollTimer=null; let songSize=21; let pendingImport=null; let watchHandle=null; let watchTimer=null; let importQueue=[]; let toastTimer=null;
const songList=$('#songList'), search=$('#search'), titleInput=$('#titleInput'), artistInput=$('#artistInput'), keyInput=$('#keyInput'), capoInput=$('#capoInput'), tagsInput=$('#tagsInput'), bodyInput=$('#bodyInput'), viewTitle=$('#viewTitle'), viewMeta=$('#viewMeta'), sheet=$('#sheet'), sourceLine=$('#sourceLine');

function loadSongs(){
  try{const raw=localStorage.getItem(STORAGE_KEY);if(raw){const p=JSON.parse(raw);if(Array.isArray(p))return p;}}
  catch(e){}
  try{const old=localStorage.getItem(V1_KEY);if(old){const p=JSON.parse(old);if(Array.isArray(p)&&p.length){return p.map(s=>({...s,body:convertChordProToPlain(s.body||''),source:s.source||'',format:'plain'}));}}}
  catch(e){}
  return defaultSongs;
}
function convertChordProToPlain(body){
  if(!body.includes('[')) return body;
  const out=[];
  for(const line of body.split(/\r?\n/)){
    const sec=line.trim().match(/^\{([^}:]+)(?::([^}]+))?\}$/); if(sec){out.push('['+(sec[2]||sec[1]).replace(/-/g,' ')+']');continue;}
    if(!line.includes('[')){out.push(line);continue;}
    let lyric='', chordLine='', cursor=0; const re=/\[([^\]]+)\]/g; let m;
    while((m=re.exec(line))){const text=line.slice(cursor,m.index);lyric+=text; while(chordLine.length<lyric.length) chordLine+=' '; chordLine+=m[1]; cursor=re.lastIndex;}
    lyric+=line.slice(cursor); out.push(chordLine.replace(/\s+$/,'')); out.push(lyric);
  }
  return out.join('\n');
}
function persist(){localStorage.setItem(STORAGE_KEY,JSON.stringify(songs));}
function esc(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function current(){return songs.find(s=>s.id===currentId)||null;}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),2200);}

function transposeChord(chord,steps){
  if(!chord||steps===0||NON_CHORD_OK_RE.test(chord)) return chord;
  return chord.split('/').map((part,idx)=>{
    if(idx>0 && !/^[A-G][#b]?$/.test(part)) return part;
    const m=part.match(/^([A-G])([#b]?)(.*)$/i); if(!m)return part;
    let root=m[1].toUpperCase()+(m[2]||''); root=FLAT_TO_SHARP[root]||root; const i=NOTE_ORDER.indexOf(root); if(i<0)return part;
    return NOTE_ORDER[(i+steps+120)%12]+m[3];
  }).join('/');
}
function transposeChordLine(line){return line.replace(/\S+/g,t=>isChordToken(t)?transposeChord(t,transpose):t);}
function chordShown(c){return isChordToken(c)?transposeChord(c,transpose):c;}
function groupSegs(segs){
  /* wrap unit = one word (chord rides on the first word under it); pieces of a word split by a mid-word chord stay glued */
  const atoms=[];
  segs.forEach(s=>{const toks=s.l.match(/\S+\s*|\s+/g)||[];if(!toks.length)atoms.push({c:s.c,l:''});else toks.forEach((t,k)=>atoms.push({c:k?'':s.c,l:t}));});
  const groups=[];let g=null;
  atoms.forEach((a,i)=>{const prev=atoms[i-1];
    const joins=g&&prev&&prev.l!==''&&!/\s$/.test(prev.l)&&a.l!==''&&!/^\s/.test(a.l);
    if(joins)g.push(a);else{g=[a];groups.push(g);}
  });
  return groups;
}
function mk(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
function renderBlock(b){
  const d=mk('div','sheet-line');
  switch(b.type){
    case 'blank':d.classList.add('blank');d.textContent=' ';break;
    case 'section':d.classList.add('section');d.textContent=b.text;break;
    case 'tab':d.classList.add('tab');d.textContent=b.text;break;
    case 'note':d.classList.add('note');d.textContent=b.text;break;
    case 'chords':d.classList.add('chords');d.textContent=transposeChordLine(expandTabs(b.text));break;
    case 'pair':
      d.classList.add('pair');
      groupSegs(b.segs).forEach(g=>{const grp=mk('span','grp');g.forEach(s=>{const seg=mk('span','seg');seg.appendChild(mk('span',s.c?'ch':'ch e',s.c?chordShown(s.c):'\u00A0'));seg.appendChild(mk('span','ly',s.l||'\u00A0'));grp.appendChild(seg);});d.appendChild(grp);});
      break;
    default:d.textContent=b.text;
  }
  return d;
}
function renderBody(body){sheet.innerHTML='';parseSong(body).blocks.forEach(b=>sheet.appendChild(renderBlock(b)));}
function renderList(){
  const q=search.value.trim().toLowerCase();songList.innerHTML='';
  songs.filter(s=>!q||`${s.title} ${s.artist} ${(s.tags||[]).join(' ')}`.toLowerCase().includes(q)).forEach(s=>{
    const b=document.createElement('button');b.className='song-item'+(s.id===currentId?' active':'');b.innerHTML=`<strong>${esc(s.title||'Untitled')}</strong><span>${esc([s.artist,s.key&&'Key '+s.key].filter(Boolean).join(' · '))}</span>`;b.onclick=()=>{currentId=s.id;transpose=0;loadCurrent();};songList.appendChild(b);
  });
}
/* chart written by AI, not edited or confirmed yet (linkBody is the text as it arrived, see link-import.js) */
function isUncheckedGuess(s){return s.linkBody!==undefined&&s.linkBody===s.body&&!s.linkChecked;}
function renderViewer(){const s=current();if(!s)return;viewTitle.textContent=s.title||'Untitled';const meta=[];if(s.artist)meta.push(s.artist);if(s.key)meta.push(`Key ${transposeChord(s.key,transpose)}`);if(s.capo&&s.capo!=='0')meta.push(`Capo ${s.capo}`);if(s.tags?.length)meta.push(s.tags.join(' · '));viewMeta.textContent=meta.join('  •  ');renderBody(s.body||'');$('#guessNote').classList.toggle('hidden',!isUncheckedGuess(s));sourceLine.textContent=s.source?'Imported from '+s.source:'';}
function loadCurrent(){const s=current();if(!s){viewTitle.textContent='No song';viewMeta.textContent='';$('#guessNote').classList.add('hidden');sheet.innerHTML='<div style="color:var(--muted)">Import or create a song.</div>';[titleInput,artistInput,keyInput,capoInput,tagsInput,bodyInput].forEach(el=>{el.value='';});sourceLine.textContent='';renderList();return;}titleInput.value=s.title||'';artistInput.value=s.artist||'';keyInput.value=s.key||'';capoInput.value=s.capo||'';tagsInput.value=(s.tags||[]).join(', ');bodyInput.value=s.body||'';renderViewer();renderList();updateTransposeLabel();}
function saveCurrent(){const s=current();if(!s)return;s.title=titleInput.value.trim()||'Untitled';s.artist=artistInput.value.trim();s.key=keyInput.value.trim();s.capo=capoInput.value.trim();s.tags=tagsInput.value.split(',').map(x=>x.trim()).filter(Boolean);s.body=bodyInput.value;persist();renderViewer();renderList();}
function updateTransposeLabel(){$('#transposeLabel').textContent=`Transpose ${transpose>0?'+':''}${transpose}`;}

const NOT_TEXT_RE=/\.(?:pdf|docx?|rtf|png|jpe?g|gif|webp|heic|zip|json|mp3|wav|m4a|mp4|mov|html?|csv)$/i;
async function queueTextFile(file,sourceLabel){
  if(!file)return;
  const looksText=!NOT_TEXT_RE.test(file.name)&&!/^(?:image|audio|video)\//.test(file.type)&&!/^application\/(?:pdf|zip|json|msword|vnd\.)/.test(file.type);
  if(!looksText){toast('Skipped '+file.name+': not a text file.');return;}
  const raw=await file.text();
  if(raw.includes('\u0000')){toast('Skipped '+file.name+': not a text file.');return;}
  const p=parseImport(raw,file.name);
  importQueue.push({body:p.body,fileName:file.name,source:sourceLabel||file.name,title:p.title,artist:p.artist,key:p.key,capo:p.capo,info:p.info,warnings:p.warnings});
  if(!pendingImport)showNextImport();
}
function showNextImport(){
  pendingImport=importQueue.shift()||null;if(!pendingImport)return;
  $('#importFileLabel').textContent=pendingImport.fileName;$('#importTitle').value=pendingImport.title||'';$('#importArtist').value=pendingImport.artist||'';$('#importKey').value=pendingImport.key||'';$('#importCapo').value=pendingImport.capo||'0';
  const wb=$('#importWarn');wb.innerHTML='';
  if(pendingImport.info)wb.appendChild(mk('div','info',pendingImport.info));
  (pendingImport.warnings||[]).forEach(w=>wb.appendChild(mk('div','warn',w)));
  wb.classList.toggle('hidden',!wb.children.length);
  $('#importModal').classList.remove('hidden');setTimeout(()=>($('#importTitle').value?$('#importArtist'):$('#importTitle')).focus(),40);
}
function closeImport(){pendingImport=null;$('#importModal').classList.add('hidden');if(importQueue.length)showNextImport();}
function confirmImport(){
  if(!pendingImport)return;const s={id:makeId(),title:$('#importTitle').value.trim()||'Untitled Import',artist:$('#importArtist').value.trim(),key:$('#importKey').value.trim(),capo:$('#importCapo').value.trim(),tags:['imported'],source:pendingImport.source||pendingImport.fileName,format:'plain',body:pendingImport.body,importedAt:new Date().toISOString()};songs.unshift(s);currentId=s.id;transpose=0;persist();closeImport();loadCurrent();toast('Added to Tabbycat.');
}

$('#newSongBtn').onclick=()=>{const s={id:makeId(),title:'Untitled',artist:'',key:'',capo:'0',tags:[],source:'',format:'plain',body:'[Verse 1]\nC                 G\nStart typing here…'};songs.unshift(s);currentId=s.id;transpose=0;persist();loadCurrent();titleInput.focus();titleInput.select();};
$('#guessOk').onclick=()=>{const s=current();if(!s)return;s.linkChecked=true;persist();renderViewer();};
$('#saveBtn').onclick=()=>{saveCurrent();toast('Saved.');};
$('#deleteBtn').onclick=()=>{const s=current();if(!s)return;if(!confirm(`Delete “${s.title}”?`))return;songs=songs.filter(x=>x.id!==s.id);currentId=songs[0]?.id||null;persist();loadCurrent();};
search.oninput=renderList;
let persistDelay=null;
function queuePersist(){clearTimeout(persistDelay);persistDelay=setTimeout(flushPersist,350);}
function flushPersist(){if(persistDelay===null)return;clearTimeout(persistDelay);persistDelay=null;persist();}
/* Several Tabbycat tabs can be open (the Shortcut opens links in new ones). Pick up songs saved by another tab,
   and only write on the way out when this tab has unsaved typing, so an old tab cannot overwrite newer songs. */
function syncFromStorage(){
  if(persistDelay!==null)return;
  let raw,next;try{raw=localStorage.getItem(STORAGE_KEY);next=JSON.parse(raw||'null');}catch(e){return;}
  if(!Array.isArray(next)||raw===JSON.stringify(songs))return;
  songs=next;if(!current()){currentId=songs[0]?.id||null;transpose=0;}loadCurrent();
}
window.addEventListener('storage',e=>{if(e.key===STORAGE_KEY)syncFromStorage();});
window.addEventListener('pageshow',syncFromStorage);
document.addEventListener('visibilitychange',()=>document.hidden?flushPersist():syncFromStorage());
window.addEventListener('pagehide',flushPersist);window.addEventListener('beforeunload',flushPersist);
bodyInput.addEventListener('input',()=>{const s=current();if(s){s.body=bodyInput.value;renderViewer();queuePersist();}});
[titleInput,artistInput,keyInput,capoInput,tagsInput].forEach(el=>el.addEventListener('input',()=>{const s=current();if(!s)return;s.title=titleInput.value;s.artist=artistInput.value;s.key=keyInput.value;s.capo=capoInput.value;s.tags=tagsInput.value.split(',').map(x=>x.trim()).filter(Boolean);renderViewer();renderList();queuePersist();}));
$('#transposeDown').onclick=()=>{transpose--;renderViewer();updateTransposeLabel();};$('#transposeUp').onclick=()=>{transpose++;renderViewer();updateTransposeLabel();};$('#resetTranspose').onclick=()=>{transpose=0;renderViewer();updateTransposeLabel();};
$('#stageBtn').onclick=()=>{document.body.classList.toggle('stage');$('#stageBtn').textContent=document.body.classList.contains('stage')?'Exit stage':'Stage';scroller().scrollTo({top:0,behavior:'smooth'});};
$('#smallerBtn').onclick=()=>{songSize=Math.max(13,songSize-1);document.documentElement.style.setProperty('--song-size',songSize+'px');};$('#largerBtn').onclick=()=>{songSize=Math.min(38,songSize+1);document.documentElement.style.setProperty('--song-size',songSize+'px');};
/* Auto-scroll keeps its own fractional position: Safari rounds scroll offsets to whole pixels, so small
   scrollBy() steps never move the page there. Touch and momentum win; scrolling resumes from wherever they leave off. */
let scrollTouching=false;
['touchstart','touchend','touchcancel'].forEach(t=>window.addEventListener(t,e=>{scrollTouching=e.touches.length>0;},{passive:true}));
/* Phones scroll inside .main so Safari's bars never resize the page; wider screens scroll the window. */
function scroller(){return window.matchMedia('(max-width:760px)').matches?$('.main'):document.scrollingElement;}
function stopScroll(){if(scrollTimer){cancelAnimationFrame(scrollTimer);scrollTimer=null;}$('#scrollToggle').textContent='▶ Scroll';}
function startScroll(){
  stopScroll();$('#scrollToggle').textContent='⏸ Pause';
  const el=scroller();let pos=el.scrollTop,seen=pos,last=performance.now();
  const step=now=>{
    const dt=Math.max(0,Math.min(100,now-last))/1000,cur=el.scrollTop;last=now;
    if(scrollTouching||Math.abs(cur-seen)>1.5){pos=seen=cur;}
    else{
      pos+=Number($('#speedRange').value)*dt;
      if(Math.floor(pos)>cur)el.scrollTop=Math.floor(pos);
      seen=el.scrollTop;
      if(seen+el.clientHeight>=el.scrollHeight-1){stopScroll();return;}
    }
    scrollTimer=requestAnimationFrame(step);
  };
  scrollTimer=requestAnimationFrame(step);
}
$('#scrollToggle').onclick=()=>scrollTimer?stopScroll():startScroll();
$('#speedRange').oninput=()=>{$('#speedLabel').textContent=$('#speedRange').value+' px/s';};
$('#scrollTopBtn').onclick=()=>{stopScroll();scroller().scrollTo({top:0,behavior:'smooth'});};

$('#txtInput').onchange=async e=>{const f=e.target.files?.[0];if(f)await queueTextFile(f,f.name);e.target.value='';};
$('#cancelImport').onclick=closeImport;$('#confirmImport').onclick=confirmImport;$('#importModal').addEventListener('click',e=>{if(e.target===$('#importModal'))closeImport();});
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#importModal').classList.contains('hidden'))closeImport();if((e.metaKey||e.ctrlKey)&&e.key==='s'){e.preventDefault();saveCurrent();toast('Saved.');}});
let dragDepth=0;window.addEventListener('dragenter',e=>{e.preventDefault();dragDepth++;document.body.classList.add('dragging');});window.addEventListener('dragover',e=>e.preventDefault());window.addEventListener('dragleave',e=>{e.preventDefault();dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)document.body.classList.remove('dragging');});window.addEventListener('drop',async e=>{e.preventDefault();dragDepth=0;document.body.classList.remove('dragging');const files=[...(e.dataTransfer?.files||[])];for(const f of files)await queueTextFile(f,f.name);});

$('#exportBtn').onclick=()=>{saveCurrent();const blob=new Blob([JSON.stringify({version:2,format:'plain-text',exportedAt:new Date().toISOString(),songs},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='tabbycat-songbook.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
$('#jsonInput').onchange=async e=>{const file=e.target.files?.[0];if(!file)return;try{const data=JSON.parse(await file.text());const incoming=Array.isArray(data)?data:data.songs;if(!Array.isArray(incoming))throw new Error('No songs array found');songs=incoming.map(s=>({...s,id:s.id||makeId(),body:s.format==='plain'||data.version>=2?s.body:convertChordProToPlain(s.body||''),format:'plain'}));currentId=songs[0]?.id||null;persist();loadCurrent();toast('Tabbycat imported.');}catch(err){alert('Import failed: '+err.message);}finally{e.target.value='';}};

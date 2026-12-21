/* Chart import by link: https://tabbycat-one.vercel.app/#import=<URL-encoded chart text>
   Sent by the Tabbycat iOS Shortcut (first called SHAZAM2CHORDS, then S2C), which hear.js starts. Loads last: it uses main.js (songs, parseImport,
   persist, loadCurrent, the import dialog) and the mobile Play button from web-polish.js. */
(()=>{
  const PREFIX='#import=';
  const SOURCE='Tabbycat Shortcut', OLD_SOURCES=['SHAZAM2CHORDS','S2C'];
  const HEADER_KEYS_RE=/^\s*(title|artist|key|capo|tuning)\s*:/i;
  const norm=s=>String(s||'').normalize('NFKC').replace(/[\u2018\u2019]/g,"'").replace(/\s+/g,' ').trim().toLowerCase();
  const songKey=(title,artist)=>norm(artist)+'::'+norm(title);

  /* AI replies can wrap the chart in ``` fences, bold the header lines, or chat before the chart.
     Unwrap those and move the header block to the top. Other text is kept. */
  function tidyReply(raw){
    const lines=String(raw).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n')
      .filter(l=>!/^\s*```[\w-]*\s*$/.test(l))
      .map(l=>{const plain=l.replace(/^\s*#+\s+/,'').replace(/\*\*/g,'');return HEADER_KEYS_RE.test(plain)?plain:l;});
    const start=lines.findIndex(l=>/^\s*title\s*:/i.test(l));
    if(start<=0||start>20)return lines.join('\n');
    let end=start;
    while(end<lines.length&&(!lines[end].trim()||HEADER_KEYS_RE.test(lines[end])))end++;
    return [...lines.slice(start,end),...lines.slice(0,start),'',...lines.slice(end)].join('\n');
  }

  /* lets hear.js (this tab and others) know a chart arrived */
  function markHeard(id){
    try{localStorage.setItem('tabbycatHeardV1',JSON.stringify({at:Date.now(),id}));}catch(e){}
    window.dispatchEvent(new Event('tabbycat:heard'));
  }

  function show(song){
    markHeard(song.id);
    currentId=song.id;transpose=0;loadCurrent();
    document.querySelector('#mobilePlayBtn')?.click();
    /* iOS can close a page without the exit event that normally remembers the open song */
    try{const k='tabbycatWebUiV1';localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)||'{}'),currentId:song.id}));}catch(e){}
  }

  function saveAndOpen(text){
    const p=parseImport(tidyReply(text),'');
    const hasChords=p.stats.stacked||p.stats.inline||p.stats.chordOnly;
    if(!p.title||!hasChords){
      /* not clearly a chart (an AI refusal, say): use the normal import dialog instead of saving it */
      importQueue.push({body:p.body,fileName:'Shared chart',source:SOURCE,title:p.title,artist:p.artist,key:p.key,capo:p.capo,info:p.info,
        warnings:[...(p.title?[]:['No Title: line found.']),...(hasChords?[]:['No chords detected. This may not be a chart.'])]});
      markHeard(null);
      if(!pendingImport)showNextImport();
      return;
    }
    const key=songKey(p.title,p.artist);
    const old=songs.find(s=>songKey(s.title,s.artist)===key);
    const fields={title:p.title,artist:p.artist,key:p.key,capo:p.capo,body:p.body,source:SOURCE,format:'plain',linkBody:p.body,linkChecked:false,importedAt:new Date().toISOString()};
    if(old){
      if(old.body===p.body){show(old);toast('Already in your songbook.');return;}
      /* linkBody is the text as it arrived. If the body no longer matches, or was marked right, it is yours now. */
      if(!isUncheckedGuess(old)&&!confirm(`You already have your own version of “${old.title}”. Replace it with the new chart?`)){show(old);toast('Kept your version.');return;}
    }
    const before=songs, next=old?{...old,...fields}:{id:makeId(),tags:['imported','heard'],...fields};
    songs=old?songs.map(s=>s===old?next:s):[next,...songs];
    try{persist();}
    catch(e){songs=before;toast('Could not save: browser storage is full.');return;}
    show(next);
    toast(old?'Chart updated.':'Added to Tabbycat.');
  }

  function checkLink(){
    if(!location.hash.startsWith(PREFIX))return;
    const encoded=location.hash.slice(PREFIX.length);
    history.replaceState(null,'',location.pathname+location.search);
    if(!encoded)return;
    let text;
    /* decodeURIComponent, not URLSearchParams: a literal + must survive in chords like G+ */
    try{text=decodeURIComponent(encoded);}
    catch(e){toast('That chart link is damaged. Nothing was imported.');return;}
    saveAndOpen(text);
  }

  /* songs saved under the Shortcut's earlier names */
  const renamed=songs.filter(s=>OLD_SOURCES.includes(s.source));
  if(renamed.length){
    renamed.forEach(s=>{s.source=SOURCE;s.tags=(s.tags||[]).map(t=>t==='shazam'||t==='s2c'?'heard':t);});
    try{persist();}catch(e){}
    loadCurrent();
  }

  checkLink();
  window.addEventListener('hashchange',checkLink);
})();

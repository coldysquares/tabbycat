/* "Hear a song": Tabbycat starts the iOS Shortcut, the Shortcut catches the song and writes the chart,
   and link-import.js receives it. The Shortcut must be named exactly SHORTCUT_NAME.
   SHORTCUT_LINK is its iCloud share link. While it is empty, the button only shows on devices where the
   Shortcut has already delivered a song, so nobody is offered a button that cannot work. */
(()=>{
  const SHORTCUT_NAME='Tabbycat';
  const SHORTCUT_LINK=window.TABBYCAT_SHORTCUT_LINK||'';
  const HEARD_KEY='tabbycatHeardV1', ADDED_KEY='tabbycatShortcutAddedV1';
  const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
  const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}};
  const heard=()=>read(HEARD_KEY);
  const ready=()=>!!(heard()||read(ADDED_KEY));
  if(!isIOS||!(SHORTCUT_LINK||heard()))return;

  let state='closed', startedAt=0, giveUp=null;
  const CAT='<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 8h4V4h4v4h10V4h4v4h4v17h-4v3H7v-3H3V8z" fill="currentColor"/><g class="eyes"><path d="M9 16h4v4H9zM19 16h4v4h-4z"/></g><path class="mouth" d="M13 23h6v2h-6z"/></svg>';
  const sheet=mk('div','hear-sheet hidden');
  sheet.setAttribute('role','dialog');sheet.setAttribute('aria-modal','true');sheet.setAttribute('aria-labelledby','hearTitle');
  document.body.appendChild(sheet);

  function openApp(url){const a=document.createElement('a');a.href=url;document.body.appendChild(a);a.click();a.remove();}
  function button(text,cls,fn){const b=mk('button',cls,text);b.type='button';b.onclick=fn;return b;}
  function step(n,title,detail,done){
    const row=mk('li','hear-step'+(done?' done':''));row.appendChild(mk('span','n',done?'OK':n));
    const t=mk('div');t.appendChild(mk('strong','',title));t.appendChild(mk('span','',detail));row.appendChild(t);return row;
  }
  function draw(next){
    state=next;clearTimeout(giveUp);sheet.innerHTML='';
    sheet.classList.toggle('hidden',state==='closed');sheet.classList.toggle('live',state==='waiting');
    document.body.classList.toggle('hear-open',state!=='closed');
    if(state==='closed')return;
    const box=mk('div','hear-box'), art=mk('div','hear-cat');
    art.innerHTML='<i></i><i></i><i></i>'+CAT+'<i></i><i></i><i></i>';box.appendChild(art);
    const title=t=>{const h=mk('h2','',t);h.id='hearTitle';h.tabIndex=-1;box.appendChild(h);};
    const actions=mk('div','hear-actions');
    if(state==='setup'){
      const added=!!read(ADDED_KEY);
      title('Hear it. Play it.');
      box.appendChild(mk('p','','Play any song out loud, even from Spotify on this phone. Tabbycat finds out what it is, writes a chord chart and puts it in your songbook.'));
      const ol=mk('ol','hear-steps');
      ol.appendChild(step('01','Add the Shortcut','Shortcuts opens. Tap Add Shortcut, then come back here. You only do this once.',added));
      ol.appendChild(step('02','Play a song out loud','From this phone or anything nearby. No headphones, it needs to hear it.'));
      ol.appendChild(step('03','Tap Always Allow','iPhone asks a few times on the first run. After that it just goes.'));
      box.appendChild(ol);
      const add=()=>{try{localStorage.setItem(ADDED_KEY,'1');}catch(e){}openApp(SHORTCUT_LINK);setTimeout(()=>draw('setup'),600);};
      if(added){actions.appendChild(button('Listen','btn primary',listen));if(SHORTCUT_LINK)actions.appendChild(button('Add the Shortcut again','btn ghost',add));}
      else actions.appendChild(button('Add the Shortcut','btn primary',add));
    }else if(state==='waiting'){
      title('Listening');
      box.appendChild(mk('p','','Keep the song playing. Shortcuts is catching it and writing the chart, then it opens in Tabbycat.'));
    }else{
      title('Nothing came through yet');
      box.appendChild(mk('p','','If Shortcuts is still working, give it a moment. If it stopped:'));
      const ul=mk('ul','hear-why');
      ['Turn the song up, or let it get to the singing.','Check that the Shortcut is named '+SHORTCUT_NAME+'.','Tap Always Allow if iPhone asks.'].forEach(t=>ul.appendChild(mk('li','',t)));
      box.appendChild(ul);actions.appendChild(button('Try again','btn primary',listen));
      if(SHORTCUT_LINK)actions.appendChild(button('Set up the Shortcut','btn ghost',()=>draw('setup')));
    }
    actions.appendChild(button(state==='waiting'?'Cancel':'Close','btn ghost',()=>draw('closed')));
    box.appendChild(actions);sheet.appendChild(box);
    $('#hearTitle').focus({preventScroll:true});
  }
  function listen(){
    stopScroll();flushPersist();startedAt=Date.now();draw('waiting');
    openApp('shortcuts://run-shortcut?name='+encodeURIComponent(SHORTCUT_NAME));
  }
  function start(){ready()?listen():draw('setup');}

  /* The chart usually lands in a new tab. This tab notices, closes the sheet and shows the same song. */
  function check(){
    if(state!=='waiting'&&state!=='nothing')return;
    const h=heard();
    if(h&&h.at>=startedAt){
      draw('closed');
      if(h.id&&songs.some(s=>s.id===h.id)){currentId=h.id;transpose=0;loadCurrent();$('#mobilePlayBtn')?.click();}
      return;
    }
    if(state==='waiting'&&!document.hidden){clearTimeout(giveUp);giveUp=setTimeout(()=>{if(state==='waiting'&&!document.hidden)draw('nothing');},8000);}
  }
  window.addEventListener('storage',check);
  window.addEventListener('pageshow',check);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(giveUp);else check();});
  window.addEventListener('tabbycat:heard',()=>draw('closed'));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&state!=='closed')draw('closed');});

  const nav=$('.mobile-nav');
  if(nav){const b=button('Hear','hear-nav',start);b.setAttribute('aria-label','Hear a song');nav.classList.add('has-hear');nav.appendChild(b);}
  const bar=$('.import-toolbar');
  if(bar)bar.insertAdjacentElement('beforebegin',button('Hear a song','btn primary hear-side',start));
})();

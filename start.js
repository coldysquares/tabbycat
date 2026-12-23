/* First load: until there is a real song, say what this is and offer the ways in. Loads last. */
(()=>{
  const card=mk('div','start hidden');
  card.appendChild(mk('div','start-brand','Tabbycat'));
  card.appendChild(mk('h3','','Your chords, big, scrolling while you play.'));
  card.appendChild(mk('p','','Add a song, then press Scroll. Songs are saved on this device.'));
  const actions=mk('div','start-actions');
  const add=(text,cls,fn)=>{const b=mk('button',cls,text);b.type='button';b.onclick=fn;actions.appendChild(b);};
  const hear=$('.hear-side');
  if(hear)add('Hear a song','btn primary',()=>hear.click());
  add('Paste a song',hear?'btn':'btn primary',()=>{$('#newSongBtn').click();bodyInput.focus();bodyInput.select();});
  add('Import a .txt','btn',()=>$('#txtInput').click());
  card.appendChild(actions);
  card.appendChild(mk('div','start-example','Example song below'));
  $('#viewer').prepend(card);

  const isFresh=()=>!songs.length||(songs.length===1&&!songs[0].source&&(songs[0].tags||[]).includes('demo'));
  const sync=()=>card.classList.toggle('hidden',!isFresh());
  const render=renderViewer, load=loadCurrent;
  renderViewer=function(){render();sync();};
  loadCurrent=function(){load();sync();};
  sync();
})();

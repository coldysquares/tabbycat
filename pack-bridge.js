(() => {
  const STORAGE_KEY = 'tabbycatSongsV1';
  const LEGACY_PACK_KEY = 'tabbycatMomCoverPackV1';
  const LEGACY_SOURCE = 'Tabbycat Mom Covers pack';
  const PACK_STATE_KEY = 'tabbycatManagedPacksV1';

  const readSongs = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const writeSongs = songs => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(songs)); } catch {}
  };

  const makeId = () => {
    try { if (globalThis.crypto?.randomUUID) return crypto.randomUUID(); } catch {}
    return 'song-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  };

  const decodePack = encoded => {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
    const bytes = Uint8Array.from(atob(padded), c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  };

  // Retire the old hard-coded Mom Covers experiment without touching any other songs.
  try { localStorage.setItem(LEGACY_PACK_KEY, '1'); } catch {}
  const existing = readSongs();
  const cleaned = existing.filter(song => song?.source !== LEGACY_SOURCE);
  if (cleaned.length !== existing.length) writeSongs(cleaned);

  // Future assistant-curated song packs arrive through a hash link, not a code change.
  // Format: #tbpack=<base64url(JSON)>. A pack with mode:"replace" only replaces songs
  // previously managed by that same pack id, preserving the rest of the local songbook.
  const params = new URLSearchParams(location.hash.startsWith('#') ? location.hash.slice(1) : location.hash);
  const encoded = params.get('tbpack');
  if (!encoded) return;

  try {
    const pack = decodePack(encoded);
    if (!pack || typeof pack.id !== 'string' || !Array.isArray(pack.songs)) throw new Error('Invalid pack');

    let songs = readSongs();
    if ((pack.mode || 'replace') === 'replace') {
      songs = songs.filter(song => song?.managedPackId !== pack.id);
    }

    const incoming = pack.songs.map(raw => ({
      id: raw.id || makeId(),
      title: String(raw.title || 'Untitled').trim(),
      artist: String(raw.artist || '').trim(),
      key: String(raw.key || '').trim(),
      capo: String(raw.capo ?? '0').trim(),
      tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
      source: raw.source || `Tabbycat link pack: ${pack.id}`,
      format: 'plain',
      body: String(raw.body || ''),
      managedPackId: pack.id,
      managedPackVersion: String(pack.version || '1'),
      importedAt: new Date().toISOString()
    }));

    writeSongs([...incoming, ...songs]);
    try {
      const state = JSON.parse(localStorage.getItem(PACK_STATE_KEY) || '{}');
      state[pack.id] = { version: String(pack.version || '1'), updatedAt: new Date().toISOString(), count: incoming.length };
      localStorage.setItem(PACK_STATE_KEY, JSON.stringify(state));
    } catch {}

    history.replaceState(null, '', location.pathname + location.search);
  } catch (err) {
    console.warn('Tabbycat pack import failed:', err);
  }
})();

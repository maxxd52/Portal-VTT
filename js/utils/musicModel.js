/* ==========================================================================
   MUSIC MODEL: PURE AUDIO URL NORMALIZATION, HOST CHECKS & SYNC HELPERS
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

export function normalizeAudioSourceUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  if (/^(javascript|data:text\/html)/i.test(url)) return '';
  if (url.startsWith('blob:')) return url;

  if (url.includes('dropbox.com')) {
    return url
      .replace('www.dropbox.com', 'dl.dropboxusercontent.com')
      .replace(/[?&]dl=0/, (m) => (m.startsWith('?') ? '?dl=1' : '&dl=1'));
  }

  if (url.includes('github.com') && url.includes('/blob/')) {
    return url
      .replace('https://github.com/', 'https://raw.githubusercontent.com/')
      .replace('/blob/', '/');
  }

  return url;
}

export function detectUnsupportedStreamHost(rawUrl) {
  const url = String(rawUrl || '').trim().toLowerCase();
  if (!url) return '';
  if (url.includes('youtube.com/') || url.includes('youtu.be/')) {
    return 'YouTube no permite reproducción directa por enlace. Abre YouTube en otra pestaña y usa "Pestaña" para transmitir su audio.';
  }
  if (url.includes('open.spotify.com/')) {
    return 'Spotify no permite enlace directo. Ábrelo en otra pestaña y usa "Pestaña" para transmitir su audio.';
  }
  return '';
}

export function extractTrackTitleFromSource(rawSource) {
  const raw = String(rawSource || '').trim();
  if (!raw) return 'Pista sin título';
  const clean = raw.split('?')[0].split('#')[0];
  const lastSeg = clean.split('/').pop() || clean;
  let decoded = lastSeg;
  try {
    decoded = decodeURIComponent(lastSeg);
  } catch (_) {}
  const withoutExt = decoded.replace(/\.[a-z0-9]{2,5}$/i, '');
  const spaced = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return spaced || 'Pista sin título';
}

export function sanitizeMusicStatePayload(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const mode = ['idle', 'p2p', 'url', 'tab'].includes(msg.mode) ? msg.mode : 'idle';
  const pos = Number(msg.positionSec);
  const sentAt = Number(msg.sentAtMs);
  return {
    mode,
    playing: Boolean(msg.playing),
    loop: Boolean(msg.loop),
    title: String(msg.title || '').trim(),
    sourceUrl: mode === 'url' ? normalizeAudioSourceUrl(msg.sourceUrl) : '',
    positionSec: Number.isFinite(pos) && pos >= 0 ? pos : 0,
    sentAtMs: Number.isFinite(sentAt) && sentAt > 0 ? sentAt : 0
  };
}

export function computeSyncedPlaybackTime(positionSec = 0, sentAtMs = 0, playing = false, nowMs = Date.now()) {
  const base = Math.max(0, Number(positionSec) || 0);
  if (!playing) return base;
  const sent = Number(sentAtMs) || 0;
  if (sent <= 0 || nowMs <= sent) return base;
  const elapsedSec = Math.min(3600, (nowMs - sent) / 1000);
  return base + elapsedSec;
}

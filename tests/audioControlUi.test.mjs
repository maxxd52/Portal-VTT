import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.window = {
  location: { search: '' },
  innerWidth: 1280,
  innerHeight: 720
};

globalThis.localStorage = {
  _store: new Map(),
  getItem(k) {
    return this._store.has(k) ? this._store.get(k) : null;
  },
  setItem(k, v) {
    this._store.set(k, String(v));
  },
  removeItem(k) {
    this._store.delete(k);
  }
};

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...cls) { cls.forEach((c) => set.add(c)); },
    remove(...cls) { cls.forEach((c) => set.delete(c)); },
    toggle(c, force) {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c);
      else set.delete(c);
      return Boolean(force);
    },
    contains(c) { return set.has(c); }
  };
}

function makeMockEl(initialClasses = []) {
  const attrs = new Map();
  return {
    classList: makeClassList(initialClasses),
    textContent: '',
    innerHTML: '',
    value: '',
    title: '',
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; }
  };
}

test('index.html, domCache.js, hudOverlayView.js, presenceView.js, and styles.css define Apple-style audio controls', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const domCache = fs.readFileSync('js/ui/domCache.js', 'utf8');
  const hud = fs.readFileSync('js/ui/hudOverlayView.js', 'utf8');
  const presence = fs.readFileSync('js/ui/presenceView.js', 'utf8');
  const css = fs.readFileSync('css/styles.css', 'utf8');

  const requiredIds = [
    'btnVoiceQuickMic',
    'btnToggleAudioPopover',
    'audioLiveDot',
    'audioControlPopover',
    'lblAudioStatus',
    'btnAudioJoinVoice',
    'audioVoiceActiveRow',
    'btnAudioMuteMic',
    'btnAudioDeafen',
    'btnAudioLeaveVoice',
    'lblAudioVoiceError',
    'rngVoiceVolume',
    'lblVoiceVolumePct',
    'rngSfxVolume',
    'lblSfxVolumePct',
    'btnToggleSfxMute',
    'audioMusicSection'
  ];

  for (const id of requiredIds) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
    assert.ok(domCache.includes(id), `domCache.js missing ${id}`);
  }

  // Defensive inline SVG width/height check on new audio buttons
  const voiceMicMatch = html.match(/id="btnVoiceQuickMic"[\s\S]*?<svg[^>]*>/);
  assert.ok(voiceMicMatch && /width="\d+"/.test(voiceMicMatch[0]) && /height="\d+"/.test(voiceMicMatch[0]), 'btnVoiceQuickMic svg needs explicit width/height');
  const audioPopBtnMatch = html.match(/id="btnToggleAudioPopover"[\s\S]*?<svg[^>]*>/);
  assert.ok(audioPopBtnMatch && /width="\d+"/.test(audioPopBtnMatch[0]) && /height="\d+"/.test(audioPopBtnMatch[0]), 'btnToggleAudioPopover svg needs explicit width/height');

  assert.ok(hud.includes('audioControlPopover'), 'hudOverlayView.js must manage audioControlPopover');
  assert.ok(presence.includes('is-voice-speaking'), 'presenceView.js must render is-voice-speaking');
  assert.ok(presence.includes('table-seat-voice-muted'), 'presenceView.js must render table-seat-voice-muted');
  assert.ok(css.includes('.table-seat.is-voice-speaking'), 'styles.css must style .table-seat.is-voice-speaking');
  assert.ok(css.includes('.table-seat-voice-muted'), 'styles.css must style .table-seat-voice-muted');
});

test('AudioControlViewMethods.renderAudioControlUI reflects unjoined vs joined/muted/deafened states', async () => {
  const { Service } = await import('../js/core/service.js?v=20261129a1');
  const { TabletopAudio } = await import('../js/services/tabletopAudio.js?v=20261129a1');
  const { AudioControlViewMethods } = await import('../js/ui/audioControlView.js?v=20261129a1');

  const els = {
    btnVoiceQuickMic: makeMockEl(['hidden']),
    btnToggleAudioPopover: makeMockEl(),
    audioLiveDot: makeMockEl(['hidden']),
    audioControlPopover: makeMockEl(),
    lblAudioStatus: makeMockEl(),
    btnAudioJoinVoice: makeMockEl(),
    audioVoiceActiveRow: makeMockEl(['hidden']),
    btnAudioMuteMic: makeMockEl(),
    btnAudioDeafen: makeMockEl(),
    btnAudioLeaveVoice: makeMockEl(),
    lblAudioVoiceError: makeMockEl(['hidden']),
    rngVoiceVolume: makeMockEl(),
    lblVoiceVolumePct: makeMockEl(),
    rngSfxVolume: makeMockEl(),
    lblSfxVolumePct: makeMockEl(),
    btnToggleSfxMute: makeMockEl()
  };

  const ctx = {
    els,
    ...AudioControlViewMethods
  };

  // 1. Unjoined state
  Service.leaveVoice({ broadcast: false });
  Service.voiceState.error = '';
  TabletopAudio.setVolume(0.75);
  TabletopAudio.setMuted(false);
  ctx.renderAudioControlUI();

  assert.equal(els.btnVoiceQuickMic.classList.contains('hidden'), true);
  assert.equal(els.btnAudioJoinVoice.classList.contains('hidden'), false);
  assert.equal(els.audioVoiceActiveRow.classList.contains('hidden'), true);
  assert.equal(els.audioLiveDot.classList.contains('hidden'), true);
  assert.equal(els.rngSfxVolume.value, '75');
  assert.equal(els.lblSfxVolumePct.textContent, '75%');

  // 2. Joined + muted + deafened + error state
  Service.voiceState.joined = true;
  Service.voiceState.muted = true;
  Service.voiceState.error = 'Permiso denegado';
  Service.setVoiceVolume(0.6);
  Service.setVoiceDeafened(true);
  ctx.renderAudioControlUI();

  assert.equal(els.btnVoiceQuickMic.classList.contains('hidden'), false);
  assert.equal(els.btnVoiceQuickMic.classList.contains('is-muted'), true);
  assert.equal(els.btnAudioJoinVoice.classList.contains('hidden'), true);
  assert.equal(els.audioVoiceActiveRow.classList.contains('hidden'), false);
  assert.equal(els.audioLiveDot.classList.contains('hidden'), false);
  assert.equal(els.btnAudioMuteMic.classList.contains('voice-btn-danger'), true);
  assert.equal(els.btnAudioDeafen.classList.contains('voice-btn-danger'), true);
  assert.equal(els.rngVoiceVolume.value, '60');
  assert.equal(els.lblVoiceVolumePct.textContent, '0%');
  assert.equal(els.lblAudioVoiceError.classList.contains('hidden'), false);
  assert.equal(els.lblAudioVoiceError.textContent, 'Permiso denegado');
});

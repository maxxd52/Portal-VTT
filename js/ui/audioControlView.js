/* ==========================================================================
   AUDIO CONTROL VIEW: APPLE-STYLE VOICE, MUSIC & SOUND MIXER POPOVER
   ========================================================================== */

import { Service } from '../core/service.js?v=20261203a1';
import { TabletopAudio } from '../services/tabletopAudio.js?v=20261203a1';

const MIC_ON_SVG = `<svg class="w-4 h-4" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;
const MIC_OFF_SVG = `<svg class="w-4 h-4" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;

export const AudioControlViewMethods = {
  bindAudioControlEvents() {
    this.els.btnToggleAudioPopover?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleAudioPopover();
    });

    this.els.btnVoiceQuickMic?.addEventListener('click', (e) => {
      e.stopPropagation();
      Service.toggleVoiceMute();
      this.renderAudioControlUI();
    });

    this.els.btnAudioJoinVoice?.addEventListener('click', async () => {
      await Service.joinVoice();
      this.renderAudioControlUI();
    });

    this.els.btnAudioMuteMic?.addEventListener('click', () => {
      Service.toggleVoiceMute();
      this.renderAudioControlUI();
    });

    this.els.btnAudioDeafen?.addEventListener('click', () => {
      Service.toggleVoiceDeafen();
      this.renderAudioControlUI();
    });

    this.els.btnAudioLeaveVoice?.addEventListener('click', () => {
      Service.leaveVoice();
      this.renderAudioControlUI();
    });

    this.els.rngVoiceVolume?.addEventListener('input', (e) => {
      const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      Service.setVoiceVolume(pct / 100);
      this.renderAudioControlUI();
    });

    this.els.rngSfxVolume?.addEventListener('input', (e) => {
      const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      TabletopAudio.setVolume(pct / 100);
      this.syncAudioControlsUi?.();
    });

    this.els.btnToggleSfxMute?.addEventListener('click', () => {
      TabletopAudio.toggleMute();
      this.syncAudioControlsUi?.();
      if (!TabletopAudio.getPrefs().muted) TabletopAudio.playTokenPickup(1);
    });

    this.els.rngMusicVolume?.addEventListener('input', (e) => {
      const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      Service.setMusicVolume(pct / 100);
      this.renderAudioControlUI();
    });

    this.els.btnAudioUnlockMusic?.addEventListener('click', async () => {
      await Service.unlockMusicPlayback?.();
      this.renderAudioControlUI();
    });

    this.els.btnMusicPlayPause?.addEventListener('click', async () => {
      await Service.toggleMusicPlayPause?.();
      this.renderAudioControlUI();
    });

    this.els.btnMusicLoop?.addEventListener('click', () => {
      Service.toggleMusicLoop?.();
      this.renderAudioControlUI();
    });

    this.els.btnMusicStop?.addEventListener('click', () => {
      Service.stopMusic?.();
      this.renderAudioControlUI();
    });

    this.els.fileMusicTrack?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const track = Service.addMusicFile?.(file);
      if (track) await Service.playMusicTrack?.(track.id);
      this.renderAudioControlUI();
    });

    this.els.btnToggleMusicUrlForm?.addEventListener('click', () => {
      const form = this.els.musicUrlForm;
      if (!form) return;
      const willOpen = form.classList.contains('hidden');
      form.classList.toggle('hidden', !willOpen);
      this.els.btnToggleMusicUrlForm?.classList.toggle('portal-btn-accent', willOpen);
      if (willOpen) setTimeout(() => this.els.inpMusicUrl?.focus(), 30);
    });

    const submitMusicUrl = async () => {
      const raw = this.els.inpMusicUrl?.value || '';
      const track = Service.addMusicUrl?.(raw);
      if (track) {
        if (this.els.inpMusicUrl) this.els.inpMusicUrl.value = '';
        this.els.musicUrlForm?.classList.add('hidden');
        this.els.btnToggleMusicUrlForm?.classList.remove('portal-btn-accent');
        await Service.playMusicTrack?.(track.id);
      }
      this.renderAudioControlUI();
    };

    this.els.btnAddMusicUrl?.addEventListener('click', submitMusicUrl);
    this.els.inpMusicUrl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitMusicUrl();
      }
    });

    this.els.btnMusicTabCapture?.addEventListener('click', async () => {
      await Service.startTabAudioCapture?.();
      this.renderAudioControlUI();
    });
  },

  setAudioPopoverOpen(open) {
    const pop = this.els.audioControlPopover;
    if (!pop) return;
    const willOpen = Boolean(open);
    if (willOpen) {
      this.closeFloatingOverlays?.({ except: 'audioControlPopover' });
    }
    pop.classList.toggle('is-open', willOpen);
    if (willOpen) {
      this.renderAudioControlUI();
    }
    this.syncPopoverTriggerStates?.();
  },

  toggleAudioPopover() {
    const isOpen = Boolean(this.els.audioControlPopover?.classList.contains('is-open'));
    this.setAudioPopoverOpen(!isOpen);
  },

  renderAudioControlUI() {
    const els = this.els || {};
    const voice = Service.getVoiceSnapshot?.() || {
      joined: false,
      joining: false,
      muted: false,
      deafened: false,
      speaking: false,
      error: '',
      peers: [],
      prefs: { voiceVolume: 1, musicVolume: 0.55 }
    };
    const music = Service.getMusicSnapshot?.() || {
      mode: 'idle',
      playing: false,
      loop: true,
      activeTrackId: '',
      title: '',
      error: '',
      autoplayBlocked: false,
      tracks: []
    };
    const sfx = TabletopAudio.getPrefs();
    const audioAccess = Service.getTableAudioAccess?.() || { allowed: true };
    const tableAudioLocked = !audioAccess.allowed;

    const joined = Boolean(voice.joined);
    const joining = Boolean(voice.joining);
    const muted = Boolean(voice.muted);
    const deafened = Boolean(voice.deafened);
    const joinedPeersCount = (voice.peers || []).filter((p) => p && p.joined).length;

    if (els.btnVoiceQuickMic) {
      els.btnVoiceQuickMic.classList.toggle('hidden', !joined);
      els.btnVoiceQuickMic.classList.toggle('flex', joined);
      els.btnVoiceQuickMic.classList.toggle('is-muted', joined && muted);
      els.btnVoiceQuickMic.classList.toggle('is-live', joined && !muted);
      els.btnVoiceQuickMic.innerHTML = muted ? MIC_OFF_SVG : MIC_ON_SVG;
      const micTitle = muted ? 'Activar micrófono' : 'Silenciar micrófono';
      els.btnVoiceQuickMic.title = micTitle;
      els.btnVoiceQuickMic.setAttribute('aria-label', micTitle);
    }

    if (els.audioLiveDot) {
      els.audioLiveDot.classList.toggle('hidden', !(joined || music.playing));
    }

    if (els.lblAudioStatus) {
      if (joining) {
        els.lblAudioStatus.textContent = 'Conectando…';
      } else if (joined) {
        const total = 1 + joinedPeersCount;
        els.lblAudioStatus.textContent = total > 1 ? `En voz · ${total}` : 'En voz';
      } else if (joinedPeersCount > 0) {
        els.lblAudioStatus.textContent = `${joinedPeersCount} en voz`;
      } else if (music.playing) {
        els.lblAudioStatus.textContent = 'Música activa';
      } else if (tableAudioLocked) {
        els.lblAudioStatus.textContent = 'Plan mensual';
      } else {
        els.lblAudioStatus.textContent = 'Desconectado';
      }
      els.lblAudioStatus.classList.toggle('voice-btn-live', joined || music.playing);
    }

    if (els.btnAudioJoinVoice) {
      els.btnAudioJoinVoice.classList.toggle('hidden', joined);
      els.btnAudioJoinVoice.disabled = tableAudioLocked && !joined;
      els.btnAudioJoinVoice.classList.toggle('opacity-50', tableAudioLocked && !joined);
      els.btnAudioJoinVoice.textContent = joining
        ? 'Conectando micrófono…'
        : tableAudioLocked
          ? 'Voz · Plan mensual'
          : 'Unirse a voz';
    }

    if (els.audioVoiceActiveRow) {
      els.audioVoiceActiveRow.classList.toggle('hidden', !joined);
      els.audioVoiceActiveRow.classList.toggle('grid', joined);
    }

    if (els.btnAudioMuteMic) {
      els.btnAudioMuteMic.classList.toggle('voice-btn-danger', muted);
      els.btnAudioMuteMic.textContent = muted ? 'Sin micro' : 'Micro';
    }

    if (els.btnAudioDeafen) {
      els.btnAudioDeafen.classList.toggle('voice-btn-danger', deafened);
      els.btnAudioDeafen.textContent = deafened ? 'Ensordecido' : 'Oído';
    }

    if (els.lblAudioVoiceError) {
      const voiceErrMsg = voice.error || (voice.autoplayBlocked ? 'Toca cualquier parte de la pantalla para activar el audio de voz.' : '');
      const hasErr = Boolean(voiceErrMsg);
      els.lblAudioVoiceError.classList.toggle('hidden', !hasErr);
      els.lblAudioVoiceError.textContent = voiceErrMsg;
    }

    const rawVoicePct = Math.round((voice.prefs?.voiceVolume ?? 1) * 100);
    if (els.rngVoiceVolume) els.rngVoiceVolume.value = String(rawVoicePct);
    if (els.lblVoiceVolumePct) els.lblVoiceVolumePct.textContent = deafened ? '0%' : `${rawVoicePct}%`;

    const sfxPct = Math.round((sfx.muted ? 0 : sfx.volume) * 100);
    if (els.rngSfxVolume) els.rngSfxVolume.value = String(Math.round(sfx.volume * 100));
    if (els.lblSfxVolumePct) els.lblSfxVolumePct.textContent = sfx.muted ? 'Mute' : `${sfxPct}%`;
    if (els.btnToggleSfxMute) {
      els.btnToggleSfxMute.textContent = sfx.muted ? 'Silenciado' : 'Activo';
      els.btnToggleSfxMute.classList.toggle('portal-btn-active', sfx.muted);
    }

    // Music section
    const musicPct = Math.round((voice.prefs?.musicVolume ?? 0.55) * 100);
    if (els.rngMusicVolume) els.rngMusicVolume.value = String(musicPct);
    if (els.lblMusicVolumePct) els.lblMusicVolumePct.textContent = `${musicPct}%`;

    if (els.lblMusicNowPlaying) {
      if (music.mode === 'idle' || !music.title) {
        els.lblMusicNowPlaying.textContent = 'Sin música en reproducción';
      } else {
        els.lblMusicNowPlaying.textContent = `${music.playing ? '▶' : '❚❚'} ${music.title}`;
      }
    }

    if (els.btnAudioUnlockMusic) {
      els.btnAudioUnlockMusic.classList.toggle('hidden', !music.autoplayBlocked);
    }

    const isGm = (Service.state?.role || 'gm') === 'gm';
    if (els.audioGmMusicDeck) {
      els.audioGmMusicDeck.classList.toggle('hidden', !isGm);
    }

    if (els.btnMusicTabCapture) {
      const canTab = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
      els.btnMusicTabCapture.classList.toggle('hidden', !canTab);
      els.btnMusicTabCapture.classList.toggle('voice-btn-live', music.mode === 'tab');
    }

    if (els.btnMusicPlayPause) {
      els.btnMusicPlayPause.textContent = music.playing ? 'Pausar' : 'Reproducir';
      els.btnMusicPlayPause.classList.toggle('portal-btn-active', music.playing);
    }
    if (els.btnMusicLoop) {
      els.btnMusicLoop.classList.toggle('portal-btn-active', Boolean(music.loop));
    }

    if (els.lblMusicError) {
      const hasMusicErr = Boolean(music.error);
      els.lblMusicError.classList.toggle('hidden', !hasMusicErr);
      els.lblMusicError.textContent = hasMusicErr ? music.error : '';
    }

    if (els.audioMusicTrackList) {
      const esc = (v) => (typeof this.escapeHtml === 'function' ? this.escapeHtml(v) : String(v ?? ''));
      const tracks = music.tracks || [];
      if (tracks.length === 0) {
        els.audioMusicTrackList.innerHTML = '';
      } else {
        els.audioMusicTrackList.innerHTML = tracks
          .map((t) => {
            const active = t.id === music.activeTrackId;
            return `
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  data-music-play="${esc(t.id)}"
                  class="portal-btn portal-subpanel flex-1 min-w-0 justify-between px-2 py-1 rounded-lg text-[11px] ${active ? 'portal-btn-active' : ''}"
                  title="${esc(t.title)}"
                >
                  <span class="truncate">${esc(t.title)}</span>
                  <span class="text-[9.5px] opacity-60 shrink-0 ml-1">${t.kind === 'file' ? 'P2P' : 'URL'}</span>
                </button>
                <button
                  type="button"
                  data-music-del="${esc(t.id)}"
                  class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-lg text-[10px] opacity-65 hover:opacity-100 shrink-0"
                  title="Quitar pista"
                >✕</button>
              </div>
            `;
          })
          .join('');

        els.audioMusicTrackList.querySelectorAll('[data-music-play]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            await Service.playMusicTrack?.(btn.dataset.musicPlay);
            this.renderAudioControlUI();
          });
        });
        els.audioMusicTrackList.querySelectorAll('[data-music-del]').forEach((btn) => {
          btn.addEventListener('click', () => {
            Service.removeMusicTrack?.(btn.dataset.musicDel);
            this.renderAudioControlUI();
          });
        });
      }
    }
  }
};

/* ==========================================================================
   WORLD LIFECYCLE SERVICE: PORTAL CREATION, OPENING, VAULT RESTORE & HYDRATION
   ========================================================================== */

import { createInitialState, generateRoomCode } from '../core/model.js?v=20261227a1';
import { Selector } from '../core/selector.js?v=20261227a1';
import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261227a1';
import {
  normalizeAmbientLight,
  normalizeMapLight,
  normalizeSceneLighting,
  normalizeVisionConfig
} from '../utils/lightingModel.js?v=20261227a1';
import { normalizeMapZone } from '../utils/mapZoneModel.js?v=20261227a1';
import { normalizeMapTile } from '../utils/mapTileModel.js?v=20261227a1';
import { mergeAssignedTokensForScene } from '../utils/scenePartySync.js?v=20261227a1';
import { normalizeWalls } from '../utils/wallGeometry.js?v=20261227a1';
import { normalizeWeatherType } from '../utils/weatherEngine.js?v=20261227a1';
import {
  mergeRedactedTokensPreservingGmPrivate,
  normalizeMediaAssets
} from '../utils/worldRedaction.js?v=20261227a1';
import { hydrateWorldFromWire } from '../utils/worldSyncDelta.js?v=20261227a1';
import { BrowserVault } from './browserVault.js?v=20261227a1';
import { RealtimeBridge } from './realtimeBridge.js?v=20261227a1';

export const WorldLifecycleServiceMethods = {
  async restoreFromVault() {
    this.loadDiceStyle();
    this.loadUiScale();
    this.loadRailsSwapped();
    if (!this.isHostNetwork()) return;

    const savedShelf = await BrowserVault.loadShelf();
    if (savedShelf) this.state.shelfModules = savedShelf;

    const saved = await BrowserVault.loadRoom(this.state.room.code);
    if (saved && Array.isArray(saved.tokens)) {
      this.applyFullWorldState(saved, true);
    }
  },

  async createPortal({ title = '', ruleset = 'free', mapId = 'empty', dynamicLighting = true, showGrid = true } = {}) {
    this.cancelAllTokenGlides();
    const code = generateRoomCode();
    const next = createInitialState();
    next.role = 'gm';
    next.isHostGm = true;
    next.ruleset = 'free';
    this.applySystemPreset('free', next);
    next.room.code = code;
    next.room.moduleTitle = String(title || '').trim() || `Portal ${code}`;
    next.dynamicLighting = Boolean(dynamicLighting);
    next.rememberExplored = true;
    next.exploredMask = '';
    next.exploredRev = 0;
    next.grid = normalizeGridConfig({
      type: showGrid ? 'square' : 'none',
      opacity: showGrid ? 0.28 : 0,
      snap: Boolean(showGrid)
    });
    next.tokens = [];
    next.selectedTokenId = null;
    next.sheetOpen = false;

    next.mapId = 'empty';
    next.activeMapKey = 'empty';
    next.walls = [];
    next.sceneLighting = {
      [next.activeMapKey]: normalizeSceneLighting({
        dynamicLighting: Boolean(dynamicLighting),
        rememberExplored: true,
        exploredMask: '',
        exploredRev: 0
      })
    };

    this.state = next;
    this.loadedMapImage = null;
    this.undoStack = [];
    this.redoStack = [];
    this._minimizedDrawersSnapshot = null;
    await BrowserVault.saveRoom(code, Selector.extractSerializableWorld(this.state, { includePrivateGm: true }));
    this.notify({
      clearExplored: true,
      redrawMap: true,
      redrawGrid: true,
      redrawDraw: true,
      redrawFog: true,
      skipVaultSave: true
    });
    return code;
  },

  async openPortal(roomCode, role = 'gm') {
    const code = String(roomCode || '').trim().toUpperCase();
    if (!code) return;
    this.cancelAllTokenGlides();
    const next = createInitialState();
    next.role = role === 'player' ? 'player' : 'gm';
    next.isHostGm = next.role === 'gm';
    next.room.code = code;
    if (next.role === 'player') {
      Object.assign(next, { mapId: 'empty', activeMapKey: 'empty', walls: [], tokens: [], selectedTokenId: null, sheetOpen: false, drawerOpen: false });
    }
    this.state = next;
    this.loadedMapImage = null;
    this.undoStack = [];
    this.redoStack = [];
    this._minimizedDrawersSnapshot = null;
    await this.restoreFromVault();
    this.notify({
      syncExplored: true,
      redrawMap: true,
      redrawGrid: true,
      redrawDraw: true,
      redrawFog: true,
      skipVaultSave: true
    });
  },

  applyFullWorldState(rawWorld, silent = false) {
    if (!rawWorld) return;
    if (rawWorld._redactedWorld && this.isHostNetwork()) return;
    let world = rawWorld;
    if (!this.isHostNetwork() && rawWorld._redactedWorld) {
      const { world: hydrated, cacheMiss } = hydrateWorldFromWire(rawWorld, this.state);
      world = hydrated;
      if (cacheMiss) {
        const now = Date.now();
        if (now - (this._lastCacheMissSyncAt || 0) > 1500) {
          this._lastCacheMissSyncAt = now;
          RealtimeBridge.send({
            kind: 'SYNC_REQUEST',
            forceFull: true,
            role: this.state.role,
            seatKey: this.getSelfSeatKey(),
            inviteId: this.state.activeInviteId || '',
            clientId: this.clientId
          });
        }
      }
    }
    this.cancelAllTokenGlides();
    if (world.moduleTitle) this.state.room.moduleTitle = world.moduleTitle;
    if (typeof world.hostTableAudioUnlocked === 'boolean') {
      this.state.room.hostTableAudioUnlocked = world.hostTableAudioUnlocked;
    }
    this.state.ruleset = 'free';
    if (world.systemConfig && typeof world.systemConfig === 'object') {
      const curCfg = this.state.systemConfig || {};
      this.state.systemConfig = {
        ...curCfg,
        ...world.systemConfig,
        preset: 'free',
        enabledTabs: {
          ...(curCfg.enabledTabs || { skills: false, traits: false, inventory: true }),
          ...(world.systemConfig.enabledTabs || {})
        },
        customTabs: Array.isArray(world.systemConfig.customTabs) ? world.systemConfig.customTabs : [],
        sheetTabs: Array.isArray(world.systemConfig.sheetTabs) ? world.systemConfig.sheetTabs : null,
        sheetBlocks: Array.isArray(world.systemConfig.sheetBlocks) ? world.systemConfig.sheetBlocks : null,
        fixedRolls: Array.isArray(world.systemConfig.fixedRolls) ? world.systemConfig.fixedRolls : [],
        resourceSchema: Array.isArray(world.systemConfig.resourceSchema) ? world.systemConfig.resourceSchema : [],
        statusesSchema: Array.isArray(world.systemConfig.statusesSchema) ? world.systemConfig.statusesSchema : null,
        itemTypesSchema: Array.isArray(world.systemConfig.itemTypesSchema) ? world.systemConfig.itemTypesSchema : null,
        tagsSchema: Array.isArray(world.systemConfig.tagsSchema) ? world.systemConfig.tagsSchema : [],
        stepTagsSchema: Array.isArray(world.systemConfig.stepTagsSchema) ? world.systemConfig.stepTagsSchema : null,
        initiativeMode: ['cards', 'popcorn'].includes(world.systemConfig.initiativeMode) ? world.systemConfig.initiativeMode : 'numeric',
        vision: normalizeVisionConfig(world.systemConfig.vision || curCfg.vision || {})
      };
      if (this.state.dice) {
        if (this.state.systemConfig.resultMode) this.state.dice.resultMode = this.state.systemConfig.resultMode;
        if (this.state.systemConfig.successThreshold) this.state.dice.successThreshold = this.state.systemConfig.successThreshold;
      }
    } else {
      if (!this.state.systemConfig || typeof this.state.systemConfig !== 'object') this.state.systemConfig = {};
      this.state.systemConfig.preset = 'free';
      this.state.systemConfig.vision = normalizeVisionConfig(this.state.systemConfig.vision || {});
    }
    if (Array.isArray(world.sheetSchema) && world.sheetSchema.length > 0) {
      this.state.sheetSchema = world.sheetSchema;
    }
    if (!Array.isArray(this.state.systemConfig.sheetBlocks)) {
      this.ensureGenericBlocksInitialized(true);
    }
    if (world.mapId) {
      const normalizedMapId = world.mapId === 'custom' || world.mapId === 'empty' ? world.mapId : 'empty';
      this.state.mapId = normalizedMapId;
      this.state.activeMapKey = normalizedMapId === 'custom'
        ? (world.activeMapKey || 'custom')
        : 'empty';
    } else if (world.activeMapKey) {
      this.state.activeMapKey = world.activeMapKey;
    }
    this.state.sceneMode = world.sceneMode === 'narrative' ? 'narrative' : 'tactical';
    this.state.sceneWeather = normalizeWeatherType(world.sceneWeather);
    const activeSceneMeta = Array.isArray(world.customMaps)
      ? world.customMaps.find((m) => m && m.key === this.state.activeMapKey)
      : null;
    this.state.sceneBgColor = String(
      world.sceneBgColor !== undefined ? world.sceneBgColor : (activeSceneMeta?.bgColor || '')
    );
    if (world.mapGrids && typeof world.mapGrids === 'object') this.state.mapGrids = world.mapGrids;
    if (typeof world.dynamicLighting === 'boolean') this.state.dynamicLighting = world.dynamicLighting;
    if (world.sceneAmbientLight !== undefined) {
      this.state.sceneAmbientLight = normalizeAmbientLight(world.sceneAmbientLight, 'day');
    } else if (world.sceneLighting && typeof world.sceneLighting === 'object') {
      const activeKey = this.state.activeMapKey || this.state.mapId || 'empty';
      this.state.sceneAmbientLight = normalizeAmbientLight(world.sceneLighting[activeKey]?.ambient, 'day');
    } else {
      this.state.sceneAmbientLight = 'day';
    }
    if (typeof world.rememberExplored === 'boolean') {
      this.state.rememberExplored = world.rememberExplored;
    } else {
      this.state.rememberExplored = Selector.getSystemVisionConfig(this.state).rememberExplored;
    }
    this.state.exploredMask = typeof world.exploredMask === 'string' ? world.exploredMask : '';
    this.state.exploredRev = Math.max(0, Math.trunc(Number(world.exploredRev) || 0));
    if (Array.isArray(world.walls)) this.state.walls = normalizeWalls(world.walls);
    const prevCustomMapUrl = this.state.customMapUrl;
    this.state.customMapUrl = world.customMapUrl || '';
    this.state.customMapSourceUrl = typeof world.customMapSourceUrl === 'string' ? world.customMapSourceUrl : '';
    if (this.state.customMapUrl) {
      if (this.state.customMapUrl !== prevCustomMapUrl || !this.loadedMapImage) {
        this.loadExternalMapImage(this.state.customMapUrl);
      }
    } else {
      this.loadedMapImage = null;
    }
    if (world.grid) this.state.grid = normalizeGridConfig({ ...this.state.grid, ...world.grid });
    else this.state.grid = normalizeGridConfig(this.state.grid);
    if (Array.isArray(world.customActors)) this.state.customActors = world.customActors;
    if (Array.isArray(world.customItems)) this.state.customItems = world.customItems;
    if (Array.isArray(world.customMaps)) this.state.customMaps = world.customMaps;
    if (Array.isArray(world.customPropPacks)) {
      this.state.customPropPacks = world.customPropPacks;
    } else if (Array.isArray(world.customProps)) {
      this.state.customPropPacks = [];
    }
    if (Array.isArray(world.customProps)) {
      this.state.customProps = world.customProps;
      if (this.state.customProps.length > 0) {
        if (!Array.isArray(this.state.customPropPacks)) this.state.customPropPacks = [];
        const validPackKeys = new Set(
          this.state.customPropPacks.filter((p) => p && p.key).map((p) => p.key)
        );
        const orphans = this.state.customProps.filter((p) => p && (!p.packKey || !validPackKeys.has(p.packKey)));
        if (orphans.length > 0) {
          let migratedPack = this.state.customPropPacks.find((p) => p && p.key === 'pack-migrated');
          if (!migratedPack) {
            migratedPack = {
              id: 'pack-migrated',
              key: 'pack-migrated',
              name: 'Props',
              desc: '',
              folder: '',
              isCustom: true
            };
            this.state.customPropPacks.unshift(migratedPack);
          }
          for (const p of orphans) {
            p.packKey = migratedPack.key;
          }
        }
      }
    } else if (Array.isArray(world.customPropPacks)) {
      this.state.customProps = [];
    }
    if (world.compendiumFolders) {
      this.state.compendiumFolders = {
        actors: Array.isArray(world.compendiumFolders.actors) ? world.compendiumFolders.actors : [],
        items: Array.isArray(world.compendiumFolders.items) ? world.compendiumFolders.items : [],
        maps: Array.isArray(world.compendiumFolders.maps) ? world.compendiumFolders.maps : []
      };
    }
    if (world.compendiumFolderOverrides && typeof world.compendiumFolderOverrides === 'object') {
      const ov = world.compendiumFolderOverrides;
      this.state.compendiumFolderOverrides = {
        actors: ov.actors && typeof ov.actors === 'object' ? { ...ov.actors } : {},
        items: ov.items && typeof ov.items === 'object' ? { ...ov.items } : {},
        maps: ov.maps && typeof ov.maps === 'object' ? { ...ov.maps } : {}
      };
    }
    if (Array.isArray(world.tokens)) {
      const prevById = new Map((this.state.tokens || []).filter(Boolean).map((t) => [t.id, t]));
      const mergedTokens = this.isHostNetwork()
        ? mergeRedactedTokensPreservingGmPrivate(this.state.tokens, world.tokens)
        : world.tokens.map((t) => (t ? { ...t } : t));
      if (!this.isHostNetwork()) {
        const now = Date.now();
        for (const tok of mergedTokens) {
          if (!tok || !tok.id) continue;
          const prev = prevById.get(tok.id);
          if (prev && this.activeDragTokenId && tok.id === this.activeDragTokenId) {
            tok.x = prev.x;
            tok.y = prev.y;
            continue;
          }
          const recent = this._recentLocalMoves instanceof Map ? this._recentLocalMoves.get(tok.id) : null;
          if (recent) {
            if (now - recent.at > 1500) {
              this._recentLocalMoves.delete(tok.id);
            } else {
              const distToFrom = Math.hypot((Number(tok.x) || 0) - recent.fromX, (Number(tok.y) || 0) - recent.fromY);
              const distToTo = Math.hypot((Number(tok.x) || 0) - recent.toX, (Number(tok.y) || 0) - recent.toY);
              if (distToTo <= 2) {
                this._recentLocalMoves.delete(tok.id);
              } else if (distToFrom <= 18 || distToFrom < distToTo) {
                tok.x = recent.toX;
                tok.y = recent.toY;
              }
            }
          }
        }
      }
      this.state.tokens = mergedTokens;
    }
    if (Array.isArray(world.playerInvites)) this.state.playerInvites = world.playerInvites;
    if (Array.isArray(world.strokes)) this.state.strokes = world.strokes;
    if (Array.isArray(world.mapLights)) {
      const activeKey = this.getActiveSceneKey();
      const incoming = world.mapLights
        .filter((l) => l && l.id)
        .map((l) => normalizeMapLight(l, activeKey));
      if (this.isHostNetwork() && world._redactedWorld && Array.isArray(this.state.mapLights)) {
        const preserved = this.state.mapLights.filter(
          (l) => l && (l.sceneKey !== activeKey || l.enabled === false) && !incoming.some((il) => il.id === l.id)
        );
        this.state.mapLights = [...incoming, ...preserved];
      } else {
        this.state.mapLights = incoming;
      }
    } else if (!silent) {
      this.state.mapLights = [];
    }
    if (Array.isArray(world.mapZones)) {
      const activeKey = this.getActiveSceneKey();
      const incoming = world.mapZones
        .filter((z) => z && z.id)
        .map((z) => normalizeMapZone(z, activeKey));
      if (this.isHostNetwork() && world._redactedWorld && Array.isArray(this.state.mapZones)) {
        const preserved = this.state.mapZones.filter(
          (z) => z && (z.sceneKey !== activeKey || z.hidden === true) && !incoming.some((iz) => iz.id === z.id)
        );
        this.state.mapZones = [...incoming, ...preserved];
      } else {
        this.state.mapZones = incoming;
      }
    } else if (!silent) {
      this.state.mapZones = [];
    }
    if (Array.isArray(world.mapTiles)) {
      const activeKey = this.getActiveSceneKey();
      const incoming = world.mapTiles
        .filter((t) => t && t.id)
        .map((t) => normalizeMapTile(t, activeKey));
      if (this.isHostNetwork() && world._redactedWorld && Array.isArray(this.state.mapTiles)) {
        const preserved = this.state.mapTiles.filter(
          (t) => t && (t.sceneKey !== activeKey || t.hidden === true) && !incoming.some((it) => it.id === t.id)
        );
        this.state.mapTiles = [...incoming, ...preserved];
      } else {
        this.state.mapTiles = incoming;
      }
    } else if (!silent) {
      this.state.mapTiles = [];
    }
    if (Array.isArray(world.notes)) {
      if (this.isHostNetwork() && Array.isArray(this.state.notes)) {
        const gmOnlyExisting = this.state.notes.filter((n) => n?.gmOnly && !world.notes.some((wn) => wn?.id === n.id));
        this.state.notes = [...world.notes, ...gmOnlyExisting];
      } else {
        this.state.notes = world.notes;
      }
    }
    if (this.isHostNetwork()) {
      if (world.mediaAssets && typeof world.mediaAssets === 'object') {
        const incomingAssets = normalizeMediaAssets(world.mediaAssets);
        this.state.mediaAssets = world.journal && Array.isArray(world.journal.gmNotes)
          ? incomingAssets
          : { ...(this.state.mediaAssets || {}), ...incomingAssets };
      }
      if (world.journal && Array.isArray(world.journal.gmNotes)) {
        this.state.journal = {
          gmFolders: Array.isArray(world.journal.gmFolders) ? world.journal.gmFolders : [],
          gmNotes: world.journal.gmNotes,
          playerJournals: world.journal.playerJournals && typeof world.journal.playerJournals === 'object'
            ? world.journal.playerJournals
            : {},
          receivedReveals: []
        };
      }
      this.syncAllMediaAssetsFromState?.();
    } else {
      if (world.mediaAssets && typeof world.mediaAssets === 'object') {
        this.state.mediaAssets = normalizeMediaAssets(world.mediaAssets);
      } else {
        this.state.mediaAssets = {};
      }
      const selfSeat = this.getSelfSeatKey();
      const prevJournal = this.state.journal || { gmFolders: [], gmNotes: [], playerJournals: {}, receivedReveals: [] };
      const incomingJ = world.journal && typeof world.journal === 'object' ? world.journal : null;
      const nextPjMap = {};
      if (incomingJ?.playerJournal && selfSeat) {
        nextPjMap[selfSeat] = incomingJ.playerJournal;
      } else if (selfSeat && prevJournal.playerJournals?.[selfSeat]) {
        nextPjMap[selfSeat] = prevJournal.playerJournals[selfSeat];
      }
      this.state.journal = {
        gmFolders: [],
        gmNotes: [],
        playerJournals: nextPjMap,
        receivedReveals: Array.isArray(incomingJ?.receivedReveals)
          ? incomingJ.receivedReveals
          : (Array.isArray(prevJournal.receivedReveals) ? prevJournal.receivedReveals : [])
      };
    }
    if (world.combat && typeof world.combat === 'object') {
      const rawIdx = Number(world.combat.turnIndex);
      this.state.combat = {
        active: Boolean(world.combat.active),
        round: Math.max(1, Math.trunc(Number(world.combat.round) || 1)),
        turnIndex: Number.isFinite(rawIdx) ? Math.trunc(rawIdx) : 0,
        order: Array.isArray(world.combat.order) ? world.combat.order : []
      };
    }
    if (this.isHostNetwork()) {
      if (world.sceneWeathers && typeof world.sceneWeathers === 'object') {
        this.state.sceneWeathers = JSON.parse(JSON.stringify(world.sceneWeathers));
      } else if (!silent) {
        this.state.sceneWeathers = {};
      }
      if (world.sceneLayers && typeof world.sceneLayers === 'object') {
        this.state.sceneLayers = JSON.parse(JSON.stringify(world.sceneLayers));
      } else if (!silent) {
        this.state.sceneLayers = {};
      }
      if (world.sceneLighting && typeof world.sceneLighting === 'object') {
        this.state.sceneLighting = JSON.parse(JSON.stringify(world.sceneLighting));
      } else if (!silent) {
        this.state.sceneLighting = {};
      }
      if (!this.state.sceneLighting || typeof this.state.sceneLighting !== 'object') {
        this.state.sceneLighting = {};
      }
      const activeKey = this.getActiveSceneKey();
      this.state.sceneLighting[activeKey] = normalizeSceneLighting({
        dynamicLighting: this.state.dynamicLighting,
        rememberExplored: this.state.rememberExplored,
        exploredMask: this.state.exploredMask,
        exploredRev: this.state.exploredRev,
        ambient: this.state.sceneAmbientLight
      });
      if (world.gmScreen && typeof world.gmScreen === 'object') {
        this.state.gmScreen = JSON.parse(JSON.stringify(world.gmScreen));
      }
      const invites = Selector.getPlayerInvites(this.state);
      const assignedIds = invites.flatMap((inv) => (Array.isArray(inv?.tokenIds) ? inv.tokenIds : []));
      const curIds = new Set((this.state.tokens || []).map((t) => t.id));
      if (assignedIds.some((id) => id && !curIds.has(id))) {
        this.state.tokens = mergeAssignedTokensForScene({
          targetTokens: this.state.tokens,
          sourceTokens: this.state.tokens,
          sceneLayers: this.state.sceneLayers,
          playerInvites: invites,
          grid: this.state.grid,
          snapFn: (wx, wy, sz) => Selector.snapPosition(this.state, wx, wy, sz)
        });
      }
      this.state.publicClocks = Selector.getPublicClocks(this.state);
    } else {
      this.state.sceneLayers = {};
      this.state.sceneLighting = {};
      this.state.gmScreen = null;
      this.state.gmScreenOpen = false;
      if (Array.isArray(world.publicClocks)) {
        this.state.publicClocks = JSON.parse(JSON.stringify(world.publicClocks));
      }
    }
    if (!this.isHostNetwork()) {
      this.syncPlayerRoleState();
    } else {
      const keepSel = this.state.selectedTokenId && this.state.tokens.some((t) => t.id === this.state.selectedTokenId);
      if (!keepSel) {
        this.state.selectedTokenId = this.state.tokens[0] ? this.state.tokens[0].id : null;
      }
    }
    this.notify({
      syncExplored: true,
      redrawMap: true,
      redrawGrid: true,
      redrawDraw: true,
      redrawFog: true,
      skipVaultSave: silent
    });
  }
};

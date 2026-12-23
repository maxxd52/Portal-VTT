import test from 'node:test';
import assert from 'node:assert/strict';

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

const { createInitialState } = await import('../js/core/model.js?v=20261223a3');
const { Service } = await import('../js/core/service.js?v=20261223a3');

const {
  isUvttFileName,
  mapUvttColorToTone,
  inferUvttAmbient,
  parseUvttDataUrl,
  parseUvttMap
} = await import('../js/utils/uvttImporter.js?v=20261223a3');

function resetServiceState(role = 'gm', isHostGm = role === 'gm') {
  Service.cancelAllTokenGlides();
  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = role;
  Service.state.isHostGm = isHostGm;
  return Service.state;
}

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('isUvttFileName matches .dd2vtt and .uvtt case-insensitively', () => {
  assert.equal(isUvttFileName('dungeon.dd2vtt'), true);
  assert.equal(isUvttFileName('tavern.UVTT'), true);
  assert.equal(isUvttFileName('Crypt.Dd2Vtt'), true);
  assert.equal(isUvttFileName('map.png'), false);
  assert.equal(isUvttFileName('campaign.portal'), false);
  assert.equal(isUvttFileName(''), false);
});

test('parseUvttDataUrl detects image MIME from base64 prefix or preserves data URL', () => {
  assert.equal(parseUvttDataUrl(PNG_B64), `data:image/png;base64,${PNG_B64}`);
  assert.equal(parseUvttDataUrl('/9j/4AAQSkZJRg=='), 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert.equal(parseUvttDataUrl('UklGRgAAAABXRUJQ'), 'data:image/webp;base64,UklGRgAAAABXRUJQ');
  assert.equal(parseUvttDataUrl('data:image/webp;base64,ABC='), 'data:image/webp;base64,ABC=');
  assert.equal(parseUvttDataUrl(''), '');
});

test('mapUvttColorToTone maps UVTT hex colors to Portal tones', () => {
  assert.equal(mapUvttColorToTone('ffffa040'), 'warm');
  assert.equal(mapUvttColorToTone('#ffa832'), 'warm');
  assert.equal(mapUvttColorToTone('ffa0c8ff'), 'cool');
  assert.equal(mapUvttColorToTone('#c040ff'), 'magic');
  assert.equal(mapUvttColorToTone('#ff3030'), 'danger');
  assert.equal(mapUvttColorToTone('#ffffff'), 'neutral');
});

test('inferUvttAmbient maps environment ambient_light luminance and baked_lighting', () => {
  assert.equal(inferUvttAmbient({ ambient_light: '#111111' }, 0), 'darkness');
  assert.equal(inferUvttAmbient({ ambient_light: 'ff304060' }, 2), 'night');
  assert.equal(inferUvttAmbient({ ambient_light: '#e8e8e8' }, 0), 'day');
  assert.equal(inferUvttAmbient({ baked_lighting: false }, 3), 'night');
  assert.equal(inferUvttAmbient({}, 0), 'day');
});

test('parseUvttMap converts 24x16 multi-room UVTT with walls, terrain, portals, lights, and ambient', () => {
  const sample = {
    format: 0.3,
    resolution: {
      map_origin: { x: 0, y: 0 },
      map_size: { x: 24, y: 16 },
      pixels_per_grid: 100
    },
    line_of_sight: [
      [
        { x: 1, y: 1 },
        { x: 10, y: 1 },
        { x: 10, y: 8 }
      ]
    ],
    objects_line_of_sight: [
      [
        { x: 4, y: 4 },
        { x: 6, y: 4 }
      ]
    ],
    portals: [
      {
        bounds: [{ x: 10, y: 3 }, { x: 10, y: 4 }],
        closed: true
      },
      {
        bounds: [{ x: 5, y: 1 }, { x: 6, y: 1 }],
        closed: false
      }
    ],
    lights: [
      {
        position: { x: 12, y: 8 },
        range: 4,
        color: 'ffffa040'
      }
    ],
    environment: {
      baked_lighting: false,
      ambient_light: 'ff384870'
    },
    image: PNG_B64
  };

  const parsed = parseUvttMap(JSON.stringify(sample), { fileName: 'Crypt_Level1.dd2vtt' });
  assert.equal(parsed.name, 'Crypt_Level1');
  assert.equal(parsed.imageWidth, 2400);
  assert.equal(parsed.imageHeight, 1600);
  assert.deepEqual(parsed.bounds, { x: 0, y: 0, width: 2400, height: 1600 });
  assert.equal(parsed.grid.type, 'square');
  assert.equal(parsed.grid.cellSize, 100);
  assert.equal(parsed.grid.offsetX, 0);
  assert.equal(parsed.grid.offsetY, 0);
  assert.equal(parsed.ambient, 'night');
  assert.equal(parsed.imageDataUrl, `data:image/png;base64,${PNG_B64}`);

  const solidWalls = parsed.walls.filter((w) => w.kind === 'wall' && w.door === 'none');
  const terrainWalls = parsed.walls.filter((w) => w.kind === 'terrain');
  const doors = parsed.walls.filter((w) => w.door === 'normal');
  assert.equal(solidWalls.length, 2);
  assert.deepEqual(
    { x1: solidWalls[0].x1, y1: solidWalls[0].y1, x2: solidWalls[0].x2, y2: solidWalls[0].y2 },
    { x1: 100, y1: 100, x2: 1000, y2: 100 }
  );
  assert.equal(terrainWalls.length, 1);
  assert.equal(doors.length, 2);
  assert.equal(doors[0].open, false);
  assert.equal(doors[1].open, true);

  assert.equal(parsed.mapLights.length, 1);
  assert.equal(parsed.mapLights[0].x, 1200);
  assert.equal(parsed.mapLights[0].y, 800);
  assert.equal(parsed.mapLights[0].radiusMeters, 6);
  assert.equal(parsed.mapLights[0].tone, 'warm');
  assert.deepEqual(parsed.stats, {
    wallCount: 2,
    terrainCount: 1,
    doorCount: 2,
    lightCount: 1
  });
});

test('parseUvttMap handles portrait letterboxing (bounds.x > 300) and non-zero map_origin', () => {
  const portrait = {
    resolution: {
      map_origin: { x: 2, y: 3 },
      map_size: { x: 10, y: 20 },
      pixels_per_grid: 70
    },
    line_of_sight: [
      [
        { x: 2, y: 3 },
        { x: 12, y: 3 }
      ]
    ],
    lights: [
      { position: { x: 7, y: 13 }, range: 2, color: '#60b0ff' }
    ],
    image: PNG_B64
  };

  const parsed = parseUvttMap(portrait, { fileName: 'tower.uvtt' });
  // Stage is 2400x1600, 10x20 aspect is 0.5 -> width=800, height=1600, bounds.x=800
  assert.deepEqual(parsed.bounds, { x: 800, y: 0, width: 800, height: 1600 });
  assert.equal(parsed.grid.cellSize, 80);
  assert.equal(parsed.grid.offsetX, 0); // 800 % 80 === 0 (not clamped to 300!)
  assert.equal(parsed.grid.offsetY, 0);

  assert.equal(parsed.walls.length, 1);
  assert.equal(parsed.walls[0].x1, 800);
  assert.equal(parsed.walls[0].y1, 0);
  assert.equal(parsed.walls[0].x2, 1600);
  assert.equal(parsed.walls[0].y2, 0);

  assert.equal(parsed.mapLights[0].x, 1200);
  assert.equal(parsed.mapLights[0].y, 800);
  assert.equal(parsed.mapLights[0].tone, 'cool');
});

test('parseUvttMap skips degenerate wall segments and tolerates missing optional arrays', () => {
  const minimal = {
    resolution: {
      map_size: { x: 12, y: 8 },
      pixels_per_grid: 100
    },
    line_of_sight: [
      [
        { x: 1, y: 1 },
        { x: 1, y: 1 },
        { x: 4, y: 1 }
      ]
    ],
    image: PNG_B64
  };

  const parsed = parseUvttMap(minimal);
  assert.equal(parsed.name, 'Mapa UVTT');
  assert.equal(parsed.walls.length, 1);
  assert.equal(parsed.mapLights.length, 0);
  assert.equal(parsed.ambient, 'day');
});

test('parseUvttMap throws clear errors for invalid JSON, missing resolution, or missing image', () => {
  assert.throws(() => parseUvttMap('{bad json'), /JSON/i);
  assert.throws(() => parseUvttMap({ image: PNG_B64 }), /map_size/i);
  assert.throws(() => parseUvttMap({ resolution: { map_size: { x: 10, y: 10 } } }), /imagen/i);
});

test('Service.importUvttMap imports map, grid, walls, doors, lights, and ambient for GM and activates scene', async () => {
  const state = resetServiceState('gm', true);
  const sample = {
    resolution: {
      map_origin: { x: 0, y: 0 },
      map_size: { x: 24, y: 16 },
      pixels_per_grid: 100
    },
    line_of_sight: [[{ x: 1, y: 1 }, { x: 5, y: 1 }]],
    portals: [{ bounds: [{ x: 5, y: 1 }, { x: 6, y: 1 }], closed: true }],
    lights: [{ position: { x: 3, y: 3 }, range: 4, color: 'ffffa040' }],
    environment: { ambient_light: 'ff384870' },
    image: PNG_B64
  };

  const result = await Service.importUvttMap(JSON.stringify(sample), 'Catacumbas.dd2vtt', {
    activate: true,
    converter: { sourceToWebPDataUrl: async (url) => url }
  });

  assert.ok(result?.entry?.key);
  const key = result.entry.key;
  assert.equal(result.entry.name, 'Catacumbas');
  assert.equal(state.customMaps.some((m) => m.key === key), true);
  assert.equal(state.mapGrids[key].cellSize, 100);
  assert.equal(state.sceneLighting[key].ambient, 'night');
  assert.equal(state.sceneLayers[key].walls.length, 2);
  assert.equal(state.mapLights.filter((l) => l.sceneKey === key).length, 1);
  assert.equal(state.activeMapKey, key);
  assert.equal(state.walls.length, 2);
  assert.equal(state.sceneAmbientLight, 'night');
});

test('Service.importUvttMap rejects non-host player without mutating state', async () => {
  const state = resetServiceState('player', false);
  const prevMapCount = state.customMaps.length;
  const sample = {
    resolution: { map_size: { x: 10, y: 10 }, pixels_per_grid: 70 },
    image: PNG_B64
  };

  const res = await Service.importUvttMap(JSON.stringify(sample), 'Secret.uvtt');
  assert.equal(res, null);
  assert.equal(state.customMaps.length, prevMapCount);
});

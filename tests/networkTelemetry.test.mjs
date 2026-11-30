import test from 'node:test';
import assert from 'node:assert/strict';

const {
  estimatePayloadBytes,
  createTelemetryState,
  recordTelemetryPacket,
  summarizeWebRtcStats,
  formatBytes,
  buildTelemetrySnapshot
} = await import('../js/utils/networkTelemetryModel.js?v=20261129a5');

const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261129a5');

test('estimatePayloadBytes measures ASCII and multi-byte UTF-8 accurately', () => {
  assert.equal(estimatePayloadBytes('abc'), 3);
  assert.equal(estimatePayloadBytes('áéí'), 6);
  const obj = { kind: 'PING', text: 'ñ' };
  assert.equal(estimatePayloadBytes(obj), Buffer.byteLength(JSON.stringify(obj), 'utf8'));
  assert.equal(estimatePayloadBytes(undefined), 0);
});

test('recordTelemetryPacket accumulates TX/RX/saved bytes and sorts kinds by total bytes descending', () => {
  const state = createTelemetryState(1000);
  recordTelemetryPacket(state, { direction: 'tx', kind: 'TOKEN_MOVE', bytes: 120, nowMs: 1100 });
  recordTelemetryPacket(state, { direction: 'tx', kind: 'WORLD_SYNC', bytes: 2400, savedBytes: 18000, nowMs: 1200 });
  recordTelemetryPacket(state, { direction: 'rx', kind: 'WORLD_SYNC', bytes: 900, nowMs: 1300 });
  recordTelemetryPacket(state, { direction: 'rx', kind: 'DICE_ROLL', bytes: 300, nowMs: 1400 });

  const snap = buildTelemetrySnapshot(state, { activeDataPeers: 2, activeMediaCalls: 1, nowMs: 6000 });
  assert.equal(snap.uptimeSec, 5);
  assert.equal(snap.txBytes, 2520);
  assert.equal(snap.rxBytes, 1200);
  assert.equal(snap.txCount, 2);
  assert.equal(snap.rxCount, 2);
  assert.equal(snap.savedBytes, 18000);
  assert.equal(snap.savedCount, 1);
  assert.equal(snap.activeDataPeers, 2);
  assert.equal(snap.activeMediaCalls, 1);
  assert.equal(snap.kinds[0].kind, 'WORLD_SYNC');
  assert.equal(snap.kinds[0].txBytes, 2400);
  assert.equal(snap.kinds[0].rxBytes, 900);
  assert.equal(snap.kinds[0].savedBytes, 18000);
  assert.equal(snap.kinds[1].kind, 'DICE_ROLL');
  assert.equal(snap.kinds[2].kind, 'TOKEN_MOVE');
});

test('formatBytes formats B, KB, and MB cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');
});

test('summarizeWebRtcStats detects p2p-direct vs turn-relay, RTT, audio bytes, and DataChannel bytes', () => {
  const directStats = [
    { id: 'lc1', type: 'local-candidate', candidateType: 'host' },
    { id: 'rc1', type: 'remote-candidate', candidateType: 'srflx' },
    {
      id: 'cp1',
      type: 'candidate-pair',
      state: 'succeeded',
      nominated: true,
      localCandidateId: 'lc1',
      remoteCandidateId: 'rc1',
      currentRoundTripTime: 0.042
    },
    { id: 'out1', type: 'outbound-rtp', kind: 'audio', bytesSent: 12000 },
    { id: 'in1', type: 'inbound-rtp', kind: 'audio', bytesReceived: 9500 },
    { id: 'dc1', type: 'data-channel', bytesSent: 3000, bytesReceived: 1400, messagesSent: 5, messagesReceived: 3 }
  ];
  const direct = summarizeWebRtcStats(directStats);
  assert.equal(direct.transportMode, 'p2p-direct');
  assert.equal(direct.rttMs, 42);
  assert.equal(direct.audioTxBytes, 12000);
  assert.equal(direct.audioRxBytes, 9500);
  assert.equal(direct.dcTxBytes, 3000);
  assert.equal(direct.dcRxBytes, 1400);
  assert.equal(direct.dcMessagesSent, 5);
  assert.equal(direct.dcMessagesReceived, 3);

  const relayStats = [
    { id: 'lc2', type: 'local-candidate', candidateType: 'relay' },
    { id: 'rc2', type: 'remote-candidate', candidateType: 'srflx' },
    {
      id: 'cp2',
      type: 'candidate-pair',
      state: 'succeeded',
      selected: true,
      localCandidateId: 'lc2',
      remoteCandidateId: 'rc2',
      currentRoundTripTime: 0.118
    }
  ];
  const relay = summarizeWebRtcStats(relayStats);
  assert.equal(relay.transportMode, 'turn-relay');
  assert.equal(relay.rttMs, 118);
});

test('RealtimeBridge.send and incoming data populate telemetry with fan-out multiplier', () => {
  RealtimeBridge.disconnect();
  RealtimeBridge.resetTelemetry();

  const sentA = [];
  const sentB = [];
  const connA = { open: true, send: (d) => sentA.push(d) };
  const connB = { open: true, send: (d) => sentB.push(d) };
  RealtimeBridge.hostConns.add(connA);
  RealtimeBridge.hostConns.add(connB);

  const payload = { kind: 'TOKEN_MOVE', tokenId: 't1', x: 100, y: 200 };
  RealtimeBridge.send(payload);

  assert.equal(sentA.length, 1);
  assert.equal(sentB.length, 1);
  const expectedWireBytes = estimatePayloadBytes(sentA[0]);

  const snap = RealtimeBridge.getTelemetrySnapshot();
  assert.equal(snap.txCount, 2);
  assert.equal(snap.txBytes, expectedWireBytes * 2);
  assert.equal(snap.activeDataPeers, 2);
  const bucket = snap.kinds.find((k) => k.kind === 'TOKEN_MOVE');
  assert.ok(bucket);
  assert.equal(bucket.txCount, 2);
  assert.equal(bucket.txBytes, expectedWireBytes * 2);

  RealtimeBridge.disconnect();
  RealtimeBridge.resetTelemetry();
});

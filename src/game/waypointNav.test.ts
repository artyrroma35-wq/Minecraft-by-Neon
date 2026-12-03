import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWaypointNavigation,
  formatDistanceMeters,
  mapCanvasToWorldCoords,
} from './waypointNav';

test('formatDistanceMeters formats meters and kilometers cleanly', () => {
  assert.equal(formatDistanceMeters(0), '0 м');
  assert.equal(formatDistanceMeters(47.6), '48 м');
  assert.equal(formatDistanceMeters(1250), '1.3 км');
});

test('computeWaypointNavigation points straight ahead when facing target', () => {
  // Target is due North (-Z), player faces North (0°)
  const north = computeWaypointNavigation(0, 24, 0, 0, { x: 0, y: 24, z: -40 });
  assert.equal(north.arrow, '↑');
  assert.equal(north.distanceLabel, '40 м');
  assert.equal(north.arrived, false);
  assert.equal(north.elevationLabel, '');

  // Target is due East (+X), player faces North (0°) -> right arrow
  const east = computeWaypointNavigation(0, 24, 0, 0, { x: 30, y: 34, z: 0 });
  assert.equal(east.arrow, '→');
  assert.equal(east.relativeDeg, 90);
  assert.equal(east.elevationLabel, '▲+10');

  // Target is due West (-X), player faces North (0°) -> left arrow
  const west = computeWaypointNavigation(0, 24, 0, 0, { x: -20, y: 12, z: 0 });
  assert.equal(west.arrow, '←');
  assert.equal(west.relativeDeg, -90);
  assert.equal(west.elevationLabel, '▼-12');
});

test('computeWaypointNavigation detects arrival within radius', () => {
  const arrived = computeWaypointNavigation(10, 24, 10, 180, { x: 12, y: 24, z: 12 });
  assert.equal(arrived.arrived, true);
  assert.equal(arrived.arrow, '★');
});

test('mapCanvasToWorldCoords maps center and corners accurately', () => {
  assert.deepEqual(mapCanvasToWorldCoords(0.5, 0.5, 10, -20, 64), { x: 10, z: -20 });
  assert.deepEqual(mapCanvasToWorldCoords(0, 0, 0, 0, 64), { x: -64, z: -64 });
  assert.deepEqual(mapCanvasToWorldCoords(1, 1, 0, 0, 64), { x: 64, z: 64 });
});

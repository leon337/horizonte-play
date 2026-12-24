import * as THREE from 'three';
import { heightAt, insideWorld, LAKE, distanceToLake } from './terrain.js';

const SAVE_KEY = 'horizonte-sandbox-blocks-v1';
const PALETTE = [
  { label: 'Coral', color: '#ff8c72' },
  { label: 'Azul', color: '#63b5f8' },
  { label: 'Amarelo', color: '#ffe082' }
];
const MAX_PERSISTED = 1000;
const GRID_SIZE = 2.6;
export const BLOCK_COLORS = PALETTE;

export function snapToGrid(value) {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}
export function canBuildAt(x, z, avatar, colliders = []) {
  if (!insideWorld(x, z) || distanceToLake(x, z) < LAKE.radius + 2.4) return false;
  if (Math.hypot(x - avatar.x, z - avatar.z) < 3.1) return false;
  return !colliders.some(item => Math.hypot(item.x - x, item.z - z) < (item.radius || 1) + 1.2);
}

export function createBuildingSystem(scene, baseColliders, { restoreSaved = true } = {}) {
  const box = new THREE.BoxGeometry(2.35, 2.35, 2.35);
  const mats = PALETTE.map(item => new THREE.MeshStandardMaterial({
    color: item.color, flatShading: true, roughness: 0.79
  }));
  const hexMats = new Map();
  const blocks = [];
  const colliders = [];
  const limit = Infinity;

  function resolveMaterial(color) {
    if (Number.isInteger(color) && color >= 0 && color < mats.length) return mats[color];
    const hex = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)
      ? color.toLowerCase()
      : PALETTE[0].color;
    if (!hexMats.has(hex)) {
      hexMats.set(hex, new THREE.MeshStandardMaterial({
        color: hex, flatShading: true, roughness: 0.76
      }));
    }
    return hexMats.get(hex);
  }

  function save() {
    try {
      const slice = blocks.slice(-MAX_PERSISTED).map(({ x, z, yLevel, color }) => ({ x, z, yLevel, color }));
      localStorage.setItem(SAVE_KEY, JSON.stringify(slice));
    } catch {
      // A navegação continua normalmente mesmo sem armazenamento disponível.
    }
  }

  function addBlock(x, z, color, persist = true, yLevel = 0) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    x = snapToGrid(x);
    z = snapToGrid(z);
    const level = Math.max(0, Math.min(8, Number.isInteger(yLevel) ? yLevel : 0));
    const isHex = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
    const validIndex = Number.isInteger(color) && color >= 0 && color < PALETTE.length;
    if (!isHex && !validIndex) return false;
    if (level === 0 && !canBuildAt(x, z, { x: 0, z: 6 }, [...baseColliders, ...colliders])) {
      return false;
    }
    if (level > 0 && (!insideWorld(x, z) || distanceToLake(x, z) < LAKE.radius + 2.4)) {
      return false;
    }
    if (blocks.some(b => b.x === x && b.z === z && b.yLevel === level)) return false;

    const mesh = new THREE.Mesh(box, resolveMaterial(color));
    mesh.position.set(x, heightAt(x, z) + 1.175 + level * 2.35, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    let collider = null;
    if (level === 0) {
      collider = { x, z, radius: 1.55 };
      colliders.push(collider);
    }
    blocks.push({ x, z, yLevel: level, color, mesh, collider });
    if (persist) save();
    return true;
  }

  function addCreativeStructure({ type = 'bloco', x, z, color = 0 } = {}) {
    const gx = snapToGrid(x);
    const gz = snapToGrid(z);
    const offsets = [];
    switch (type) {
      case 'torre':
        offsets.push([0, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0]);
        break;
      case 'arco':
        offsets.push([-1, 0, 0], [1, 0, 0], [-1, 1, 0], [1, 1, 0], [0, 2, 0], [-1, 2, 0], [1, 2, 0]);
        break;
      case 'piramide':
        offsets.push(
          [-1, 0, -1], [1, 0, -1], [-1, 0, 1], [1, 0, 1],
          [0, 0, 0], [0, 1, 0], [0, 2, 0]
        );
        break;
      case 'ponte':
        offsets.push([-2, 0, 0], [-1, 1, 0], [0, 1, 0], [1, 1, 0], [2, 0, 0]);
        break;
      case 'pavilhao':
        offsets.push(
          [-1, 0, -1], [1, 0, -1], [-1, 0, 1], [1, 0, 1],
          [-1, 1, -1], [1, 1, -1], [-1, 1, 1], [1, 1, 1],
          [0, 2, 0], [-1, 2, 0], [1, 2, 0], [0, 2, -1], [0, 2, 1]
        );
        break;
      case 'escultura':
        offsets.push([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 1, 1], [0, 2, 1], [-1, 2, 0]);
        break;
      default:
        offsets.push([0, 0, 0]);
    }
    let placed = 0;
    for (const [ox, oy, oz] of offsets) {
      if (addBlock(gx + ox * GRID_SIZE, gz + oz * GRID_SIZE, color, false, oy)) {
        placed++;
      }
    }
    if (placed > 0) save();
    return placed > 0;
  }

  function placeInFront(avatar, yaw, color) {
    const x = snapToGrid(avatar.x - Math.sin(yaw) * 5.4);
    const z = snapToGrid(avatar.z - Math.cos(yaw) * 5.4);
    if (!canBuildAt(x, z, avatar, [...baseColliders, ...colliders])) return false;
    return addBlock(x, z, color);
  }
  function removeLast() {
    const last = blocks.pop();
    if (!last) return false;
    scene.remove(last.mesh);
    if (last.collider) {
      const idx = colliders.indexOf(last.collider);
      if (idx >= 0) colliders.splice(idx, 1);
    }
    save();
    return true;
  }
  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || '[]');
      if (!Array.isArray(saved)) return;
      saved.slice(-MAX_PERSISTED).forEach(item => {
        if (item && Number.isFinite(item.x) && Number.isFinite(item.z)) {
          addBlock(item.x, item.z, item.color, false, item.yLevel || 0);
        }
      });
    } catch {
      // Ignora dados antigos ou inválidos.
    }
  }
  if (restoreSaved) restore();

  return {
    addBlock, addCreativeStructure, placeInFront, removeLast, colliders,
    get count() { return blocks.length; }, limit
  };
}

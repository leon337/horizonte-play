import * as THREE from 'three';

const mat = color => new THREE.MeshStandardMaterial({
  color, roughness: 0.78, metalness: 0.02, flatShading: true
});

function box(parent, color, w, h, d, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function badgeTexture(name, role, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#141e33e0';
  ctx.beginPath();
  ctx.roundRect(8, 12, 496, 104, 24);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.font = '900 38px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name.toLocaleUpperCase('pt-BR'), 256, 48);
  ctx.font = '600 22px Arial, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(role.slice(0, 32), 256, 86);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function speechTexture(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffffea';
  ctx.beginPath();
  ctx.roundRect(10, 10, 620, 168, 28);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.font = '700 28px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#111827';
  const words = String(text || '').slice(0, 110).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > 560 && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 3);
  const startY = 94 - (shown.length - 1) * 18;
  shown.forEach((l, i) => ctx.fillText(l, 320, startY + i * 36));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createSwarmCharacter(scene, def) {
  const root = new THREE.Group();
  scene.add(root);
  const rig = new THREE.Group();
  root.add(rig);

  box(rig, def.color, 0.88, 0.88, 0.50, 0, 1.54, 0);
  box(rig, def.accent, 0.84, 0.16, 0.54, 0, 1.96, 0);
  box(rig, '#ffe1ab', 0.60, 0.60, 0.58, 0, 2.32, 0);
  box(rig, def.hat, 0.68, 0.22, 0.66, 0, 2.70, 0);
  for (const x of [-0.14, 0.14]) {
    box(rig, '#243044', 0.07, 0.09, 0.025, x, 2.35, -0.305);
  }
  box(rig, '#944c65', 0.16, 0.035, 0.022, 0, 2.20, -0.309);

  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  leftArm.position.set(-0.60, 1.86, 0);
  rightArm.position.set(0.60, 1.86, 0);
  leftLeg.position.set(-0.22, 1.10, 0);
  rightLeg.position.set(0.22, 1.10, 0);
  box(leftArm, '#ffe1ab', 0.29, 0.70, 0.34, 0, -0.36, 0);
  box(rightArm, '#ffe1ab', 0.29, 0.70, 0.34, 0, -0.36, 0);
  box(leftLeg, '#3b4a6b', 0.34, 0.94, 0.40, 0, -0.47, 0);
  box(rightLeg, '#3b4a6b', 0.34, 0.94, 0.40, 0, -0.47, 0);
  box(leftLeg, '#1e293b', 0.38, 0.18, 0.52, 0, -0.88, -0.08);
  box(rightLeg, '#1e293b', 0.38, 0.18, 0.52, 0, -0.88, -0.08);
  rig.add(leftArm, rightArm, leftLeg, rightLeg);

  const label = new THREE.Sprite(new THREE.SpriteMaterial({
    map: badgeTexture(def.name, def.role, def.color),
    transparent: true, depthWrite: false
  }));
  label.position.set(0, 3.55, 0);
  label.scale.set(3.9, 0.96, 1);
  root.add(label);

  const bubbleMat = new THREE.SpriteMaterial({
    transparent: true, depthWrite: false, opacity: 0.98
  });
  const bubble = new THREE.Sprite(bubbleMat);
  bubble.position.set(0, 4.95, 0);
  bubble.scale.set(5.4, 1.62, 1);
  bubble.visible = false;
  root.add(bubble);
  let lastRenderedLine = '';
  let bubbleHideAt = 0;

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.72, 20),
    new THREE.MeshBasicMaterial({
      color: '#1b3440', transparent: true, opacity: 0.2, depthWrite: false
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  function update({ x, y, z, heading, walking, action, time, lastLine }) {
    root.position.set(x, y, z);
    root.rotation.y = heading;
    shadow.position.set(x, y + 0.035, z);

    if (lastLine && lastLine !== lastRenderedLine) {
      lastRenderedLine = lastLine;
      if (bubbleMat.map) bubbleMat.map.dispose();
      bubbleMat.map = speechTexture(lastLine, def.color);
      bubbleMat.needsUpdate = true;
      bubble.visible = true;
      bubbleHideAt = time + 8.5;
    } else if (bubble.visible && time > bubbleHideAt) {
      bubble.visible = false;
    }

    const swing = Math.sin(time * 9.5) * (walking ? 0.46 : 0.015);
    leftArm.rotation.x = swing;
    rightArm.rotation.x = -swing;
    leftLeg.rotation.x = -swing;
    rightLeg.rotation.x = swing;
    rightArm.rotation.z = 0;
    rig.position.y = walking
      ? Math.abs(Math.cos(time * 9.5)) * 0.05
      : Math.sin(time * 1.9) * 0.02;

    if (action === 'talk') {
      rightArm.rotation.z = -0.60 + Math.sin(time * 5.2) * 0.24;
      rightArm.rotation.x = -0.45;
    }
  }

  return { root, update };
}

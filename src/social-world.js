// Renderizador 3D arquitetônico e organizado para as criações dos agentes no mapa em branco.
import * as THREE from 'three';

function stdMat(color, opts = {}) {
  const safeColor = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : '#60a5fa';
  return new THREE.MeshStandardMaterial({
    color: safeColor, flatShading: true, roughness: 0.72, metalness: 0.06, ...opts
  });
}

function addBox(group, mat, w, h, d, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function makeSignSprite(text, borderColor = '#38bdf8') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0f172ae8';
  ctx.beginPath();
  ctx.roundRect(8, 12, 496, 104, 20);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = borderColor;
  ctx.stroke();
  ctx.font = '800 30px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(String(text || 'Marco').slice(0, 28), 256, 66);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false
  }));
  sprite.scale.set(4.4, 1.1, 1);
  return sprite;
}

function buildStructureMesh(obj) {
  const group = new THREE.Group();
  const main = stdMat(obj.color);
  const stone = stdMat('#e2e8f0');
  const dark = stdMat('#334155');
  const wood = stdMat('#7c4a2d');
  const glass = stdMat('#bae6fd', { emissive: '#38bdf8', emissiveIntensity: 0.35, roughness: 0.2 });
  const gold = stdMat('#facc15', { metalness: 0.35, roughness: 0.35 });
  const type = obj.type || 'casa';

  if (type === 'torre' || type === 'obelisco') {
    // Base de pedra + corpo com janelas + mirante + bandeira no topo.
    addBox(group, stone, 3.6, 0.5, 3.6, 0, 0.25, 0);
    const floors = type === 'obelisco' ? 5 : 4;
    for (let i = 0; i < floors; i++) {
      const w = Math.max(1.2, 2.7 - i * (type === 'obelisco' ? 0.32 : 0.14));
      const y = 0.5 + i * 2.0 + 1.0;
      addBox(group, main, w, 2.0, w, 0, y, 0);
      addBox(group, glass, w * 0.42, 0.7, w + 0.08, 0, y + 0.1, 0);
      addBox(group, glass, w + 0.08, 0.7, w * 0.42, 0, y + 0.1, 0);
    }
    const topY = 0.5 + floors * 2.0;
    addBox(group, stone, 2.5, 0.28, 2.5, 0, topY + 0.14, 0);
    addBox(group, dark, 0.14, 2.1, 0.14, 0, topY + 1.2, 0);
    addBox(group, gold, 1.1, 0.55, 0.08, 0.55, topY + 1.85, 0);
  } else if (type === 'casa') {
    // Casa completa: fundação, paredes, telhado, porta, janelas iluminadas e chaminé.
    addBox(group, stone, 5.2, 0.35, 4.8, 0, 0.18, 0);
    addBox(group, main, 4.4, 2.9, 4.0, 0, 1.8, 0);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 2.1, 4), dark);
    roof.position.set(0, 4.25, 0);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    group.add(roof);
    addBox(group, stone, 0.65, 1.6, 0.65, 1.2, 4.3, -0.8);
    addBox(group, wood, 1.0, 1.9, 0.14, 0, 1.3, 2.02);
    for (const dx of [-1.25, 1.25]) {
      addBox(group, glass, 0.85, 0.85, 0.14, dx, 1.95, 2.02);
      addBox(group, glass, 0.85, 0.85, 0.14, dx, 1.95, -2.02);
    }
  } else if (type === 'pavilhao') {
    // Gazebo/pavilhão aberto com 4 colunas, teto piramidal e mesa central.
    addBox(group, stone, 5.2, 0.32, 5.2, 0, 0.16, 0);
    for (const [cx, cz] of [[-2.1, -2.1], [2.1, -2.1], [-2.1, 2.1], [2.1, 2.1]]) {
      addBox(group, stone, 0.45, 3.2, 0.45, cx, 1.9, cz);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.1, 1.7, 4), main);
    roof.position.set(0, 4.35, 0);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    group.add(roof);
    addBox(group, wood, 1.8, 0.18, 1.8, 0, 1.1, 0);
    addBox(group, dark, 0.35, 0.8, 0.35, 0, 0.65, 0);
  } else if (type === 'praca') {
    // Praça octogonal com fonte central de água azul e 4 bancos de madeira.
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(5.0, 5.3, 0.24, 8), stone);
    floor.position.set(0, 0.12, 0);
    floor.receiveShadow = true;
    group.add(floor);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.0, 0.65, 12), main);
    rim.position.set(0, 0.55, 0);
    rim.castShadow = true;
    group.add(rim);
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.55, 0.55, 12),
      stdMat('#38bdf8', { emissive: '#0284c7', emissiveIntensity: 0.25, roughness: 0.15 })
    );
    water.position.set(0, 0.62, 0);
    group.add(water);
    addBox(group, stone, 0.45, 1.5, 0.45, 0, 1.35, 0);
    for (const [bx, bz, rot] of [[0, 3.4, 0], [0, -3.4, 0], [3.4, 0, Math.PI / 2], [-3.4, 0, Math.PI / 2]]) {
      const bench = new THREE.Group();
      addBox(bench, wood, 1.7, 0.18, 0.55, 0, 0.55, 0);
      addBox(bench, dark, 0.15, 0.45, 0.45, -0.65, 0.3, 0);
      addBox(bench, dark, 0.15, 0.45, 0.45, 0.65, 0.3, 0);
      bench.position.set(bx, 0.12, bz);
      bench.rotation.y = rot;
      group.add(bench);
    }
  } else if (type === 'arco') {
    // Portal monumental com base, pilares, capitel e topo arquitetônico.
    addBox(group, stone, 1.6, 0.45, 1.6, -2.3, 0.22, 0);
    addBox(group, stone, 1.6, 0.45, 1.6, 2.3, 0.22, 0);
    addBox(group, main, 1.15, 4.4, 1.15, -2.3, 2.65, 0);
    addBox(group, main, 1.15, 4.4, 1.15, 2.3, 2.65, 0);
    addBox(group, stone, 6.4, 1.0, 1.45, 0, 5.2, 0);
    addBox(group, gold, 4.6, 0.32, 1.6, 0, 5.85, 0);
  } else if (type === 'piramide') {
    // Pirâmide escalonada com topo dourado.
    for (let i = 0; i < 4; i++) {
      const w = 5.4 - i * 1.25;
      addBox(group, main, w, 1.0, w, 0, 0.5 + i * 1.0, 0);
    }
    const apex = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.2, 4), gold);
    apex.position.set(0, 4.6, 0);
    apex.rotation.y = Math.PI / 4;
    group.add(apex);
  } else if (type === 'ponte') {
    // Ponte estilizada com guarda-corpos laterais.
    for (let i = -2; i <= 2; i++) {
      const h = i === 0 ? 1.4 : Math.abs(i) === 1 ? 1.05 : 0.45;
      addBox(group, wood, 1.9, 0.3, 2.8, i * 1.85, h, 0);
      addBox(group, main, 0.16, 0.9, 0.16, i * 1.85, h + 0.55, 1.3);
      addBox(group, main, 0.16, 0.9, 0.16, i * 1.85, h + 0.55, -1.3);
    }
  } else if (type === 'escultura') {
    addBox(group, stone, 2.8, 0.5, 2.8, 0, 0.25, 0);
    addBox(group, dark, 1.8, 0.9, 1.8, 0, 0.95, 0);
    const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1.1, 0.3, 48, 8), main);
    knot.position.set(0, 2.8, 0);
    knot.castShadow = true;
    group.add(knot);
    group.userData.anim = { kind: 'escultura', target: knot };
  } else if (type === 'lago') {
    // Lago artificial com borda de pedras, água azul brilhante e vitórias-régias.
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(4.8, 5.2, 0.32, 16), stone);
    rim.position.set(0, 0.16, 0);
    rim.receiveShadow = true;
    group.add(rim);
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(4.3, 4.3, 0.36, 16),
      stdMat('#0ea5e9', { emissive: '#0284c7', emissiveIntensity: 0.28, roughness: 0.12 })
    );
    water.position.set(0, 0.19, 0);
    group.add(water);
    const padMat = stdMat('#22c55e');
    for (const [lx, lz] of [[-1.6, 1.1], [1.4, -1.2], [0.5, 1.9]]) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 10), padMat);
      pad.position.set(lx, 0.39, lz);
      group.add(pad);
    }
  } else if (type === 'fonte') {
    // Fonte luminosa em 3 níveis com coluna d'água central.
    addBox(group, stone, 4.2, 0.32, 4.2, 0, 0.16, 0);
    const waterMat = stdMat('#38bdf8', { emissive: '#0ea5e9', emissiveIntensity: 0.45, roughness: 0.15 });
    for (let i = 0; i < 3; i++) {
      const r = 1.9 - i * 0.5;
      const y = 0.45 + i * 0.95;
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, 0.38, 12), i % 2 === 0 ? main : stone);
      basin.position.set(0, y, 0);
      basin.castShadow = true;
      group.add(basin);
      const pool = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r * 0.85, 0.41, 12), waterMat);
      pool.position.set(0, y + 0.02, 0);
      group.add(pool);
    }
    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.6, 10), waterMat);
    jet.position.set(0, 3.3, 0);
    group.add(jet);
    group.userData.anim = { kind: 'fonte', target: jet };
  } else if (type === 'moinho') {
    // Moinho de vento com torre cônica, cúpula de madeira e 4 pás.
    addBox(group, stone, 4.2, 0.4, 4.2, 0, 0.2, 0);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.85, 4.8, 10), main);
    body.position.set(0, 2.8, 0);
    body.castShadow = true;
    group.add(body);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.45, 1.4, 10), wood);
    cap.position.set(0, 5.9, 0);
    cap.castShadow = true;
    group.add(cap);
    addBox(group, dark, 0.35, 0.35, 0.8, 0, 4.5, 1.4);
    const rotor = new THREE.Group();
    rotor.position.set(0, 4.5, 1.75);
    for (const angle of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      const blade = new THREE.Group();
      addBox(blade, wood, 0.16, 2.4, 0.08, 0, 1.2, 0);
      addBox(blade, stone, 0.52, 1.8, 0.04, 0.22, 1.35, 0.03);
      blade.rotation.z = angle + 0.35;
      rotor.add(blade);
    }
    group.add(rotor);
    group.userData.anim = { kind: 'moinho', target: rotor };
  } else if (type === 'parque') {
    // Parque Infantil & Lazer com gramado circular, 2 árvores, gangorra e carrossel colorido.
    const lawn = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.4, 0.22, 16), stdMat('#4ade80'));
    lawn.position.set(0, 0.11, 0);
    lawn.receiveShadow = true;
    group.add(lawn);
    addBox(group, wood, 0.4, 0.5, 0.4, -1.8, 0.35, 1.2);
    addBox(group, main, 2.8, 0.14, 0.45, -1.8, 0.65, 1.2);
    const carousel = new THREE.Group();
    carousel.position.set(1.6, 0.25, -1.0);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.16, 12), gold);
    carousel.add(base);
    for (const a of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      addBox(carousel, main, 0.2, 1.1, 0.2, Math.cos(a) * 1.0, 0.6, Math.sin(a) * 1.0);
    }
    group.add(carousel);
    group.userData.anim = { kind: 'escultura', target: carousel };
  } else if (type === 'anfiteatro') {
    // Anfiteatro ao ar livre com palco central e 3 degraus semicirculares.
    addBox(group, wood, 4.0, 0.45, 2.4, 0, 0.22, -1.8);
    addBox(group, main, 3.6, 2.2, 0.28, 0, 1.4, -2.85);
    for (let i = 0; i < 3; i++) {
      const r = 2.6 + i * 1.05;
      const tier = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r + 0.35, 0.4 + i * 0.35, 14, 1, false, 0, Math.PI),
        i % 2 === 0 ? stone : main
      );
      tier.position.set(0, 0.2 + i * 0.18, 0.4);
      tier.castShadow = true;
      group.add(tier);
    }
  } else if (type === 'estufa') {
    // Estufa Botânica geodésica translúcida com plantas tropicais internas.
    addBox(group, stone, 5.0, 0.35, 5.0, 0, 0.18, 0);
    for (const [px, pz] of [[-1.1, -0.8], [1.1, -0.6], [0, 1.1]]) {
      const plant = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), stdMat('#22c55e'));
      plant.position.set(px, 0.9, pz);
      group.add(plant);
    }
    const domeMat = stdMat('#bae6fd', { transparent: true, opacity: 0.55, roughness: 0.15, metalness: 0.2 });
    const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(2.35, 1), domeMat);
    dome.position.set(0, 1.7, 0);
    group.add(dome);
  } else if (type === 'biblioteca') {
    // Biblioteca neoclássica com escadaria, 4 colunas frontais, frontão triangular e cúpula dourada.
    addBox(group, stone, 5.8, 0.45, 5.2, 0, 0.22, 0);
    addBox(group, main, 4.8, 3.0, 4.0, 0, 1.9, -0.2);
    for (const cx of [-1.8, -0.6, 0.6, 1.8]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 2.9, 10), stone);
      col.position.set(cx, 1.85, 2.05);
      col.castShadow = true;
      group.add(col);
    }
    addBox(group, stone, 5.2, 0.45, 4.6, 0, 3.6, 0);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.35, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), gold);
    dome.position.set(0, 3.8, -0.2);
    dome.castShadow = true;
    group.add(dome);
  } else if (type === 'observatorio') {
    // Observatório astronômico com torre cilíndrica, cúpula rotativa e telescópio direcionado ao céu.
    addBox(group, stone, 4.4, 0.4, 4.4, 0, 0.2, 0);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.0, 3.2, 14), stone);
    base.position.set(0, 2.0, 0);
    base.castShadow = true;
    group.add(base);
    const turret = new THREE.Group();
    turret.position.set(0, 3.6, 0);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.85, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), main);
    dome.castShadow = true;
    turret.add(dome);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 2.4, 10), dark);
    scope.position.set(0, 1.1, 1.15);
    scope.rotation.x = Math.PI / 3.2;
    turret.add(scope);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.12, 10), glass);
    lens.position.set(0, 1.75, 2.15);
    lens.rotation.x = Math.PI / 3.2;
    turret.add(lens);
    group.add(turret);
    group.userData.anim = { kind: 'escultura', target: turret };
  } else if (type === 'quiosque') {
    // Quiosque de convivência com deck de madeira, balcão circular, cobertura octogonal e lanternas.
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.0, 0.28, 8), wood);
    deck.position.set(0, 0.14, 0);
    deck.receiveShadow = true;
    group.add(deck);
    const counter = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.05, 8), main);
    counter.position.set(0, 0.8, 0);
    counter.castShadow = true;
    group.add(counter);
    for (const a of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      addBox(group, dark, 0.18, 2.8, 0.18, Math.cos(a) * 2.1, 1.65, Math.sin(a) * 2.1);
    }
    const awning = new THREE.Mesh(new THREE.ConeGeometry(3.2, 1.35, 8), main);
    awning.position.set(0, 3.65, 0);
    awning.castShadow = true;
    group.add(awning);
  } else if (type === 'museu') {
    // Museu de Arte & Ciência com galeria envidraçada, pórtico moderno e escultura cinética externa.
    addBox(group, stone, 6.2, 0.45, 5.2, 0, 0.22, 0);
    addBox(group, stone, 5.4, 2.8, 3.8, 0, 1.85, -0.3);
    addBox(group, glass, 4.6, 2.1, 0.18, 0, 1.8, 1.62);
    addBox(group, main, 5.8, 0.4, 4.6, 0, 3.45, -0.1);
    addBox(group, dark, 1.6, 0.6, 1.6, 0, 0.75, 1.9);
    const kinetic = new THREE.Mesh(new THREE.TorusKnotGeometry(0.55, 0.16, 48, 10), gold);
    kinetic.position.set(0, 1.85, 1.9);
    kinetic.castShadow = true;
    group.add(kinetic);
    group.userData.anim = { kind: 'escultura', target: kinetic };
  } else if (type === 'teatro') {
    // Teatro / Ópera com fachada monumental em arcos, cobertura acústica em concha e letreiro iluminado.
    addBox(group, stone, 6.0, 0.45, 5.6, 0, 0.22, 0);
    addBox(group, main, 5.0, 2.8, 4.2, 0, 1.85, -0.2);
    for (const ax of [-1.4, 0, 1.4]) {
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 2.2, 10), glass);
      arch.position.set(ax, 1.55, 1.92);
      group.add(arch);
    }
    for (let i = 0; i < 3; i++) {
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(2.3 - i * 0.42, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        i % 2 === 0 ? stone : gold
      );
      shell.position.set(0, 3.1 + i * 0.25, -0.4 + i * 0.55);
      shell.scale.set(1.1, 0.75, 1.25);
      shell.castShadow = true;
      group.add(shell);
    }
  } else if (type === 'relogio') {
    // Torre do Relógio com pilastras clássicas, 4 mostradores luminosos, ponteiros animados e sino dourado.
    addBox(group, stone, 3.2, 0.5, 3.2, 0, 0.25, 0);
    addBox(group, main, 2.2, 5.4, 2.2, 0, 3.2, 0);
    addBox(group, stone, 2.6, 1.3, 2.6, 0, 6.2, 0);
    const dialFront = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.14, 16), glass);
    dialFront.rotation.x = Math.PI / 2;
    dialFront.position.set(0, 6.2, 1.32);
    group.add(dialFront);
    const dialBack = dialFront.clone();
    dialBack.position.set(0, 6.2, -1.32);
    group.add(dialBack);
    const hands = new THREE.Group();
    hands.position.set(0, 6.2, 1.42);
    addBox(hands, dark, 0.1, 0.58, 0.08, 0, 0.22, 0);
    addBox(hands, gold, 0.42, 0.09, 0.08, 0.16, 0, 0);
    group.add(hands);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.85, 1.9, 4), dark);
    roof.position.set(0, 7.8, 0);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    group.add(roof);
    group.userData.anim = { kind: 'moinho', target: hands };
  } else {
    // Bloco arquitetônico com base e detalhe superior.
    addBox(group, stone, 2.6, 0.3, 2.6, 0, 0.15, 0);
    addBox(group, main, 2.2, 2.2, 2.2, 0, 1.4, 0);
  }

  if (obj.label) {
    const sp = makeSignSprite(obj.label, typeof obj.color === 'string' ? obj.color : '#38bdf8');
    sp.position.set(0, 6.4, 0);
    group.add(sp);
  }
  return group;
}

function buildNatureMesh(obj) {
  const group = new THREE.Group();
  const leafColor = typeof obj.color === 'string' && obj.color.startsWith('#') ? obj.color : '#22c55e';
  const leafMat = stdMat(leafColor);
  const leafLight = stdMat('#4ade80');
  const trunkMat = stdMat('#7c4a2d');
  const wood = stdMat('#92400e');

  if (obj.type === 'jardim') {
    // Canteiro de madeira com terra e flores coloridas.
    addBox(group, wood, 4.2, 0.4, 4.2, 0, 0.2, 0);
    addBox(group, stdMat('#15803d'), 3.6, 0.35, 3.6, 0, 0.32, 0);
    const petals = ['#f472b6', '#facc15', '#38bdf8', '#fb923c', leafColor];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const fl = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), stdMat(petals[i % petals.length]));
      fl.position.set(Math.cos(a) * 1.15, 0.72, Math.sin(a) * 1.15);
      fl.castShadow = true;
      group.add(fl);
    }
    return group;
  }

  const count = obj.type === 'bosque' ? 3 : 1;
  for (let i = 0; i < count; i++) {
    const ox = count === 1 ? 0 : Math.cos(i * 2.1) * 2.1;
    const oz = count === 1 ? 0 : Math.sin(i * 2.1) * 2.1;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 2.3, 7), trunkMat);
    trunk.position.set(ox, 1.15, oz);
    trunk.castShadow = true;
    group.add(trunk);
    const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35, 0), leafMat);
    c1.position.set(ox, 2.7, oz);
    c1.castShadow = true;
    group.add(c1);
    const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 0), leafLight);
    c2.position.set(ox + 0.35, 3.6, oz - 0.2);
    c2.castShadow = true;
    group.add(c2);
  }
  return group;
}

function buildLightMesh(obj) {
  const group = new THREE.Group();
  const glowColor = typeof obj.color === 'string' && obj.color.startsWith('#') ? obj.color : '#fde047';
  const emissive = new THREE.MeshStandardMaterial({
    color: glowColor, emissive: glowColor, emissiveIntensity: 1.5, roughness: 0.2
  });
  const metal = stdMat('#1e293b', { metalness: 0.4 });
  if (obj.type === 'cristal') {
    addBox(group, stdMat('#cbd5e1'), 1.6, 0.5, 1.6, 0, 0.25, 0);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), emissive);
    crystal.position.set(0, 2.1, 0);
    crystal.castShadow = true;
    group.add(crystal);
    group.userData.anim = { kind: 'cristal', target: crystal };
  } else if (obj.type === 'farol') {
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(1.0 - i * 0.14, 1.15 - i * 0.14, 1.4, 10),
        stdMat(i % 2 === 0 ? '#ef4444' : '#f8fafc')
      );
      seg.position.set(0, 0.7 + i * 1.4, 0);
      seg.castShadow = true;
      group.add(seg);
    }
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.65, 14, 14), emissive);
    lamp.position.set(0, 6.2, 0);
    group.add(lamp);
    group.userData.anim = { kind: 'farol', target: lamp };
  } else {
    // Poste urbano clássico.
    addBox(group, metal, 0.65, 0.4, 0.65, 0, 0.2, 0);
    addBox(group, metal, 0.22, 4.0, 0.22, 0, 2.2, 0);
    addBox(group, metal, 1.0, 0.16, 0.16, 0.45, 4.15, 0);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 12), emissive);
    bulb.position.set(0.88, 3.92, 0);
    group.add(bulb);
  }
  return group;
}

function buildRoadMesh(obj) {
  const group = new THREE.Group();
  const x2 = Number.isFinite(obj.x2) ? obj.x2 : obj.x + 12;
  const z2 = Number.isFinite(obj.z2) ? obj.z2 : obj.z;
  const dx = x2 - obj.x;
  const dz = z2 - obj.z;
  const len = Math.max(4, Math.hypot(dx, dz));
  const roadGroup = new THREE.Group();
  const asphalt = new THREE.Mesh(
    new THREE.BoxGeometry(2.8, 0.1, len),
    stdMat('#475569')
  );
  asphalt.receiveShadow = true;
  roadGroup.add(asphalt);
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.12, Math.max(1, len - 1)),
    stdMat('#f8fafc')
  );
  roadGroup.add(stripe);
  roadGroup.position.set(dx / 2, 0.06, dz / 2);
  roadGroup.rotation.y = Math.atan2(dx, dz);
  group.add(roadGroup);
  return group;
}

function buildSignMesh(obj) {
  const group = new THREE.Group();
  addBox(group, stdMat('#475569'), 0.24, 2.5, 0.24, 0, 1.25, 0);
  const sprite = makeSignSprite(obj.label || obj.authorName || 'Marco', typeof obj.color === 'string' ? obj.color : '#38bdf8');
  sprite.position.set(0, 3.2, 0);
  group.add(sprite);
  return group;
}

export function createSocialWorldRenderer(scene, colliders) {
  const rendered = new Map();

  function sync(objects = []) {
    const incomingIds = new Set(objects.map(o => o.id));
    for (const [id, entry] of rendered.entries()) {
      if (!incomingIds.has(id)) {
        scene.remove(entry.group);
        if (entry.collider) {
          const idx = colliders.indexOf(entry.collider);
          if (idx >= 0) colliders.splice(idx, 1);
        }
        rendered.delete(id);
      }
    }

    for (const obj of objects) {
      if (rendered.has(obj.id)) continue;
      let group;
      if (obj.tool === 'plant_nature') group = buildNatureMesh(obj);
      else if (obj.tool === 'place_light') group = buildLightMesh(obj);
      else if (obj.tool === 'build_road') group = buildRoadMesh(obj);
      else if (obj.tool === 'place_sign') group = buildSignMesh(obj);
      else group = buildStructureMesh(obj);

      group.position.set(obj.x || 0, 0, obj.z || 0);
      scene.add(group);
      let collider = null;
      if (obj.tool !== 'build_road') {
        collider = { x: obj.x || 0, z: obj.z || 0, radius: 2.2 };
        colliders.push(collider);
      }
      rendered.set(obj.id, { group, collider, obj });
    }
  }

  function update(elapsed = 0) {
    let idx = 0;
    for (const { group } of rendered.values()) {
      const anim = group.userData.anim;
      if (!anim || !anim.target) continue;
      idx++;
      if (anim.kind === 'moinho') {
        anim.target.rotation.z = elapsed * 1.15;
      } else if (anim.kind === 'cristal') {
        anim.target.rotation.y = elapsed * 0.9 + idx;
        anim.target.position.y = 2.1 + Math.sin(elapsed * 2.2 + idx) * 0.18;
      } else if (anim.kind === 'farol') {
        anim.target.material.emissiveIntensity = 1.1 + Math.sin(elapsed * 3.0 + idx) * 0.55;
      } else if (anim.kind === 'fonte') {
        anim.target.scale.y = 0.85 + Math.sin(elapsed * 5.0 + idx) * 0.22;
      } else if (anim.kind === 'escultura') {
        anim.target.rotation.y = elapsed * 0.45 + idx;
      }
    }
  }

  return { sync, update, get count() { return rendered.size; } };
}

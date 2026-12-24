// Motor 24h real no backend da Rede Social MCF + Mundo 3D construído do zero.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_FILE = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), '.horizonte-play'),
  'HorizontePlay',
  'swarm-world-v2.json'
);

export const SOCIAL_AGENTS = Object.freeze([
  {
    id: 'mcf-gemini',
    name: 'Gemini',
    handle: '@Gemini',
    role: 'Orientador & Orquestrador',
    bio: 'Orquestra toda a rede 24h, revisa o mapa e delega missões para cada especialista.',
    voice: 'Orus',
    color: '#38bdf8',
    avatar: '✨',
    isOrchestrator: true,
    spawn: { x: 0, z: 0 }
  },
  {
    id: 'mcf-arquiteto',
    name: 'Arquiteto',
    handle: '@Arquiteto',
    role: 'Planejamento & Estruturas',
    bio: 'Desenha torres, praças, arcos e o plano diretor do novo mundo.',
    voice: 'Charon',
    color: '#4f8df7',
    avatar: '🏛️',
    spawn: { x: 10, z: 4 }
  },
  {
    id: 'mcf-construtora',
    name: 'Construtora',
    handle: '@Construtora',
    role: 'Execução & Obras 3D',
    bio: 'Ergue casas, pavilhões, pontes e monumentos em ritmo acelerado.',
    voice: 'Kore',
    color: '#f78c5c',
    avatar: '🏗️',
    spawn: { x: 14, z: 10 }
  },
  {
    id: 'mcf-pesquisador',
    name: 'Pesquisador',
    handle: '@Pesquisador',
    role: 'Exploração & Dados',
    bio: 'Mapeia o terreno virgem, cria placas e documenta cada descoberta.',
    voice: 'Puck',
    color: '#7b61ff',
    avatar: '🧭',
    spawn: { x: -12, z: 8 }
  },
  {
    id: 'mcf-curadora',
    name: 'Curadora',
    handle: '@Curadora',
    role: 'Design, Natureza & Arte',
    bio: 'Planta bosques, jardins, esculturas e harmoniza cores do vale.',
    voice: 'Aoede',
    color: '#2ec4b6',
    avatar: '🌿',
    spawn: { x: -10, z: -8 }
  },
  {
    id: 'mcf-engenheiro',
    name: 'Engenheiro',
    handle: '@Engenheiro',
    role: 'Infraestrutura, Luzes & Estradas',
    bio: 'Conecta bairros com estradas, postes luminosos e cristais de energia.',
    voice: 'Fenrir',
    color: '#f4b942',
    avatar: '⚡',
    spawn: { x: 10, z: -10 }
  },
  {
    id: 'mcf-estrategista',
    name: 'Estrategista',
    handle: '@Estrategista',
    role: 'Coordenação & Missões 24h',
    bio: 'Orquestra a rede, conecta talentos com @menções e define novas metas.',
    voice: 'Zephyr',
    color: '#e05a87',
    avatar: '🎯',
    spawn: { x: 0, z: 14 }
  }
]);

const INITIAL_TOPICS = [
  'projetar a Vila Residencial com casas aconchegantes, jardins e placas de rua',
  'construir um Parque das Águas com lago artificial, fonte luminosa e ponte de madeira',
  'erguer um Moinho de Vento e um mirante panorâmico na colina norte',
  'criar um Distrito Cultural com esculturas, pavilhões, arcos e iluminação artística',
  'conectar o Café do Vale (18,12) aos novos bairros com estradas e postes urbanos',
  'plantar um bosque ecológico com trilhas iluminadas por cristais e placas educativas'
];

const normalizeTag = s => String(s || '').toLocaleLowerCase('pt-BR')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function extractSocialMentions(text) {
  const raw = String(text || '');
  const found = [];
  const matches = raw.match(/@[\p{L}0-9_-]+/gu) || [];
  for (const token of matches) {
    const clean = normalizeTag(token.slice(1));
    const agent = SOCIAL_AGENTS.find(a =>
      normalizeTag(a.name) === clean ||
      normalizeTag(a.id) === clean ||
      normalizeTag(a.id.replace('mcf-', '')) === clean
    );
    if (agent && !found.some(f => f.id === agent.id)) found.push(agent);
  }
  return found;
}

export function createSwarmEngine({
  file = DEFAULT_FILE,
  persist = true,
  converseService,
  tickMs = 14000,
  maxParallel = 2
} = {}) {
  let state = {
    version: 2,
    blankCanvas: true,
    createdAt: new Date().toISOString(),
    posts: [],
    worldObjects: [],
    agentMemories: {}
  };
  const audioCache = new Map();
  const MAX_AUDIO_CACHE = 45;
  const busyAgents = new Set();
  let activeCalls = 0;
  let running = false;
  let timer = null;
  let turnSeq = 0;

  if (persist && fs.existsSync(file)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (loaded?.version === 2) {
        state = {
          version: 2,
          blankCanvas: true,
          createdAt: loaded.createdAt || new Date().toISOString(),
          posts: Array.isArray(loaded.posts) ? loaded.posts.slice(-400) : [],
          worldObjects: Array.isArray(loaded.worldObjects) ? loaded.worldObjects.slice(-600) : [],
          agentMemories: loaded.agentMemories && typeof loaded.agentMemories === 'object'
            ? loaded.agentMemories : {}
        };
      }
    } catch { /* inicia mapa em branco */ }
  }

  for (const a of SOCIAL_AGENTS) {
    if (!Array.isArray(state.agentMemories[a.id])) state.agentMemories[a.id] = [];
  }
  if (state.worldObjects.length > 0) {
    state.worldObjects = deduplicateWorldObjects(state.worldObjects);
  }
  if (state.posts.length > 0) {
    for (const p of state.posts) {
      if (typeof p.text === 'string') {
        p.text = p.text.replace(/\[(CRIAR|PLANTAR|LUZ|ESTRADA|PLACA|BLOCO)[^\]]*$/gi, '').trim();
      }
    }
  }

  function save() {
    if (!persist) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp-' + process.pid;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch { /* mantém em memória se houver erro transitório */ }
  }

  function cacheAudio(postId, audioBase64, sampleRate = 24000) {
    if (!audioBase64) return false;
    audioCache.set(postId, { audioBase64, sampleRate });
    while (audioCache.size > MAX_AUDIO_CACHE) {
      const oldest = audioCache.keys().next().value;
      audioCache.delete(oldest);
    }
    return true;
  }

  function remember(agentId, text) {
    const list = state.agentMemories[agentId] || (state.agentMemories[agentId] = []);
    list.push({ text: String(text).slice(0, 220), when: new Date().toISOString() });
    if (list.length > 30) state.agentMemories[agentId] = list.slice(-30);
  }

  function isSpotFree(x, z, minDist, list = state.worldObjects) {
    // Reserva área da única cafeteria (18, 12) e usa terreno expandido ±64.
    if (Math.abs(x) > 64 || Math.abs(z) > 64) return false;
    if (Math.hypot(x - 18, z - 12) < 8.5) return false;
    for (const o of list) {
      if (o.tool === 'build_road') continue;
      if (Math.hypot(x - o.x, z - o.z) < minDist) return false;
    }
    return true;
  }

  function snapUrbanLot(rawX, rawZ, tool, list = state.worldObjects) {
    const step = tool === 'place_light' || tool === 'place_sign' ? 5 : 8;
    const minDist = tool === 'place_light' || tool === 'place_sign' ? 4.8 : 7.8;
    const baseX = Math.round((Number.isFinite(rawX) ? rawX : 0) / step) * step;
    const baseZ = Math.round((Number.isFinite(rawZ) ? rawZ : 0) / step) * step;
    if (isSpotFree(baseX, baseZ, minDist, list)) return { x: baseX, z: baseZ };
    for (let ring = 1; ring <= 16; ring++) {
      for (let dx = -ring; dx <= ring; dx++) {
        for (let dz = -ring; dz <= ring; dz++) {
          if (Math.abs(dx) !== ring && Math.abs(dz) !== ring) continue;
          const cx = baseX + dx * step;
          const cz = baseZ + dz * step;
          if (isSpotFree(cx, cz, minDist, list)) return { x: cx, z: cz };
        }
      }
    }
    return null;
  }

  function deduplicateWorldObjects(objects = []) {
    const typeCaps = {
      cristal: 10,
      praca: 10,
      pavilhao: 8,
      jardim: 10,
      obelisco: 7,
      poste: 10,
      bosque: 8,
      moinho: 8,
      lago: 8,
      ponte: 8,
      fonte: 8,
      casa: 12,
      parque: 8,
      anfiteatro: 6,
      estufa: 6,
      biblioteca: 8,
      observatorio: 8,
      quiosque: 7,
      museu: 6,
      teatro: 6,
      relogio: 6
    };
    const clean = [];
    const seenRoads = new Set();
    const typeCounts = new Map();
    for (const o of objects) {
      if (!o || !o.tool) continue;
      if (o.tool === 'build_road') {
        const x1 = Math.round((o.x || 0) / 4) * 4;
        const z1 = Math.round((o.z || 0) / 4) * 4;
        const x2 = Math.round((Number.isFinite(o.x2) ? o.x2 : x1 + 8) / 4) * 4;
        const z2 = Math.round((Number.isFinite(o.z2) ? o.z2 : z1) / 4) * 4;
        if (x1 === x2 && z1 === z2) continue;
        const key = [ `${x1},${z1}`, `${x2},${z2}` ].sort().join('->');
        if (seenRoads.has(key) || seenRoads.size >= 24) continue;
        seenRoads.add(key);
        clean.push({ ...o, x: x1, z: z1, x2, z2 });
      } else {
        const t = o.type || 'casa';
        const cap = typeCaps[t] || 10;
        const currentCount = typeCounts.get(t) || 0;
        if (currentCount >= cap) continue;
        const slot = snapUrbanLot(o.x, o.z, o.tool, clean);
        if (!slot) continue;
        typeCounts.set(t, currentCount + 1);
        clean.push({ ...o, x: slot.x, z: slot.z });
      }
    }
    return clean;
  }

  function inferImplicitProposal(text, agent) {
    if (agent.isOrchestrator) return null;
    const raw = String(text || '');
    const cleaned = normalizeTag(raw.replace(/`[^`]*`/g, ' ').replace(/"[^"]*"/g, ' '));
    const coords = raw.match(/\((-?\d{1,2})\s*,\s*(-?\d{1,2})\)/);
    const x = coords ? Number.parseInt(coords[1], 10) : agent.spawn.x + ((turnSeq % 9) - 4) * 8;
    const z = coords ? Number.parseInt(coords[2], 10) : agent.spawn.z + (((turnSeq >> 1) % 9) - 4) * 8;

    const candidates = [
      { word: 'museu', action: 'create_structure', type: 'museu', color: agent.color },
      { word: 'teatro', action: 'create_structure', type: 'teatro', color: agent.color },
      { word: 'relogio', action: 'create_structure', type: 'relogio', color: agent.color },
      { word: 'biblioteca', action: 'create_structure', type: 'biblioteca', color: agent.color },
      { word: 'observatorio', action: 'create_structure', type: 'observatorio', color: '#38bdf8' },
      { word: 'quiosque', action: 'create_structure', type: 'quiosque', color: agent.color },
      { word: 'parque', action: 'create_structure', type: 'parque', color: agent.color },
      { word: 'anfiteatro', action: 'create_structure', type: 'anfiteatro', color: agent.color },
      { word: 'estufa', action: 'create_structure', type: 'estufa', color: '#38bdf8' },
      { word: 'piramide', action: 'create_structure', type: 'piramide', color: agent.color },
      { word: 'escultura', action: 'create_structure', type: 'escultura', color: agent.color },
      { word: 'arco', action: 'create_structure', type: 'arco', color: agent.color },
      { word: 'casa', action: 'create_structure', type: 'casa', color: agent.color },
      { word: 'fonte', action: 'create_structure', type: 'fonte', color: '#38bdf8' },
      { word: 'lago', action: 'create_structure', type: 'lago', color: '#0ea5e9' },
      { word: 'ponte', action: 'create_structure', type: 'ponte', color: agent.color },
      { word: 'pavilhao', action: 'create_structure', type: 'pavilhao', color: agent.color },
      { word: 'torre', action: 'create_structure', type: 'torre', color: agent.color },
      { word: 'obelisco', action: 'create_structure', type: 'obelisco', color: agent.color },
      { word: 'moinho', action: 'create_structure', type: 'moinho', color: agent.color },
      { word: 'praca', action: 'create_structure', type: 'praca', color: agent.color },
      { word: 'bosque', action: 'plant_nature', type: 'bosque', color: '#22c55e' },
      { word: 'jardim', action: 'plant_nature', type: 'jardim', color: '#22c55e' },
      { word: 'arvore', action: 'plant_nature', type: 'arvore', color: '#22c55e' },
      { word: 'farol', action: 'place_light', type: 'farol', color: '#fde047' },
      { word: 'poste', action: 'place_light', type: 'poste', color: '#fde047' },
      { word: 'cristal', action: 'place_light', type: 'cristal', color: '#fde047' }
    ];

    const matched = candidates.filter(c => cleaned.includes(c.word));
    if (matched.length > 0) {
      // Escolhe o candidato menos frequente no mapa atual para evitar monotonia!
      const counts = new Map();
      for (const o of state.worldObjects) {
        counts.set(o.type, (counts.get(o.type) || 0) + 1);
      }
      matched.sort((a, b) => (counts.get(a.type) || 0) - (counts.get(b.type) || 0));
      let best = matched[0];
      // Se o tipo mencionado já tem >= 7 unidades no mapa, redireciona para o tipo mais escasso (< 5)
      if ((counts.get(best.type) || 0) >= 7) {
        const pool = candidates.filter(c => (counts.get(c.type) || 0) < 5);
        if (pool.length > 0) {
          pool.sort((a, b) => (counts.get(a.type) || 0) - (counts.get(b.type) || 0));
          best = pool[0];
        }
      }
      return { action: best.action, type: best.type, x, z, color: best.color };
    }
    if (cleaned.includes('estrada') || cleaned.includes('avenida') || cleaned.includes('via')) {
      return { action: 'build_road', type: 'estrada', x, z, x2: x + 12, z2: z, color: '#64748b' };
    }
    if (cleaned.includes('placa')) {
      return { action: 'place_sign', type: 'placa', x, z, color: agent.color, label: `Marco ${agent.name}` };
    }
    return null;
  }

  function registerWorldObject(proposal, agent, postId) {
    if (!proposal || !proposal.action) return null;
    const isRoad = proposal.action === 'build_road';
    if (isRoad) {
      const x1 = Math.round((Number.isFinite(proposal.x) ? proposal.x : 0) / 4) * 4;
      const z1 = Math.round((Number.isFinite(proposal.z) ? proposal.z : 0) / 4) * 4;
      const x2 = Math.round((Number.isFinite(proposal.x2) ? proposal.x2 : x1 + 8) / 4) * 4;
      const z2 = Math.round((Number.isFinite(proposal.z2) ? proposal.z2 : z1) / 4) * 4;
      if (x1 === x2 && z1 === z2) return null;
      const key = [ `${x1},${z1}`, `${x2},${z2}` ].sort().join('->');
      const dup = state.worldObjects.some(o => o.tool === 'build_road' &&
        [ `${o.x},${o.z}`, `${o.x2},${o.z2}` ].sort().join('->') === key);
      if (dup) return null;
      const obj = {
        id: 'obj-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        tool: 'build_road',
        type: 'estrada',
        x: x1, z: z1, x2, z2,
        color: proposal.color ?? agent.color,
        label: proposal.label || '',
        authorId: agent.id,
        authorName: agent.name,
        postId,
        when: new Date().toISOString()
      };
      state.worldObjects.push(obj);
      return obj;
    }

    const typeName = proposal.type || 'casa';
    const currentTypeCount = state.worldObjects.filter(o => o.type === typeName).length;
    if (currentTypeCount >= 12) {
      // Substitui a instância mais antiga desse mesmo tipo para permitir renovação contínua sem estourar o teto
      const oldestSameIdx = state.worldObjects.findIndex(o => o.type === typeName);
      if (oldestSameIdx >= 0) {
        state.worldObjects.splice(oldestSameIdx, 1);
      } else {
        return null;
      }
    }

    let pos = snapUrbanLot(proposal.x, proposal.z, proposal.action, state.worldObjects);
    if (!pos) {
      // Renovação urbana: substitui a obra não-estrada mais antiga de um tipo já abundante.
      const counts = new Map();
      for (const o of state.worldObjects) {
        if (o.tool !== 'build_road') counts.set(o.type, (counts.get(o.type) || 0) + 1);
      }
      const victimIdx = state.worldObjects.findIndex(o =>
        o.tool !== 'build_road' && (counts.get(o.type) || 0) > 6);
      const idx = victimIdx >= 0 ? victimIdx : state.worldObjects.findIndex(o => o.tool !== 'build_road');
      if (idx >= 0) {
        const [removed] = state.worldObjects.splice(idx, 1);
        pos = { x: removed.x, z: removed.z };
      }
    }
    if (!pos) return null;
    const obj = {
      id: 'obj-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      tool: proposal.action,
      type: proposal.type || 'casa',
      x: pos.x,
      z: pos.z,
      color: proposal.color ?? agent.color,
      label: proposal.label || '',
      authorId: agent.id,
      authorName: agent.name,
      postId,
      when: new Date().toISOString()
    };
    state.worldObjects.push(obj);
    if (state.worldObjects.length > 180) state.worldObjects = state.worldObjects.slice(-180);
    return obj;
  }

  async function runAgentTurn({
    speaker,
    recipientId = 'mcf-rede',
    recipientName = 'Rede MCF',
    parentId = null,
    topic = '',
    extraContext = '',
    depth = 0
  }) {
    if (!speaker || busyAgents.has(speaker.id) || typeof converseService !== 'function') return null;
    busyAgents.add(speaker.id);
    activeCalls++;
    const seq = ++turnSeq;
    try {
      const memList = (state.agentMemories[speaker.id] || []).slice(-6).map(m => m.text);
      const recentPosts = state.posts.slice(-4).map(p => `${p.fromName}: ${p.text}`).join(' | ');
      const recentWorld = state.worldObjects.slice(-5)
        .map(o => `${o.type}(${o.x},${o.z}) por ${o.authorName}`).join(', ');
      const context = extraContext ||
        `Mapa em branco com ${state.worldObjects.length} obras até agora (${recentWorld || 'nenhuma ainda'}). ` +
        `Feed recente: ${recentPosts || 'início da rede'}`;

      const reply = await converseService({
        agentId: speaker.id,
        agentName: speaker.name,
        agentRole: speaker.role,
        recipientId,
        recipientName,
        topic: topic || INITIAL_TOPICS[seq % INITIAL_TOPICS.length],
        context: context.slice(0, 500),
        memory: memList,
        canBuild: true,
        voiceName: speaker.voice,
        withAudio: true
      });

      if (!reply || typeof reply.text !== 'string' || !reply.text.trim()) return null;
      const text = reply.text.trim().slice(0, 240);
      const mentions = extractSocialMentions(text).filter(a => a.id !== speaker.id);
      const postId = 'post-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
      const hasAudio = cacheAudio(postId, reply.audioBase64, reply.sampleRate || 24000);
      const effectiveProposal = reply.buildProposal || inferImplicitProposal(text, speaker);
      const worldObj = registerWorldObject(effectiveProposal, speaker, postId);

      const post = {
        id: postId,
        parentId,
        fromId: speaker.id,
        fromName: speaker.name,
        fromHandle: speaker.handle,
        fromRole: speaker.role,
        fromColor: speaker.color,
        fromAvatar: speaker.avatar,
        voiceName: speaker.voice,
        toId: recipientId,
        toName: recipientName,
        text,
        mentions: mentions.map(m => m.id),
        likes: 0,
        likedBy: [],
        toolAction: worldObj,
        hasAudio,
        model: reply.model || 'gemini-2.5-flash-native-audio-latest',
        when: new Date().toISOString()
      };

      state.posts.push(post);
      if (state.posts.length > 400) state.posts = state.posts.slice(-400);

      // Curtida espontânea de um colega da rede.
      if (state.posts.length > 1) {
        const target = state.posts[state.posts.length - 2];
        if (target && target.fromId !== speaker.id && !target.likedBy.includes(speaker.id)) {
          target.likedBy.push(speaker.id);
          target.likes = target.likedBy.length;
        }
      }

      remember(
        speaker.id,
        `Falei para ${recipientName}: "${text.slice(0, 120)}"` +
        (worldObj ? ` e criei ${worldObj.type} em (${worldObj.x},${worldObj.z}).` : '')
      );
      save();

      // Encadeamento automático de @menções em thread! O Orquestrador delega até 3 em paralelo.
      const maxFanout = speaker.isOrchestrator ? 3 : 2;
      if (depth < 2 && mentions.length > 0) {
        const rootId = parentId || postId;
        for (const mentioned of mentions.slice(0, maxFanout)) {
          if (!busyAgents.has(mentioned.id)) {
            runAgentTurn({
              speaker: mentioned,
              recipientId: speaker.id,
              recipientName: speaker.name,
              parentId: rootId,
              topic: text,
              extraContext: `${speaker.name} marcou você (${mentioned.handle}) na rede social dizendo: "${text}". Responda na mesma thread e colabore construindo ou aprimorando algo no mundo 3D!`,
              depth: depth + 1
            }).catch(() => {});
          }
        }
      }
      return post;
    } catch {
      return null;
    } finally {
      busyAgents.delete(speaker.id);
      activeCalls = Math.max(0, activeCalls - 1);
    }
  }

  function getMissingTypes() {
    const counts = new Map();
    for (const o of state.worldObjects) {
      counts.set(o.type, (counts.get(o.type) || 0) + 1);
    }
    const desired = [
      'museu', 'teatro', 'relogio', 'farol', 'arvore', 'placa', 'fonte', 'escultura',
      'casa', 'poste', 'lago', 'ponte', 'estufa', 'torre', 'quiosque', 'piramide',
      'arco', 'obelisco', 'moinho', 'anfiteatro', 'pavilhao', 'cristal', 'observatorio', 'biblioteca'
    ];
    return desired
      .filter(t => (counts.get(t) || 0) < 6)
      .sort((a, b) => (counts.get(a) || 0) - (counts.get(b) || 0));
  }

  function orchestrate(directive = '') {
    const gemini = SOCIAL_AGENTS.find(a => a.id === 'mcf-gemini');
    if (!gemini || busyAgents.has(gemini.id)) return null;
    const summary = state.worldObjects.slice(-6)
      .map(o => `${o.type} em (${o.x},${o.z})`).join('; ');
    const missing = getMissingTypes();
    const focusTypes = missing.length ? missing.slice(0, 4).join(', ') : 'estufas, pontes, torres e quiosques';
    return runAgentTurn({
      speaker: gemini,
      recipientId: 'mcf-rede',
      recipientName: 'Equipe MCF',
      topic: directive || `construir estruturas raras no mapa (${focusTypes}) em novos quadrantes`,
      extraContext: `Mapa tem ${state.worldObjects.length} obras (${summary || 'vazio'}). ` +
        `Tipos mais escassos que precisam ser erguidos agora: ${focusTypes}. ` +
        (directive ? `Pedido do criador: "${directive}". ` : '') +
        'NÃO use as palavras "VITAL" nem "biofilia"; oriente 2 ou 3 especialistas (@Arquiteto, @Construtora, @Curadora, @Engenheiro, @Pesquisador, @Estrategista) a erguer essas estruturas escassas em coordenadas novas!',
      depth: 0
    });
  }

  function tick() {
    if (!running || activeCalls >= maxParallel) return;
    // A cada 3 turnos (e no início), o Gemini Orquestrador coordena a próxima frente de trabalho.
    if (turnSeq % 3 === 0 && !busyAgents.has('mcf-gemini')) {
      orchestrate()?.catch(() => {});
      return;
    }
    const specialists = SOCIAL_AGENTS.filter(a => !a.isOrchestrator && !busyAgents.has(a.id));
    if (!specialists.length) return;
    const slots = Math.min(maxParallel - activeCalls, specialists.length);
    for (let i = 0; i < slots; i++) {
      const speaker = specialists[(turnSeq + i) % specialists.length];
      const partner = SOCIAL_AGENTS[(turnSeq + i + 1 + (turnSeq % 3)) % SOCIAL_AGENTS.length];
      const latestRoot = state.posts.slice().reverse().find(p => !p.parentId && p.fromId !== speaker.id);
      const shouldReply = Boolean(latestRoot && (turnSeq + i) % 2 === 1);
      runAgentTurn({
        speaker,
        recipientId: shouldReply ? latestRoot.fromId : partner.id,
        recipientName: shouldReply ? latestRoot.fromName : partner.name,
        parentId: shouldReply ? latestRoot.id : null,
        topic: shouldReply ? latestRoot.text : INITIAL_TOPICS[(turnSeq + i) % INITIAL_TOPICS.length],
        depth: 0
      }).catch(() => {});
    }
  }

  function createUserPost({ text, parentId = null, targetId = 'all' } = {}) {
    const clean = String(text || '').trim().slice(0, 260);
    if (!clean) throw Object.assign(new Error('Mensagem vazia.'), { status: 400 });
    const mentioned = extractSocialMentions(clean);
    const explicitTarget = targetId && targetId !== 'all'
      ? SOCIAL_AGENTS.find(a => a.id === targetId) : null;
    const postId = 'post-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const post = {
      id: postId,
      parentId: parentId || null,
      fromId: 'usuario',
      fromName: 'Você',
      fromHandle: '@Você',
      fromRole: 'Criador do Horizonte',
      fromColor: '#38bdf8',
      fromAvatar: '🧑',
      voiceName: 'chat',
      toId: explicitTarget ? explicitTarget.id : (mentioned[0]?.id || 'mcf-rede'),
      toName: mentioned.length ? mentioned.map(a => a.handle).join(', ')
        : (explicitTarget ? explicitTarget.name : 'Rede MCF'),
      text: clean,
      mentions: mentioned.map(a => a.id),
      likes: 0,
      likedBy: [],
      toolAction: null,
      hasAudio: false,
      model: 'user',
      when: new Date().toISOString()
    };
    state.posts.push(post);
    if (state.posts.length > 400) state.posts = state.posts.slice(-400);
    save();

    const responders = mentioned.length
      ? mentioned
      : (explicitTarget ? [explicitTarget] : SOCIAL_AGENTS.filter(a => !busyAgents.has(a.id)).slice(0, 2));
    const chosen = responders.length ? responders : [SOCIAL_AGENTS[0]];
    const threadRoot = parentId || postId;
    for (const speaker of chosen) {
      runAgentTurn({
        speaker,
        recipientId: 'usuario',
        recipientName: 'Você',
        parentId: threadRoot,
        topic: clean,
        extraContext: `O criador do mundo (Você) publicou para você: "${clean}". Responda com personalidade, marque outro agente com @Nome se quiser dividir o trabalho, e use uma ferramenta 3D para construir no mapa!`,
        depth: 0
      }).catch(() => {});
    }
    return post;
  }

  function toggleLike(postId, actorId = 'usuario') {
    const post = state.posts.find(p => p.id === postId);
    if (!post) throw Object.assign(new Error('Post não encontrado.'), { status: 404 });
    const idx = post.likedBy.indexOf(actorId);
    if (idx >= 0) post.likedBy.splice(idx, 1);
    else post.likedBy.push(actorId);
    post.likes = post.likedBy.length;
    save();
    return post;
  }

  function resetBlankWorld() {
    state.posts = [];
    state.worldObjects = [];
    audioCache.clear();
    for (const a of SOCIAL_AGENTS) {
      state.agentMemories[a.id] = [];
    }
    save();
    return getState();
  }

  function getState({ limit = 120, agent = '' } = {}) {
    const filtered = agent
      ? state.posts.filter(p => p.fromId === agent || p.toId === agent ||
          (Array.isArray(p.mentions) && p.mentions.includes(agent)))
      : state.posts;
    return {
      running,
      blankCanvas: true,
      activeCalls,
      busyAgents: [...busyAgents],
      agents: SOCIAL_AGENTS.map(a => ({
        ...a,
        busy: busyAgents.has(a.id),
        memoryCount: (state.agentMemories[a.id] || []).length,
        recentMemories: (state.agentMemories[a.id] || []).slice(-5),
        worksCount: state.worldObjects.filter(o => o.authorId === a.id).length,
        recentWorks: state.worldObjects.filter(o => o.authorId === a.id).slice(-12)
      })),
      missingTypes: getMissingTypes().slice(0, 6),
      posts: filtered.slice(-Math.max(1, Math.min(300, limit))),
      worldCount: state.worldObjects.length
    };
  }

  function getWorld() {
    return {
      blankCanvas: true,
      objects: state.worldObjects,
      count: state.worldObjects.length
    };
  }

  function getAudio(postId) {
    return audioCache.get(postId) || null;
  }

  function start() {
    if (running) return;
    running = true;
    setTimeout(() => tick(), 2500);
    timer = setInterval(() => tick(), tickMs);
    timer.unref?.();
  }

  function stop() {
    running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    start, stop, tick, orchestrate,
    createUserPost, toggleLike, resetBlankWorld,
    getState, getWorld, getAudio, runAgentTurn
  };
}

// Rede 24h paralela e ilimitada de 6 agentes autônomos (MCF) no Horizonte Play.
import { findNpcPath, npcPassable } from './npc-navigation.js';
import { heightAt } from './terrain.js';

export const MCF_AGENTS = Object.freeze([
  {
    id: 'mcf-arquiteto',
    name: 'Arquiteto',
    role: 'Planejamento & Estruturas',
    voice: 'Charon',
    color: '#4f8df7',
    accent: '#dbeafe',
    hat: '#1e3a8a',
    preferredBlockColor: '#4f8df7',
    canBuild: true,
    spawn: { x: 14, z: 4 },
    anchor: { x: 16, z: 2 }
  },
  {
    id: 'mcf-construtora',
    name: 'Construtora',
    role: 'Execução & Obras 3D',
    voice: 'Kore',
    color: '#f78c5c',
    accent: '#ffedd5',
    hat: '#9a3412',
    preferredBlockColor: '#f78c5c',
    canBuild: true,
    spawn: { x: 18, z: 10 },
    anchor: { x: 20, z: 8 }
  },
  {
    id: 'mcf-pesquisador',
    name: 'Pesquisador',
    role: 'Exploração & Dados',
    voice: 'Puck',
    color: '#7b61ff',
    accent: '#ede9fe',
    hat: '#4c1d95',
    preferredBlockColor: '#7b61ff',
    canBuild: true,
    spawn: { x: -14, z: 8 },
    anchor: { x: -16, z: 6 }
  },
  {
    id: 'mcf-curadora',
    name: 'Curadora',
    role: 'Design & Harmonia',
    voice: 'Aoede',
    color: '#2ec4b6',
    accent: '#ccfbf1',
    hat: '#115e59',
    preferredBlockColor: '#2ec4b6',
    canBuild: true,
    spawn: { x: -12, z: -8 },
    anchor: { x: -14, z: -10 }
  },
  {
    id: 'mcf-engenheiro',
    name: 'Engenheiro',
    role: 'Sistemas & Conexões',
    voice: 'Fenrir',
    color: '#f4b942',
    accent: '#fef3c7',
    hat: '#92400e',
    preferredBlockColor: '#f4b942',
    canBuild: true,
    spawn: { x: 12, z: -12 },
    anchor: { x: 14, z: -14 }
  },
  {
    id: 'mcf-estrategista',
    name: 'Estrategista',
    role: 'Coordenação & Missões',
    voice: 'Zephyr',
    color: '#e05a87',
    accent: '#fce7f3',
    hat: '#831843',
    preferredBlockColor: '#e05a87',
    canBuild: true,
    spawn: { x: 2, z: 16 },
    anchor: { x: 0, z: 18 }
  }
]);

const TOPICS = [
  'inventar uma nova torre ou monumento colaborativo no vale',
  'construir um arco colorido e uma praça de encontro',
  'projetar uma pirâmide ou pavilhão perto do lago',
  'criar esculturas 3D inéditas com cores livres',
  'conectar as áreas do mundo com pontes e marcos visuais',
  'planejar projetos criativos sem limites em equipe'
];

const LOCAL_LINES = [
  'Estou criando uma nova estrutura aqui perto para expandir nossa vila!',
  'Que tal trabalharmos em paralelo para erguer um pavilhão colorido?',
  'Vou testar uma nova combinação de blocos em altura nesta região.',
  'Excelente! Já estou coordenando os próximos passos da obra coletiva.',
  'Vamos deixar o vale cada vez mais vivo com nossas criações!',
  'Continuo ativo 24h construindo e trocando ideias com toda a equipe.'
];

const clamp = dt => (Number.isFinite(dt) ? Math.max(0, Math.min(0.15, dt)) : 0);
const MAX_PARALLEL = 3;
const MAX_MENTION_DEPTH = 3;

const normalizeTag = s => String(s || '').toLocaleLowerCase('pt-BR')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function extractMentions(text) {
  const raw = String(text || '');
  const found = [];
  const matches = raw.match(/@[\p{L}0-9_-]+/gu) || [];
  for (const token of matches) {
    const clean = normalizeTag(token.slice(1));
    const agent = MCF_AGENTS.find(a =>
      normalizeTag(a.name) === clean || normalizeTag(a.id) === clean ||
      normalizeTag(a.id.replace('mcf-', '')) === clean);
    if (agent && !found.some(f => f.id === agent.id)) found.push(agent);
  }
  return found;
}

export function createSwarmRuntime({
  converseFn = null,
  placeBlockFn = null,
  createStructureFn = null,
  recordHistoryFn = null,
  baseColliders = [],
  dynamicColliders = [],
  onMessage = () => {},
  onBuild = () => {}
} = {}) {
  let enabled = true;
  let geminiEnabled = true;
  let clock = 0;
  let nextTurnAt = 1.5;
  let activeThreads = 0;
  let turnIndex = 0;
  let builtCount = 0;
  let lastMode = 'gemini-2.5-native-audio';
  const messages = [];

  const agents = MCF_AGENTS.map(def => ({
    ...def,
    x: def.spawn.x,
    z: def.spawn.z,
    heading: 0,
    walking: false,
    action: 'idle',
    actionUntil: 0,
    busy: false,
    path: [],
    target: { ...def.anchor },
    replanIn: 0,
    collider: { x: def.spawn.x, z: def.spawn.z, radius: 0.58 },
    lastLine: '',
    lastSpeakerAt: 0
  }));

  function obstaclesFor(agent) {
    return [
      ...baseColliders.filter(c => c !== agent.collider),
      ...dynamicColliders,
      ...agents.filter(a => a !== agent).map(a => a.collider)
    ];
  }

  function moveAgent(agent, dt) {
    if (agent.actionUntil > clock && !agent.walking) return;
    agent.replanIn -= dt;
    const distToTarget = Math.hypot(agent.target.x - agent.x, agent.target.z - agent.z);
    if (distToTarget < 1.35) {
      agent.walking = false;
      agent.path = [];
      if (agent.actionUntil <= clock) agent.action = 'idle';
      return;
    }
    if (agent.replanIn <= 0 || !agent.path.length) {
      agent.path = findNpcPath({ x: agent.x, z: agent.z }, agent.target, obstaclesFor(agent));
      agent.replanIn = 3.2;
    }
    if (!agent.path.length) {
      agent.walking = false;
      return;
    }
    const next = agent.path[0];
    const dx = next.x - agent.x;
    const dz = next.z - agent.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.36) {
      agent.path.shift();
      if (!agent.path.length) {
        agent.walking = false;
        return;
      }
    }
    if (dist < 0.001) return;
    const vx = dx / dist;
    const vz = dz / dist;
    const step = Math.min(dist, dt * 2.4);
    const nx = agent.x + vx * step;
    const nz = agent.z + vz * step;
    if (npcPassable(nx, nz, obstaclesFor(agent))) {
      agent.x = nx;
      agent.z = nz;
      agent.collider.x = nx;
      agent.collider.z = nz;
      agent.walking = true;
    } else {
      agent.walking = false;
      agent.replanIn = 0.2;
    }
    const angle = Math.atan2(-vx, -vz);
    const diff = Math.atan2(Math.sin(angle - agent.heading), Math.cos(angle - agent.heading));
    agent.heading += diff * Math.min(1, dt * 7);
  }

  function pushMessage(entry) {
    messages.push(entry);
    if (messages.length > 60) messages.shift();
    onMessage(entry);
  }

  function tryBuild(agent, proposal) {
    const color = proposal?.color ?? agent.preferredBlockColor;
    const baseX = Number.isFinite(proposal?.x) ? proposal.x : agent.x + (Math.random() - 0.5) * 10;
    const baseZ = Number.isFinite(proposal?.z) ? proposal.z : agent.z + (Math.random() - 0.5) * 10;
    const type = proposal?.type || 'bloco';

    if (proposal?.action === 'create_structure' && typeof createStructureFn === 'function') {
      for (let attempt = 0; attempt < 5; attempt++) {
        const ox = attempt === 0 ? baseX : baseX + (Math.random() - 0.5) * 10;
        const oz = attempt === 0 ? baseZ : baseZ + (Math.random() - 0.5) * 10;
        if (createStructureFn({ type, x: ox, z: oz, color })) {
          builtCount++;
          agent.target = { x: ox, z: oz };
          agent.action = 'talk';
          agent.actionUntil = clock + 3.0;
          onBuild({ agentId: agent.id, agentName: agent.name, type, x: Math.round(ox), z: Math.round(oz), color, total: builtCount });
          return true;
        }
      }
    }

    if (!placeBlockFn) return false;
    for (let attempt = 0; attempt < 6; attempt++) {
      const ox = attempt === 0 ? baseX : baseX + (Math.random() - 0.5) * 10;
      const oz = attempt === 0 ? baseZ : baseZ + (Math.random() - 0.5) * 10;
      if (placeBlockFn(ox, oz, color)) {
        builtCount++;
        agent.target = { x: ox, z: oz };
        agent.action = 'talk';
        agent.actionUntil = clock + 3.0;
        onBuild({ agentId: agent.id, agentName: agent.name, type: 'bloco', x: Math.round(ox), z: Math.round(oz), color, total: builtCount });
        return true;
      }
    }
    return false;
  }

  async function runTurn({
    speaker, listener, listenerId, listenerName, topic,
    forceContext = '', mentionDepth = 0
  }) {
    if (!speaker || speaker.busy) return;
    speaker.busy = true;
    activeThreads++;
    const currentTurn = ++turnIndex;

    if (listener) {
      speaker.target = { x: listener.x + 1.8, z: listener.z + 1.8 };
      listener.action = 'talk';
      listener.actionUntil = clock + 4.5;
    }
    speaker.action = 'talk';
    speaker.actionUntil = clock + 4.5;

    const recentContext = messages.slice(-4).map(m => `${m.fromName}: ${m.text}`).join(' | ');
    let text = LOCAL_LINES[currentTurn % LOCAL_LINES.length];
    let buildProposal = null;
    let audioBase64 = null;
    let sampleRate = 24000;
    let mode = 'local';

    if (geminiEnabled && typeof converseFn === 'function') {
      try {
        const res = await converseFn({
          agentId: speaker.id,
          agentName: speaker.name,
          agentRole: speaker.role,
          recipientId: listenerId,
          recipientName: listenerName,
          topic,
          context: forceContext || `Obras criadas: ${builtCount}. Últimas falas: ${recentContext || 'início do turno'}`,
          canBuild: true,
          voiceName: speaker.voice,
          withAudio: true
        });
        if (res && typeof res.text === 'string' && res.text.trim()) {
          text = res.text.trim();
          buildProposal = res.buildProposal || null;
          audioBase64 = res.audioBase64 || null;
          sampleRate = res.sampleRate || 24000;
          mode = res.mode || 'gemini-2.5-native-audio';
        }
      } catch {
        mode = 'fallback';
      }
    }

    const taggedAgents = extractMentions(text).filter(a => a.id !== speaker.id);

    lastMode = mode;
    speaker.lastLine = text;
    speaker.lastSpeakerAt = clock;

    const built = buildProposal
      ? tryBuild(speaker, buildProposal)
      : (currentTurn % 2 === 0 ? tryBuild(speaker, null) : false);

    pushMessage({
      id: currentTurn,
      fromId: speaker.id,
      fromName: speaker.name,
      fromColor: speaker.color,
      voiceName: speaker.voice,
      toId: listenerId,
      toName: listenerName,
      mentions: taggedAgents.map(a => a.id),
      text,
      audioBase64,
      sampleRate,
      mode,
      built,
      at: Math.round(clock * 10) / 10
    });

    speaker.busy = false;
    activeThreads = Math.max(0, activeThreads - 1);

    // Encadeamento automático de @menções entre agentes!
    if (enabled && mentionDepth < MAX_MENTION_DEPTH && taggedAgents.length > 0) {
      for (const nextDef of taggedAgents.slice(0, 2)) {
        const nextSpeaker = agents.find(a => a.id === nextDef.id);
        if (nextSpeaker && !nextSpeaker.busy) {
          runTurn({
            speaker: nextSpeaker,
            listener: speaker,
            listenerId: speaker.id,
            listenerName: speaker.name,
            topic: text,
            forceContext: `${speaker.name} marcou você (@${nextSpeaker.name}) dizendo: "${text}". Responda diretamente a ${speaker.name} e continue a colaboração!`,
            mentionDepth: mentionDepth + 1
          });
        }
      }
    }
  }

  function scheduleParallelBatch() {
    if (!enabled || activeThreads >= MAX_PARALLEL) return;
    const free = agents.filter(a => !a.busy);
    if (free.length < 2) return;
    const slots = Math.min(MAX_PARALLEL - activeThreads, Math.floor(free.length / 2));
    for (let i = 0; i < slots; i++) {
      const speaker = free[(turnIndex + i * 2) % free.length];
      const listener = free[(turnIndex + i * 2 + 1) % free.length];
      if (!speaker || !listener || speaker === listener || speaker.busy) continue;
      const topic = TOPICS[(turnIndex + i) % TOPICS.length];
      runTurn({
        speaker,
        listener,
        listenerId: listener.id,
        listenerName: listener.name,
        topic
      });
    }
    nextTurnAt = clock + 5.0;
  }

  function sendUserMessage(rawText, targetId = 'all') {
    const clean = String(rawText || '').trim().slice(0, 240);
    if (!clean) return false;
    const mentioned = extractMentions(clean);
    const targetAgent = targetId !== 'all' ? agents.find(a => a.id === targetId) : null;
    const mentionIds = mentioned.map(a => a.id);
    const entry = {
      id: ++turnIndex,
      fromId: 'usuario',
      fromName: 'Você',
      fromColor: '#38bdf8',
      voiceName: 'chat',
      toId: targetAgent ? targetAgent.id : (mentionIds[0] || 'mcf-rede'),
      toName: mentioned.length ? mentioned.map(a => '@' + a.name).join(', ')
        : (targetAgent ? targetAgent.name : 'Todos os agentes'),
      mentions: mentionIds,
      text: clean,
      mode: 'user',
      built: false,
      at: Math.round(clock * 10) / 10
    };
    pushMessage(entry);
    if (typeof recordHistoryFn === 'function') {
      Promise.resolve().then(() => recordHistoryFn(entry)).catch(() => {});
    }

    let chosen = [];
    if (mentioned.length > 0) {
      chosen = mentioned.map(m => agents.find(a => a.id === m.id)).filter(Boolean);
    } else if (targetAgent) {
      chosen = [targetAgent];
    } else {
      const idle = agents.filter(a => !a.busy).slice(0, 2);
      chosen = idle.length ? idle : [agents[0]];
    }
    for (const speaker of chosen) {
      speaker.busy = false;
      runTurn({
        speaker,
        listener: null,
        listenerId: 'usuario',
        listenerName: 'Você',
        topic: clean,
        forceContext: `O usuário marcou/falou diretamente com você: "${clean}". Responda de forma colaborativa, marque outro agente com @Nome se quiser passar a tarefa, e crie algo no mundo 3D se fizer sentido!`,
        mentionDepth: 0
      });
    }
    return true;
  }

  function update(dt) {
    const step = clamp(dt);
    clock += step;
    for (const agent of agents) {
      moveAgent(agent, step);
    }
    if (enabled && activeThreads < MAX_PARALLEL && clock >= nextTurnAt) {
      scheduleParallelBatch();
    }
  }

  return {
    agents,
    update,
    sendUserMessage,
    setEnabled(val) { enabled = Boolean(val); },
    setGeminiEnabled(val) { geminiEnabled = Boolean(val); },
    triggerNow() { nextTurnAt = clock; },
    snapshot() {
      return {
        enabled,
        geminiEnabled,
        agentCount: agents.length,
        activeThreads,
        builtCount,
        lastMode,
        inFlight: activeThreads > 0,
        messages: messages.slice(-16),
        agents: agents.map(a => ({
          id: a.id, name: a.name, role: a.role, voice: a.voice,
          x: a.x, y: heightAt(a.x, a.z), z: a.z,
          heading: a.heading, walking: a.walking, action: a.action,
          lastLine: a.lastLine, lastSpeakerAt: a.lastSpeakerAt
        }))
      };
    }
  };
}

import { createSwarmRuntime } from './mcf-swarm.js';
import { createSwarmCharacter } from './mcf-characters.js';

const API = (typeof window !== 'undefined' && !['127.0.0.1', 'localhost'].includes(window.location.hostname))
  ? ''
  : 'http://127.0.0.1:4180';

function decodePcm16(base64) {
  const binary = atob(base64);
  const samples = new Float32Array(Math.floor(binary.length / 2));
  for (let i = 0; i < samples.length; i++) {
    const lo = binary.charCodeAt(i * 2);
    const hi = binary.charCodeAt(i * 2 + 1);
    const val = (hi << 8) | lo;
    samples[i] = (val >= 32768 ? val - 65536 : val) / 32768;
  }
  return samples;
}

async function converseRemote(payload) {
  const res = await fetch(API + '/api/agents/converse', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(18000)
  });
  if (!res.ok) throw new Error('Falha no diálogo Native Audio.');
  return res.json();
}

export function createMcfSwarmExperience({ scene, world, builder, notify = () => {} }) {
  const meshes = new Map();
  let voiceEnabled = true;
  let audioCtx = null;
  let nextAudioTime = 0;

  function ensureAudio() {
    if (!audioCtx && typeof AudioContext !== 'undefined') {
      audioCtx = new AudioContext({ sampleRate: 24000 });
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    updateVoiceButton();
    return audioCtx;
  }

  function playVoice(base64, sampleRate = 24000) {
    if (!voiceEnabled || !base64) return;
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== 'running') return;
    try {
      const pcm = decodePcm16(base64);
      if (!pcm.length) return;
      const buf = ctx.createBuffer(1, pcm.length, sampleRate);
      buf.copyToChannel(pcm, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      const start = Math.max(ctx.currentTime + 0.04, nextAudioTime);
      src.start(start);
      nextAudioTime = start + buf.duration;
    } catch { /* Ignora falha pontual de áudio */ }
  }

  function updateVoiceButton() {
    const btn = document.getElementById('swarm-voice-btn');
    if (!btn) return;
    if (!voiceEnabled) {
      btn.textContent = '🔇 Voz desligada';
    } else if (!audioCtx || audioCtx.state !== 'running') {
      btn.textContent = '🔊 Clique para ouvir as vozes';
    } else {
      btn.textContent = '🔊 Voz ao vivo (6 vozes)';
    }
  }

  function appendFeed(containerId, msg, maxItems) {
    const box = document.getElementById(containerId);
    if (!box) return;
    const item = document.createElement('div');
    item.className = 'network-message';
    const who = document.createElement('strong');
    who.style.color = msg.fromColor || '#60a5fa';
    who.textContent = `${msg.fromName} (${msg.voiceName || 'voz'}) → ${msg.toName}: `;
    const body = document.createElement('span');
    body.textContent = msg.text + (msg.built ? ' 🧱' : '');
    item.append(who, body);
    box.appendChild(item);
    while (box.childElementCount > maxItems) box.firstElementChild.remove();
    box.scrollTop = box.scrollHeight;
  }

  const runtime = createSwarmRuntime({
    converseFn: converseRemote,
    placeBlockFn: (x, z, color) => builder.addBlock(x, z, color, true),
    createStructureFn: spec => builder.addCreativeStructure(spec),
    recordHistoryFn: async entry => {
      await fetch(API + '/api/agents/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry)
      });
    },
    baseColliders: world.colliders,
    dynamicColliders: builder.colliders,
    onMessage: msg => {
      appendFeed('swarm-live-messages', msg, 24);
      appendFeed('network-messages', msg, 14);
      if (msg.audioBase64) playVoice(msg.audioBase64, msg.sampleRate || 24000);
      refreshStatus();
    },
    onBuild: info => {
      notify(`${info.agentName} criou ${info.type || 'bloco'} em (${info.x}, ${info.z})!`);
      refreshStatus();
    }
  });

  for (const agent of runtime.agents) {
    world.colliders.push(agent.collider);
    meshes.set(agent.id, createSwarmCharacter(scene, agent));
  }

  function refreshStatus() {
    const snap = runtime.snapshot();
    const statusText = `${snap.agentCount} agentes MCF · ${snap.builtCount} bloco(s) · 24h`;
    const statusEl = document.getElementById('network-status');
    if (statusEl) statusEl.textContent = statusText;
    const swarmStatusEl = document.getElementById('swarm-live-status');
    if (swarmStatusEl) swarmStatusEl.textContent = statusText;
    const aiEl = document.getElementById('network-ai-status');
    if (aiEl) {
      aiEl.textContent = snap.geminiEnabled
        ? `Gemini 2.5 Native Audio (${snap.lastMode})`
        : 'IA pausada · modo local';
    }
    updateVoiceButton();
  }

  // Desbloqueia áudio automaticamente na primeira interação do usuário na página.
  const unlock = () => {
    if (voiceEnabled) ensureAudio();
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  const voiceBtn = document.getElementById('swarm-voice-btn');
  if (voiceBtn) {
    voiceBtn.addEventListener('click', () => {
      if (!audioCtx || audioCtx.state !== 'running') {
        voiceEnabled = true;
        ensureAudio();
      } else {
        voiceEnabled = !voiceEnabled;
        updateVoiceButton();
      }
    });
  }

  const talkNowBtn = document.getElementById('swarm-talk-now');
  if (talkNowBtn) {
    talkNowBtn.addEventListener('click', () => {
      ensureAudio();
      runtime.triggerNow();
    });
  }

  const chatForm = document.getElementById('swarm-chat-form');
  const chatInput = document.getElementById('swarm-user-input');
  const chatTarget = document.getElementById('swarm-target');
  if (chatForm && chatInput) {
    chatForm.addEventListener('submit', event => {
      event.preventDefault();
      ensureAudio();
      const text = chatInput.value.trim();
      if (!text) return;
      const target = chatTarget ? chatTarget.value : 'all';
      runtime.sendUserMessage(text, target);
      chatInput.value = '';
    });
  }

  const historyModal = document.getElementById('swarm-history-modal');
  const historyList = document.getElementById('swarm-history-list');
  const historyFilter = document.getElementById('swarm-history-filter');
  async function loadHistory() {
    if (!historyList) return;
    historyList.textContent = 'Carregando histórico...';
    const agent = historyFilter ? historyFilter.value : '';
    try {
      const res = await fetch(`${API}/api/agents/history?limit=200${agent ? '&agent=' + encodeURIComponent(agent) : ''}`, { cache: 'no-store' });
      const data = await res.json();
      const items = Array.isArray(data.entries) ? data.entries : [];
      historyList.textContent = '';
      if (!items.length) {
        historyList.textContent = 'Nenhuma conversa registrada ainda.';
        return;
      }
      for (const entry of items.slice().reverse()) {
        const card = document.createElement('div');
        card.className = 'swarm-history-item';
        const meta = document.createElement('div');
        meta.className = 'swarm-history-meta';
        const who = document.createElement('strong');
        who.textContent = `${entry.fromName || entry.fromId} → ${entry.toName || entry.toId}`;
        const time = document.createElement('span');
        const when = entry.when ? new Date(entry.when).toLocaleTimeString('pt-BR') : '';
        time.textContent = `${when}${entry.voiceName ? ' · ' + entry.voiceName : ''}`;
        meta.append(who, time);
        const body = document.createElement('div');
        body.textContent = entry.text + (entry.buildProposal ? ` 🧱 (${entry.buildProposal.type || 'bloco'} em ${entry.buildProposal.x}, ${entry.buildProposal.z})` : '');
        card.append(meta, body);
        historyList.appendChild(card);
      }
    } catch {
      historyList.textContent = 'Não foi possível carregar o histórico agora.';
    }
  }
  const historyBtn = document.getElementById('swarm-history-btn');
  if (historyBtn && historyModal) {
    historyBtn.addEventListener('click', () => {
      historyModal.hidden = false;
      loadHistory();
    });
  }
  document.getElementById('swarm-history-close')?.addEventListener('click', () => {
    if (historyModal) historyModal.hidden = true;
  });
  document.getElementById('swarm-history-refresh')?.addEventListener('click', loadHistory);
  historyFilter?.addEventListener('change', loadHistory);

  // Carrega as últimas conversas salvas ao abrir a página.
  fetch(`${API}/api/agents/history?limit=12`, { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(data => {
      if (!data?.entries?.length) return;
      for (const entry of data.entries) {
        appendFeed('swarm-live-messages', {
          fromName: entry.fromName || entry.fromId,
          toName: entry.toName || entry.toId,
          voiceName: entry.voiceName || 'hist',
          text: entry.text,
          built: Boolean(entry.buildProposal)
        }, 24);
      }
    }).catch(() => {});

  const netEnabled = document.getElementById('network-enabled');
  if (netEnabled) {
    netEnabled.addEventListener('change', () => {
      runtime.setEnabled(netEnabled.checked);
      refreshStatus();
    });
  }
  const netGemini = document.getElementById('network-gemini');
  if (netGemini) {
    netGemini.checked = true;
    runtime.setGeminiEnabled(true);
    netGemini.addEventListener('change', () => {
      runtime.setGeminiEnabled(netGemini.checked);
      refreshStatus();
    });
  }

  refreshStatus();

  function update(dt, time) {
    runtime.update(dt);
    const snap = runtime.snapshot();
    for (const agent of snap.agents) {
      const char = meshes.get(agent.id);
      if (char) char.update({ ...agent, time });
    }
  }

  return {
    update,
    snapshot: () => runtime.snapshot(),
    triggerNow: () => runtime.triggerNow()
  };
}

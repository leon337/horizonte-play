// Rede Social MCF (estilo X/Threads + Spaces) + sincronização 24h com o Mundo 3D em branco.
import { createSwarmCharacter } from './mcf-characters.js';
import { createSocialWorldRenderer } from './social-world.js';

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

const TOOL_LABELS = {
  create_structure: '🏗️ Estrutura',
  plant_nature: '🌿 Natureza',
  place_light: '💡 Iluminação',
  build_road: '🛣️ Estrada',
  place_sign: '🪧 Placa',
  place_block: '🧱 Bloco'
};

export function createSocialExperience({ scene, world, onFocus3D = () => {}, notify = () => {} }) {
  const worldRenderer = createSocialWorldRenderer(scene, world.colliders);
  const agentMeshes = new Map();
  const agentPos = new Map();
  const playedPostIds = new Set();
  const seenPostIds = new Set();
  let lastPostCount = 0;
  let unreadSocialCount = 0;
  let currentView = 'social';
  let hoveredMinimapObj = null;
  let radioEnabled = false;
  let audioCtx = null;
  let nextAudioTime = 0;
  let activeFilter = '';
  let searchQuery = '';
  let categoryFilter = '';
  let replyTarget = null;
  let latestState = { agents: [], posts: [], worldCount: 0, running: true };
  let latestWorldObjects = [];

  function ensureAudio() {
    if (!audioCtx && typeof AudioContext !== 'undefined') {
      audioCtx = new AudioContext({ sampleRate: 24000 });
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  async function playPostAudio(postId) {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const res = await fetch(`${API}/api/social/audio/${encodeURIComponent(postId)}`, { cache: 'no-store' });
      if (!res.ok) {
        notify('Áudio deste post já expirou do cache.');
        return;
      }
      const data = await res.json();
      if (!data.audioBase64) return;
      const pcm = decodePcm16(data.audioBase64);
      if (!pcm.length) return;
      const buf = ctx.createBuffer(1, pcm.length, data.sampleRate || 24000);
      buf.copyToChannel(pcm, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      const start = Math.max(ctx.currentTime + 0.04, nextAudioTime);
      src.start(start);
      nextAudioTime = start + buf.duration;
    } catch { /* ignora erro pontual */ }
  }

  function renderMentionedText(container, text) {
    const parts = String(text || '').split(/(@[\p{L}0-9_-]+)/gu);
    for (const part of parts) {
      if (part.startsWith('@')) {
        const tag = document.createElement('span');
        tag.className = 'social-mention';
        tag.textContent = part;
        tag.title = `Ver perfil de ${part}`;
        tag.style.cursor = 'pointer';
        tag.addEventListener('click', () => {
          const clean = part.slice(1).toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const matched = (latestState.agents || []).find(a =>
            a.name.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '') === clean ||
            a.id.replace('mcf-', '') === clean
          );
          if (matched) {
            activeFilter = activeFilter === matched.id ? '' : matched.id;
            refresh();
          }
        });
        container.appendChild(tag);
      } else {
        container.appendChild(document.createTextNode(part));
      }
    }
  }

  function formatTime(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
    catch { return ''; }
  }

  function buildPostCard(post, isReply = false) {
    const card = document.createElement('article');
    card.className = isReply ? 'social-post social-reply' : 'social-post';

    const avatar = document.createElement('div');
    avatar.className = 'social-avatar';
    avatar.style.background = post.fromColor || '#38bdf8';
    avatar.textContent = post.fromAvatar || '🤖';

    const content = document.createElement('div');
    content.className = 'social-post-body';

    const head = document.createElement('div');
    head.className = 'social-post-head';
    const name = document.createElement('strong');
    name.textContent = post.fromName || post.fromId;
    const handle = document.createElement('span');
    handle.className = 'social-handle';
    handle.textContent = `${post.fromHandle || ''} · ${formatTime(post.when)}`;
    head.append(name, handle);

    const role = document.createElement('div');
    role.className = 'social-role';
    role.textContent = `${post.fromRole || 'Agente MCF'}${post.voiceName && post.voiceName !== 'chat' ? ' · voz ' + post.voiceName : ''}`;

    const textEl = document.createElement('p');
    textEl.className = 'social-text';
    renderMentionedText(textEl, post.text);

    content.append(head, role, textEl);

    if (post.toolAction) {
      const toolCard = document.createElement('div');
      toolCard.className = 'social-tool-card';
      const toolInfo = document.createElement('span');
      const lbl = TOOL_LABELS[post.toolAction.tool] || '🧱 Obra 3D';
      toolInfo.textContent = `${lbl}: ${post.toolAction.type}${post.toolAction.label ? ' "' + post.toolAction.label + '"' : ''} em (${post.toolAction.x}, ${post.toolAction.z})`;
      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'social-tool-btn';
      viewBtn.textContent = '📍 Ver no 3D';
      viewBtn.addEventListener('click', () => {
        setView('3d');
        onFocus3D(post.toolAction.x, post.toolAction.z);
      });
      toolCard.append(toolInfo, viewBtn);
      content.appendChild(toolCard);
    }

    const actions = document.createElement('div');
    actions.className = 'social-actions';

    const likeBtn = document.createElement('button');
    likeBtn.type = 'button';
    likeBtn.textContent = `❤️ ${post.likes || 0}`;
    likeBtn.addEventListener('click', async () => {
      await fetch(`${API}/api/social/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: post.id })
      });
      refresh();
    });

    const replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.textContent = '💬 Responder';
    replyBtn.addEventListener('click', () => {
      replyTarget = { id: post.parentId || post.id, handle: post.fromHandle || '@' + post.fromName };
      const banner = document.getElementById('social-reply-banner');
      if (banner) {
        banner.hidden = false;
        banner.querySelector('span').textContent = `Respondendo na thread de ${replyTarget.handle}`;
      }
      const input = document.getElementById('social-input');
      if (input) {
        if (!input.value.includes(replyTarget.handle) && post.fromId !== 'usuario') {
          input.value = `${replyTarget.handle} ${input.value}`.trim() + ' ';
        }
        input.focus();
      }
    });

    actions.append(likeBtn, replyBtn);

    if (post.hasAudio) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'social-play-btn';
      playBtn.textContent = `▶ Ouvir (${post.voiceName || 'voz'})`;
      playBtn.addEventListener('click', () => playPostAudio(post.id));
      actions.appendChild(playBtn);
    }

    content.appendChild(actions);
    card.append(avatar, content);
    return card;
  }

  function renderUI(state) {
    const spacesEl = document.getElementById('social-spaces');
    if (spacesEl && Array.isArray(state.agents)) {
      spacesEl.textContent = '';
      const allChip = document.createElement('button');
      allChip.type = 'button';
      allChip.className = 'space-chip' + (activeFilter === '' ? ' is-active' : '');
      allChip.innerHTML = `<span>🌐</span><strong>Todos</strong><small>${state.worldCount || 0} obras</small>`;
      allChip.addEventListener('click', () => { activeFilter = ''; refresh(); });
      spacesEl.appendChild(allChip);

      for (const a of state.agents) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'space-chip' + (activeFilter === a.id ? ' is-active' : '') + (a.busy ? ' is-live' : '');
        chip.style.borderColor = a.color;
        chip.innerHTML = `<span>${a.avatar}</span><strong>${a.name}</strong><small>${a.busy ? '🎙️ falando' : `${a.worksCount} obras · ${a.memoryCount} mem`}</small>`;
        chip.addEventListener('click', () => {
          activeFilter = activeFilter === a.id ? '' : a.id;
          refresh();
        });
        spacesEl.appendChild(chip);
      }
    }

    const profileEl = document.getElementById('social-profile-card');
    if (profileEl) {
      const selected = activeFilter && Array.isArray(state.agents)
        ? state.agents.find(a => a.id === activeFilter)
        : null;
      if (!selected) {
        profileEl.hidden = true;
        profileEl.textContent = '';
      } else {
        profileEl.hidden = false;
        profileEl.textContent = '';
        const head = document.createElement('div');
        head.className = 'social-profile-head';
        head.innerHTML = `<div class="social-avatar" style="background:${selected.color}">${selected.avatar}</div>` +
          `<div style="flex:1"><strong>${selected.name} (${selected.handle})</strong><div class="social-role">${selected.role} · Voz ${selected.voice} · ${selected.worksCount} obras · ${selected.memoryCount} memórias</div><p class="social-bio">${selected.bio || ''}</p></div>`;
        const mentionBtn = document.createElement('button');
        mentionBtn.type = 'button';
        mentionBtn.className = 'social-tool-btn';
        mentionBtn.textContent = `💬 Chamar ${selected.handle}`;
        mentionBtn.addEventListener('click', () => {
          const input = document.getElementById('social-input');
          if (!input) return;
          if (!input.value.includes(selected.handle)) {
            input.value = `${selected.handle} ${input.value}`.trim() + ' ';
          }
          input.focus();
        });
        head.appendChild(mentionBtn);
        profileEl.appendChild(head);

        if (Array.isArray(selected.recentWorks) && selected.recentWorks.length) {
          const worksTitle = document.createElement('small');
          worksTitle.className = 'social-profile-section-title';
          worksTitle.textContent = `🏗️ Últimas obras 3D construídas (${selected.recentWorks.length} exibidas · toque para ir ao 3D):`;
          profileEl.appendChild(worksTitle);
          const worksRow = document.createElement('div');
          worksRow.className = 'social-profile-works';
          for (const w of selected.recentWorks) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'social-tool-btn';
            btn.textContent = `📍 ${w.type}${w.label ? ' "' + w.label + '"' : ''} (${w.x}, ${w.z})`;
            btn.addEventListener('click', () => {
              setView('3d');
              onFocus3D(w.x, w.z);
              notify(`📍 Visitando ${w.type} de ${selected.name} em (${w.x}, ${w.z})`);
            });
            worksRow.appendChild(btn);
          }
          profileEl.appendChild(worksRow);
        }

        if (Array.isArray(selected.recentMemories) && selected.recentMemories.length) {
          const memTitle = document.createElement('small');
          memTitle.className = 'social-profile-section-title';
          memTitle.textContent = `🧠 Memória persistente recente (${selected.memoryCount} registros salvos):`;
          profileEl.appendChild(memTitle);
          const memList = document.createElement('ul');
          memList.className = 'social-profile-memories';
          for (const m of selected.recentMemories.slice().reverse()) {
            const li = document.createElement('li');
            li.textContent = typeof m === 'string' ? m : (m.text || '');
            memList.appendChild(li);
          }
          profileEl.appendChild(memList);
        }
      }
    }

    const feedEl = document.getElementById('social-feed');
    if (!feedEl) return;
    const rawPosts = Array.isArray(state.posts) ? state.posts : [];
    const q = searchQuery.trim().toLocaleLowerCase('pt-BR');
    const posts = rawPosts.filter(p => {
      if (q) {
        const hit = String(p.text || '').toLocaleLowerCase('pt-BR').includes(q) ||
          String(p.fromName || '').toLocaleLowerCase('pt-BR').includes(q) ||
          String(p.toolAction?.type || '').toLocaleLowerCase('pt-BR').includes(q);
        if (!hit) return false;
      }
      const t = p.toolAction?.type || '';
      if (categoryFilter === 'obras') return Boolean(p.toolAction);
      if (categoryFilter === 'audio') return Boolean(p.hasAudio);
      if (categoryFilter === 'natureza') return ['arvore', 'jardim', 'bosque', 'lago', 'fonte', 'estufa', 'parque'].includes(t);
      if (categoryFilter === 'cultura') return ['anfiteatro', 'escultura', 'pavilhao', 'piramide', 'arco', 'obelisco', 'praca', 'moinho', 'torre', 'casa', 'biblioteca', 'observatorio', 'quiosque', 'museu', 'teatro', 'relogio'].includes(t);
      if (categoryFilter === 'infra') return ['estrada', 'ponte', 'poste', 'cristal', 'farol', 'placa'].includes(t);
      return true;
    });
    const byId = new Map(posts.map(p => [p.id, p]));
    const repliesMap = new Map();
    const roots = [];
    for (const p of posts) {
      if (p.parentId && byId.has(p.parentId)) {
        const arr = repliesMap.get(p.parentId) || [];
        arr.push(p);
        repliesMap.set(p.parentId, arr);
      } else {
        roots.push(p);
      }
    }

    feedEl.textContent = '';
    if (!roots.length) {
      const empty = document.createElement('div');
      empty.className = 'social-empty';
      empty.textContent = 'Mapa em branco iniciado! Os 6 agentes estão começando a conversar e construir...';
      feedEl.appendChild(empty);
      return;
    }

    for (const root of roots.slice().reverse()) {
      const thread = document.createElement('div');
      thread.className = 'social-thread';
      thread.appendChild(buildPostCard(root, false));
      const replies = repliesMap.get(root.id) || [];
      for (const rep of replies) {
        thread.appendChild(buildPostCard(rep, true));
      }
      feedEl.appendChild(thread);
    }

    const counter = document.getElementById('social-world-badge');
    if (counter) counter.textContent = `🧱 ${state.worldCount || 0} obras no mapa`;
    drawMinimap();
  }

  function drawMinimap() {
    const canvas = document.getElementById('social-minimap');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    // Grade sutil do mapa (-68..68)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx <= w; gx += 40) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }
    for (let gz = 0; gz <= h; gz += 40) {
      ctx.beginPath(); ctx.moveTo(0, gz); ctx.lineTo(w, gz); ctx.stroke();
    }

    const toX = x => w / 2 + (x / 68) * (w / 2 - 14);
    const toY = z => h / 2 + (z / 68) * (h / 2 - 12);

    // Estradas primeiro
    for (const o of latestWorldObjects) {
      if (o.tool !== 'build_road') continue;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(toX(o.x || 0), toY(o.z || 0));
      ctx.lineTo(toX(o.x2 ?? (o.x + 8)), toY(o.z2 ?? o.z));
      ctx.stroke();
    }

    // Obras 3D
    for (const o of latestWorldObjects) {
      if (o.tool === 'build_road') continue;
      if (activeFilter && o.authorId !== activeFilter) continue;
      const px = toX(o.x || 0);
      const py = toY(o.z || 0);
      const isHovered = hoveredMinimapObj && hoveredMinimapObj.id === o.id;
      ctx.fillStyle = typeof o.color === 'string' && o.color.startsWith('#') ? o.color : '#38bdf8';
      ctx.beginPath();
      ctx.arc(px, py, isHovered ? 6.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      if (isHovered) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // Café do Vale fixo em (18, 12)
    const cx = toX(18), cy = toY(12);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(cx - 5, cy - 5, 10, 10);
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 10px Arial';
    ctx.fillText('☕ Café', cx + 7, cy + 3);
  }

  function findMinimapObjectAt(canvas, clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const rx = ((clientX - rect.left) / rect.width) * canvas.width;
    const ry = ((clientY - rect.top) / rect.height) * canvas.height;
    const w = canvas.width;
    const h = canvas.height;
    const toX = x => w / 2 + (x / 68) * (w / 2 - 14);
    const toY = z => h / 2 + (z / 68) * (h / 2 - 12);

    // Verifica Café do Vale primeiro
    if (Math.hypot(rx - toX(18), ry - toY(12)) <= 10) {
      return { id: 'cafe-1', type: 'Cafeteria Café do Vale', authorName: 'Alex (Comércio)', x: 18, z: 12 };
    }
    let best = null;
    let bestDist = 11;
    for (const o of latestWorldObjects) {
      if (o.tool === 'build_road') continue;
      if (activeFilter && o.authorId !== activeFilter) continue;
      const d = Math.hypot(rx - toX(o.x || 0), ry - toY(o.z || 0));
      if (d < bestDist) {
        bestDist = d;
        best = o;
      }
    }
    if (best) return best;
    const wx = Math.round(((rx - w / 2) / (w / 2 - 14)) * 68);
    const wz = Math.round(((ry - h / 2) / (h / 2 - 12)) * 68);
    return { id: null, type: 'Terreno', authorName: 'Horizonte', x: wx, z: wz };
  }

  function syncAgents3D(state) {
    if (!Array.isArray(state.agents)) return;
    for (const a of state.agents) {
      if (!agentMeshes.has(a.id)) {
        const def = {
          name: a.name,
          role: a.role,
          color: a.color,
          accent: '#f8fafc',
          hat: '#0f172a'
        };
        agentMeshes.set(a.id, createSwarmCharacter(scene, def));
        agentPos.set(a.id, {
          x: a.spawn?.x || 0,
          z: a.spawn?.z || 0,
          tx: a.spawn?.x || 0,
          tz: a.spawn?.z || 0,
          lastLine: ''
        });
      }
      const pos = agentPos.get(a.id);
      const lastPost = (state.posts || []).slice().reverse().find(p => p.fromId === a.id);
      if (lastPost) {
        pos.lastLine = lastPost.text;
        if (lastPost.toolAction) {
          pos.tx = lastPost.toolAction.x + 2.2;
          pos.tz = lastPost.toolAction.z + 2.2;
        }
      }
    }
  }

  async function refresh() {
    try {
      const [feedRes, worldRes] = await Promise.all([
        fetch(`${API}/api/social/feed?limit=120${activeFilter ? '&agent=' + encodeURIComponent(activeFilter) : ''}`, { cache: 'no-store' }),
        fetch(`${API}/api/social/world`, { cache: 'no-store' })
      ]);
      if (!feedRes.ok || !worldRes.ok) return;
      const state = await feedRes.json();
      const worldData = await worldRes.json();
      latestState = state;
      latestWorldObjects = worldData.objects || [];

      worldRenderer.sync(latestWorldObjects);
      syncAgents3D(state);
      renderUI(state);

      // Rádio 24h e notificações ao vivo quando o usuário está explorando o Mundo 3D.
      const posts = state.posts || [];
      if (seenPostIds.size > 0) {
        for (const p of posts.slice(-4)) {
          if (!seenPostIds.has(p.id)) {
            seenPostIds.add(p.id);
            if (currentView === '3d') {
              unreadSocialCount++;
              const tabSocial = document.getElementById('tab-social');
              if (tabSocial) tabSocial.textContent = `🌐 Rede Social MCF (${unreadSocialCount})`;
              if (p.toolAction) {
                notify(`🏗️ ${p.fromName} construiu ${p.toolAction.type} em (${p.toolAction.x}, ${p.toolAction.z})`);
              }
            }
          }
        }
      } else {
        for (const p of posts) seenPostIds.add(p.id);
      }

      if (lastPostCount > 0 && radioEnabled) {
        for (const p of posts.slice(-3)) {
          if (p.hasAudio && !playedPostIds.has(p.id)) {
            playedPostIds.add(p.id);
            playPostAudio(p.id);
          }
        }
      } else {
        for (const p of posts) playedPostIds.add(p.id);
      }
      lastPostCount = posts.length;
    } catch { /* mantém último estado */ }
  }

  function setView(view) {
    currentView = view;
    const overlay = document.getElementById('social-overlay');
    const tabSocial = document.getElementById('tab-social');
    const tab3d = document.getElementById('tab-3d');
    const isSocial = view === 'social';
    if (isSocial) {
      unreadSocialCount = 0;
      if (tabSocial) tabSocial.textContent = '🌐 Rede Social MCF';
    }
    if (overlay) overlay.hidden = !isSocial;
    tabSocial?.classList.toggle('is-active', isSocial);
    tab3d?.classList.toggle('is-active', !isSocial);
  }

  // Liga controles da UI social.
  document.getElementById('tab-social')?.addEventListener('click', () => setView('social'));
  document.getElementById('tab-3d')?.addEventListener('click', () => setView('3d'));

  const radioBtn = document.getElementById('social-radio-btn');
  radioBtn?.addEventListener('click', () => {
    radioEnabled = !radioEnabled;
    if (radioEnabled) ensureAudio();
    radioBtn.textContent = radioEnabled ? '🔊 Rádio 24h: LIGADO' : '🔇 Rádio 24h: desligado';
    radioBtn.classList.toggle('is-on', radioEnabled);
  });

  document.getElementById('social-orchestrate-btn')?.addEventListener('click', async () => {
    if (radioEnabled) ensureAudio();
    await fetch(`${API}/api/social/orchestrate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
    notify('✨ Gemini Orquestrador acionado para orientar a equipe!');
    setTimeout(refresh, 2500);
  });

  document.getElementById('social-tick-btn')?.addEventListener('click', async () => {
    if (radioEnabled) ensureAudio();
    await fetch(`${API}/api/social/tick`, { method: 'POST' }).catch(() => {});
    notify('Novo turno disparado para os agentes!');
    setTimeout(refresh, 1800);
  });

  document.getElementById('social-reset-btn')?.addEventListener('click', async () => {
    if (!window.confirm('Zerar o mapa em branco e iniciar uma nova civilização do zero?')) return;
    await fetch(`${API}/api/social/reset`, { method: 'POST' }).catch(() => {});
    playedPostIds.clear();
    lastPostCount = 0;
    refresh();
    notify('Mapa zerado! Os agentes começarão do zero.');
  });

  document.getElementById('social-reply-cancel')?.addEventListener('click', () => {
    replyTarget = null;
    const banner = document.getElementById('social-reply-banner');
    if (banner) banner.hidden = true;
  });

  const searchInput = document.getElementById('social-search');
  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value || '';
    renderUI(latestState);
  });

  for (const catBtn of document.querySelectorAll('#social-cat-chips button')) {
    catBtn.addEventListener('click', () => {
      categoryFilter = catBtn.getAttribute('data-cat') || '';
      for (const b of document.querySelectorAll('#social-cat-chips button')) {
        b.classList.toggle('is-active', b === catBtn);
      }
      renderUI(latestState);
    });
  }

  const minimapCanvas = document.getElementById('social-minimap');
  const minimapLegend = document.getElementById('social-minimap-legend');
  minimapCanvas?.addEventListener('mousemove', event => {
    const hit = findMinimapObjectAt(minimapCanvas, event.clientX, event.clientY);
    hoveredMinimapObj = hit.id ? hit : null;
    if (minimapLegend) {
      minimapLegend.textContent = hit.id
        ? `📍 ${hit.type}${hit.label ? ' "' + hit.label + '"' : ''} por ${hit.authorName} em (${hit.x}, ${hit.z}) — clique para visitar`
        : `Coordenada (${hit.x}, ${hit.z}) — clique para ir ao 3D`;
    }
    drawMinimap();
  });
  minimapCanvas?.addEventListener('mouseleave', () => {
    hoveredMinimapObj = null;
    if (minimapLegend) minimapLegend.textContent = 'Café do Vale + obras por agente (passe o mouse ou toque)';
    drawMinimap();
  });
  minimapCanvas?.addEventListener('click', event => {
    const hit = findMinimapObjectAt(minimapCanvas, event.clientX, event.clientY);
    setView('3d');
    onFocus3D(hit.x, hit.z);
    if (hit.id) {
      notify(`📍 Visitando ${hit.type} (${hit.authorName}) em (${hit.x}, ${hit.z})`);
    }
  });

  for (const btn of document.querySelectorAll('[data-mention]')) {
    btn.addEventListener('click', () => {
      const input = document.getElementById('social-input');
      if (!input) return;
      const tag = btn.getAttribute('data-mention');
      input.value = (input.value ? input.value.trim() + ' ' : '') + tag + ' ';
      input.focus();
    });
  }

  const form = document.getElementById('social-form');
  form?.addEventListener('submit', async event => {
    event.preventDefault();
    if (radioEnabled) ensureAudio();
    const input = document.getElementById('social-input');
    const text = input?.value.trim() || '';
    if (!text) return;
    input.value = '';
    const parentId = replyTarget?.id || null;
    replyTarget = null;
    const banner = document.getElementById('social-reply-banner');
    if (banner) banner.hidden = true;

    await fetch(`${API}/api/social/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, parentId })
    }).catch(() => {});
    refresh();
    setTimeout(refresh, 4500);
  });

  // Abre direto na Rede Social MCF (com 1 toque para o Mundo 3D).
  setView('social');
  refresh();
  const poll = setInterval(refresh, 3500);

  function update(dt, time) {
    worldRenderer.update(time);
    for (const [id, char] of agentMeshes.entries()) {
      const p = agentPos.get(id);
      if (!p) continue;
      const dx = p.tx - p.x;
      const dz = p.tz - p.z;
      const dist = Math.hypot(dx, dz);
      const walking = dist > 0.4;
      if (walking) {
        const step = Math.min(dist, dt * 3.0);
        p.x += (dx / dist) * step;
        p.z += (dz / dist) * step;
      }
      const heading = walking ? Math.atan2(-dx, -dz) : 0;
      char.update({
        x: p.x, y: 0, z: p.z, heading, walking,
        action: walking ? 'idle' : 'talk',
        time,
        lastLine: p.lastLine
      });
    }
  }

  return {
    update,
    refresh,
    setView,
    dispose: () => clearInterval(poll),
    snapshot: () => latestState
  };
}

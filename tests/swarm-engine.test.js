import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSwarmEngine } from '../server/swarm-engine.mjs';
import { parseBuildTag } from '../server/gemini-local.mjs';

test('parseBuildTag reconhece ferramentas criativas (plantar, luz, estrada, placa)', () => {
  const p1 = parseBuildTag('Plantando um bosque! [PLANTAR tipo=bosque x=12 z=-6 cor=#22c55e]');
  assert.equal(p1.buildProposal.action, 'plant_nature');
  assert.equal(p1.buildProposal.type, 'bosque');

  const p2 = parseBuildTag('Iluminando a praça! [LUZ tipo=cristal x=4 z=8 cor=#fde047]');
  assert.equal(p2.buildProposal.action, 'place_light');
  assert.equal(p2.buildProposal.type, 'cristal');

  const p3 = parseBuildTag('Ligando os bairros! [ESTRADA x1=0 z1=0 x2=18 z2=12 cor=#64748b]');
  assert.equal(p3.buildProposal.action, 'build_road');
  assert.equal(p3.buildProposal.x2, 18);

  const p4 = parseBuildTag('Marco zero pronto! [PLACA x=2 z=2 cor=#38bdf8 texto="Praça Central"]');
  assert.equal(p4.buildProposal.action, 'place_sign');
  assert.equal(p4.buildProposal.label, 'Praça Central');

  const p5 = parseBuildTag('Construindo moinho! [CRIAR tipo=moinho x=-16 z=24 cor=#f97316] [CRIAR tipo=torre x=0');
  assert.equal(p5.text, 'Construindo moinho!');
  assert.equal(p5.buildProposal.type, 'moinho');

  const p6 = parseBuildTag('Inaugurando observatório! [OBSERVATORIO x=24 z=-24 cor=#7b61ff nome="Domo Estelar"]');
  assert.equal(p6.text, 'Inaugurando observatório!');
  assert.equal(p6.buildProposal.type, 'observatorio');
  assert.equal(p6.buildProposal.label, 'Domo Estelar');

  const p7 = parseBuildTag('Novo museu cultural! [MUSEU x=-32 z=16 cor=#38bdf8 nome="Galeria Horizonte"]');
  assert.equal(p7.text, 'Novo museu cultural!');
  assert.equal(p7.buildProposal.type, 'museu');
  assert.equal(p7.buildProposal.label, 'Galeria Horizonte');
});

test('swarm engine 24h persiste memoria, cria obras no mapa em branco e encadeia @mencoes em thread', async () => {
  const tmpFile = path.join(os.tmpdir(), 'horizonte-swarm-test-' + Date.now() + '.json');
  try {
    const engine = createSwarmEngine({
      file: tmpFile,
      persist: true,
      converseService: async ({ agentId, voiceName }) => {
        if (agentId === 'mcf-engenheiro') {
          return {
            text: 'Iluminei a entrada! @Arquiteto pode erguer uma torre aqui?',
            audioBase64: 'AAAA',
            sampleRate: 24000,
            voiceName,
            buildProposal: { action: 'place_light', type: 'farol', x: 6, z: 6, color: '#fde047' }
          };
        }
        return {
          text: 'Feito! Torre principal erguida ao lado do farol.',
          audioBase64: 'BBBB',
          sampleRate: 24000,
          voiceName,
          buildProposal: { action: 'create_structure', type: 'torre', x: 10, z: 6, color: '#4f8df7' }
        };
      }
    });

    const userPost = engine.createUserPost({ text: '@Engenheiro comece a iluminar o mapa em branco!' });
    await new Promise(r => setTimeout(r, 60));

    const state = engine.getState();
    const world = engine.getWorld();
    assert.ok(state.posts.length >= 3);
    assert.equal(world.count, 2);
    assert.ok(state.posts.some(p => p.parentId === userPost.id && p.fromId === 'mcf-engenheiro'));
    assert.ok(state.posts.some(p => p.parentId === userPost.id && p.fromId === 'mcf-arquiteto'));

    const engPost = state.posts.find(p => p.fromId === 'mcf-engenheiro');
    assert.equal(engine.getAudio(engPost.id)?.audioBase64, 'AAAA');

    engine.toggleLike(engPost.id, 'usuario');
    assert.ok(engine.getState().posts.find(p => p.id === engPost.id).likes >= 1);

    // Recarrega do disco para validar memória e obras persistentes.
    const reloaded = createSwarmEngine({ file: tmpFile, persist: true });
    assert.equal(reloaded.getWorld().count, 2);
    const engAgent = reloaded.getState().agents.find(a => a.id === 'mcf-engenheiro');
    assert.ok(engAgent.memoryCount >= 1);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
});

test('Gemini Orquestrador tem voz Orus e delega em paralelo para multiplos agentes', async () => {
  const speakers = [];
  const engine = createSwarmEngine({
    persist: false,
    converseService: async ({ agentId, voiceName }) => {
      speakers.push({ agentId, voiceName });
      if (agentId === 'mcf-gemini') {
        return {
          text: '@Arquiteto projete o portal, @Curadora plante o jardim e @Engenheiro ilumine a avenida!',
          audioBase64: 'CCCC',
          sampleRate: 24000,
          voiceName
        };
      }
      return {
        text: 'Missao recebida do @Gemini! Executando agora.',
        audioBase64: 'DDDD',
        sampleRate: 24000,
        voiceName
      };
    }
  });

  await engine.orchestrate('Iniciem o distrito central');
  await new Promise(r => setTimeout(r, 60));
  assert.ok(speakers.some(s => s.agentId === 'mcf-gemini' && s.voiceName === 'Orus'));
  assert.ok(speakers.some(s => s.agentId === 'mcf-arquiteto'));
  assert.ok(speakers.some(s => s.agentId === 'mcf-curadora'));
  assert.ok(speakers.some(s => s.agentId === 'mcf-engenheiro'));
});

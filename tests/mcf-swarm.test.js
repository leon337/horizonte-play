import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { MCF_AGENTS, createSwarmRuntime, extractMentions } from '../src/mcf-swarm.js';
import { createHandler, parseBuildTag } from '../server/gemini-local.mjs';

test('rede MCF possui pelo menos 6 agentes distintos com vozes unicas', () => {
  assert.ok(MCF_AGENTS.length >= 6);
  const ids = new Set(MCF_AGENTS.map(a => a.id));
  const voices = new Set(MCF_AGENTS.map(a => a.voice));
  assert.equal(ids.size, MCF_AGENTS.length);
  assert.equal(voices.size, MCF_AGENTS.length);
});

test('parseBuildTag extrai estrutura 3D com cor livre e limpa texto', () => {
  const parsed = parseBuildTag('Vamos erguer uma torre azul aqui! [CRIAR tipo=torre x=14 z=-8 cor=#4f8df7]');
  assert.equal(parsed.text, 'Vamos erguer uma torre azul aqui!');
  assert.deepEqual(parsed.buildProposal, {
    action: 'create_structure',
    type: 'torre',
    x: 14,
    z: -8,
    color: '#4f8df7'
  });
});

test('swarm runtime suporta conversa direta do usuario e construcao em paralelo', async () => {
  const structures = [];
  const runtime = createSwarmRuntime({
    converseFn: async ({ agentName, recipientName }) => ({
      text: `${agentName} colaborando com ${recipientName}.`,
      buildProposal: { action: 'create_structure', type: 'torre', x: 16, z: 12, color: '#ff00aa' },
      mode: 'gemini-2.5-native-audio'
    }),
    createStructureFn: spec => {
      structures.push(spec);
      return true;
    }
  });

  runtime.sendUserMessage('Criem uma torre juntos!', 'all');
  await new Promise(r => setTimeout(r, 30));
  const snap = runtime.snapshot();
  assert.equal(snap.agentCount, 6);
  assert.ok(snap.builtCount >= 1);
  assert.ok(snap.messages.some(m => m.fromName === 'Você'));
  assert.ok(snap.messages.some(m => m.mode === 'gemini-2.5-native-audio'));
  assert.equal(structures[0].type, 'torre');
});

test('extractMentions e marcacao encadeada entre usuario, engenheiro e arquiteto', async () => {
  const found = extractMentions('@Engenheiro veja isso com @Arquiteto!');
  assert.deepEqual(found.map(a => a.id), ['mcf-engenheiro', 'mcf-arquiteto']);

  const speakers = [];
  const runtime = createSwarmRuntime({
    converseFn: async ({ agentId }) => {
      speakers.push(agentId);
      if (agentId === 'mcf-engenheiro') {
        return { text: 'Vou alinhar com @Arquiteto agora mesmo!', mode: 'gemini-2.5-native-audio' };
      }
      return { text: 'Recebido! Ja estou desenhando a estrutura.', mode: 'gemini-2.5-native-audio' };
    }
  });

  runtime.sendUserMessage('@Engenheiro comece o projeto!', 'all');
  await new Promise(r => setTimeout(r, 40));
  assert.ok(speakers.includes('mcf-engenheiro'));
  assert.ok(speakers.includes('mcf-arquiteto'));
});

test('endpoint /api/agents/converse usa 2.5 native audio com voz por agente', async () => {
  const server = http.createServer(createHandler({
    key: 'AIzaTestKey12345678901234567890',
    liveGenerator: async ({ voiceName }) => ({
      text: 'Proponho um mirante perto da praza! [BLOCO x=18 z=6 cor=0]',
      audioBase64: 'AAAA',
      sampleRate: 24000,
      voiceName
    })
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/agents/converse`, {
      method: 'POST',
      headers: {
        Origin: 'http://127.0.0.1:5173',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        agentId: 'mcf-arquiteto',
        agentName: 'Arquiteto',
        agentRole: 'Planejamento',
        recipientId: 'mcf-construtora',
        recipientName: 'Construtora',
        topic: 'mirante',
        canBuild: true,
        voiceName: 'Charon',
        withAudio: true
      })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.model, 'gemini-2.5-flash-native-audio-latest');
    assert.equal(body.voiceName, 'Charon');
    assert.equal(body.audioBase64, 'AAAA');
    assert.equal(body.text, 'Proponho um mirante perto da praza!');
    assert.deepEqual(body.buildProposal, { action: 'place_block', x: 18, z: 6, color: 0 });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

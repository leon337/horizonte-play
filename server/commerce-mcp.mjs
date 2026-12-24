// Horizonte Commerce: UM servidor central MCP + API HTTP para o jogo.
// Somente 127.0.0.1, sem pagamentos reais ou acesso remoto.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as z from 'zod/v4';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createCommerce, COMMERCE_PORT } from './commerce-domain.mjs';
import { createAgentMemory } from './agent-memory.mjs';
import { createAttendantService } from './commerce-attendant.mjs';
import { createSwarmEngine } from './swarm-engine.mjs';

export const ALLOWED_ORIGINS = new Set([
  'http://127.0.0.1:5173', 'http://localhost:5173',
  'http://127.0.0.1:5174', 'http://localhost:5174'
]);
const VALID_HOSTS = new Set(['127.0.0.1:4180', 'localhost:4180']);
function sendJson(res, code, data, origin = null) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {})
  });
  res.end(JSON.stringify(data));
}
function readJson(req, maxBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let text = '', size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        const e = new Error('Requisição muito grande.'); e.status = 413;
        reject(e);
        req.destroy();
        return;
      }
      text += chunk.toString('utf8');
    });
    req.on('end', () => {
      try { resolve(text ? JSON.parse(text) : {}); }
      catch { const e = new Error('JSON inválido.'); e.status = 400; reject(e); }
    });
    req.on('error', reject);
  });
}
function toolResult(callback) {
  return async input => {
    try {
      const result = callback(input);
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (error) {
      return { isError: true, content: [{ type: 'text',
        text: error?.message || 'Operação recusada' }] };
    }
  };
}
export function createCommerceMcpServer(store) {
  const mcp = new McpServer({ name: 'horizonte-commerce', version: '1.0.0' });
  mcp.registerTool('listar_estabelecimentos', {
    description: 'Lista cafeterias do mundo Horizonte e o saldo fictício da carteira do jogador.',
    inputSchema: {},
    annotations: { readOnlyHint: true }
  }, toolResult(() => store.snapshot()));

  mcp.registerTool('consultar_estoque', {
    description: 'Consulta produtos, preços em moedas virtuais e estoque de uma cafeteria.',
    inputSchema: { estabelecimento_id: z.string().max(30) },
    annotations: { readOnlyHint: true }
  }, toolResult(({ estabelecimento_id }) => store.inventory(estabelecimento_id)));

  mcp.registerTool('criar_cafeteria', {
    description: 'Cria cafeteria no mundo local. Exige confirmação explícita antes de modificar o mundo.',
    inputSchema: {
      nome: z.string().min(3).max(35), x: z.number(), z: z.number(),
      confirmar: z.boolean()
    },
    annotations: { destructiveHint: false }
  }, toolResult(({ nome, x, z, confirmar }) => {
    if (!confirmar) throw new Error('Solicite confirmação do usuário antes de criar.');
    return store.createCafe({ name: nome, x, z });
  }));

  mcp.registerTool('registrar_pedido', {
    description: 'Registra venda fictícia com estoque e saldo. O cliente padrão é o jogador.',
    inputSchema: {
      estabelecimento_id: z.string().max(30),
      produto: z.enum(['cafe', 'pao_queijo', 'suco']),
      quantidade: z.number().int().min(1).max(20),
      cliente: z.enum(['jogador', 'nina']).default('jogador'),
      confirmar: z.boolean()
    }
  }, toolResult(({ estabelecimento_id, produto, quantidade, cliente, confirmar }) => {
    if (!confirmar) throw new Error('Solicite confirmação do pedido fictício.');
    return store.order({ shopId: estabelecimento_id, sku: produto,
      quantity: quantidade, customer: cliente });
  }));

  mcp.registerTool('repor_estoque', {
    description: 'Reposição simulada sem dinheiro real. Exige confirmação explícita.',
    inputSchema: {
      estabelecimento_id: z.string().max(30),
      produto: z.enum(['cafe', 'pao_queijo', 'suco']),
      quantidade: z.number().int().min(1).max(25),
      confirmar: z.boolean()
    }
  }, toolResult(({ estabelecimento_id, produto, quantidade, confirmar }) => {
    if (!confirmar) throw new Error('Solicite confirmação para repor estoque.');
    return store.restock({ shopId: estabelecimento_id, sku: produto, quantity: quantidade });
  }));

  mcp.registerTool('consultar_caixa', {
    description: 'Consulta número de vendas, receita, saldo e último pedido virtual.',
    inputSchema: { estabelecimento_id: z.string().max(30) },
    annotations: { readOnlyHint: true }
  }, toolResult(({ estabelecimento_id }) => store.cash(estabelecimento_id)));
  return mcp;
}

// O atendente chama ferramentas reais do MCP, no mesmo processo e com transporte
// em memória. Assim nenhuma loja precisa de servidor MCP próprio.
async function invokeCommerceTool(store, name, args) {
  const server = createCommerceMcpServer(store);
  const client = new Client({ name: 'horizonte-attendant', version: '1.0.0' },
    { capabilities: {} });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) {
      const msg = result.content?.find(part => part.type === 'text')?.text || 'Pedido recusado.';
      const error = new Error(msg);
      error.status = /Estoque insuficiente|moedas virtuais suficientes/.test(msg) ? 409 : 400;
      throw error;
    }
    return JSON.parse(result.content.find(part => part.type === 'text').text);
  } finally {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  }
}
async function generateAgentDialogue(payload) {
  const res=await fetch('http://127.0.0.1:4174/api/agents/generate',{
    method:'POST',
    headers:{ Origin:'http://127.0.0.1:5173',
      'Content-Type':'application/json' },
    body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)
  });
  if(!res.ok)throw Object.assign(new Error('Diálogo Gemini indisponível.'),
    {status:res.status===429?429:502});
  return res.json();
}
async function converseWithGeminiLive(payload) {
  const res=await fetch('http://127.0.0.1:4174/api/agents/converse',{
    method:'POST',
    headers:{ Origin:'http://127.0.0.1:5173',
      'Content-Type':'application/json' },
    body:JSON.stringify(payload),signal:AbortSignal.timeout(18000)
  });
  if(!res.ok)throw Object.assign(new Error('Gemini 3.8 Live indisponível.'),
    {status:res.status===429?429:502});
  return res.json();
}
async function interpretWithGemini(message) {
  const response = await fetch('http://127.0.0.1:4174/api/attendant/parse', {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Gemini indisponível');
  return response.json();
}
const SWARM_HISTORY_FILE = path.join(process.env.LOCALAPPDATA ||
  path.join(os.homedir(), '.horizonte-play'), 'HorizontePlay', 'swarm-history-v1.json');

function createSwarmHistory(file = SWARM_HISTORY_FILE) {
  let entries = [];
  if (fs.existsSync(file)) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(raw?.entries)) entries = raw.entries.slice(-500);
    } catch { /* inicia limpo */ }
  }
  function append(item) {
    const entry = {
      id: item.id || ('hist-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)),
      fromId: String(item.fromId || '').slice(0, 40),
      fromName: String(item.fromName || '').slice(0, 40),
      toId: String(item.toId || '').slice(0, 40),
      toName: String(item.toName || '').slice(0, 40),
      text: String(item.text || '').slice(0, 260),
      voiceName: String(item.voiceName || '').slice(0, 24),
      model: String(item.model || '').slice(0, 60),
      mentions: Array.isArray(item.mentions) ? item.mentions.slice(0, 8) : [],
      buildProposal: item.buildProposal || null,
      when: item.when || new Date().toISOString()
    };
    entries.push(entry);
    if (entries.length > 500) entries = entries.slice(-500);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ version: 1, entries }, null, 2), { mode: 0o600 });
    } catch { /* segue em memória */ }
    return entry;
  }
  return {
    append,
    list: (limit = 200, agentFilter = '') => {
      const filtered = agentFilter
        ? entries.filter(e => e.fromId === agentFilter || e.toId === agentFilter ||
            (Array.isArray(e.mentions) && e.mentions.includes(agentFilter)))
        : entries;
      return filtered.slice(-Math.max(1, Math.min(500, limit)));
    }
  };
}

export function createCommerceHandler(store, {
  allowedHosts = VALID_HOSTS, interpreter = interpretWithGemini,
  memory = createAgentMemory(), dialogueService = generateAgentDialogue,
  liveConverseService = converseWithGeminiLive,
  swarmHistory = createSwarmHistory(),
  swarmEngine = null
} = {}) {
  const engine = swarmEngine || createSwarmEngine({
    persist: false,
    converseService: liveConverseService
  });
  const attendant = createAttendantService(
    (name, args) => invokeCommerceTool(store, name, args), { interpreter });
  return async function handle(req, res) {
    const origin = req.headers.origin || '';
    const allowed = ALLOWED_ORIGINS.has(origin) ? origin : null;
    if (!allowedHosts.has(req.headers.host || '')) {
      return sendJson(res, 403, { error: 'Host não permitido.' });
    }
    const url = new URL(req.url || '/', 'http://127.0.0.1:4180');
    if (url.pathname === '/health' && req.method === 'GET') {
      return sendJson(res, 200, { online: true, service: 'horizonte-commerce',
        mcp: '/mcp', virtualOnly: true, shops: store.list().length }, allowed);
    }
    if (origin && !allowed) return sendJson(res, 403, { error: 'Origem não autorizada.' });
    if (url.pathname === '/mcp') {
      if (req.method !== 'POST') {
        return sendJson(res, 405, { error: 'Use POST para MCP Streamable HTTP.' }, allowed);
      }
      let transport, server;
      try {
        const body = await readJson(req, 256 * 1024);
        server = createCommerceMcpServer(store);
        transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
      } catch (error) {
        if (!res.headersSent) sendJson(res, error.status || 500,
          { error: 'Falha no protocolo MCP.' }, allowed);
      } finally {
        // O transporte é sem sessão e é criado por requisição.
        if (transport) await transport.close().catch(() => {});
        if (server) await server.close().catch(() => {});
      }
      return;
    }
    if (!url.pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'Não encontrado.' }, allowed);
    }
    // Somente o frontend local autorizado pode modificar o mundo pelo REST.
    if (!allowed) return sendJson(res, 403, { error: 'Origem do jogo obrigatória.' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': allowed, 'Vary': 'Origin',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '300'
      });
      return res.end();
    }
    try {
      if (url.pathname === '/api/state' && req.method === 'GET')
        return sendJson(res, 200, store.snapshot(), allowed);
      if (url.pathname === '/api/shops' && req.method === 'POST')
        return sendJson(res, 201, store.createCafe(await readJson(req)), allowed);
      const aiRoute = url.pathname.match(
        /^\/api\/shops\/([a-z0-9-]+)\/attendant\/(chat|confirm)$/);
      if (aiRoute && req.method === 'POST') {
        const [, shopId, action] = aiRoute;
        const body = await readJson(req, 4096);
        const result = action === 'chat'
          ? await attendant.chat({ ...body, shopId })
          : await attendant.confirm({ ...body, shopId });
        return sendJson(res, action === 'chat' ? 200 : 201, result, allowed);
      }

      if(url.pathname==='/api/agents/memory' && req.method==='GET'){
        const shopId=url.searchParams.get('shopId')||'';
        if(shopId && !/^cafe-\d{1,8}$/.test(shopId))
          return sendJson(res,400,{error:'Cafeteria inválida.'},allowed);
        return sendJson(res,200,memory.summary(shopId),allowed);
      }
      if(url.pathname==='/api/agents/memory/completed'&&req.method==='POST'){
        const body=await readJson(req,2048);
        store.get(body.shopId);
        return sendJson(res,200,memory.recordCompletedTask(body),allowed);
      }
      if(url.pathname==='/api/agents/dialogue'&&req.method==='POST'){
        const body=await readJson(req,4096);
        const {agentId,recipient,kind,taskId,fallback,context}=body;
        const valid=id=>typeof id==='string' &&
          /^(nina|alex:cafe-\d{1,8})$/.test(id);
        if(!valid(agentId)||!valid(recipient)||
            (agentId==='nina')===(recipient==='nina') ||
            !['inventory_request','inventory_report','demo_request','demo_accept']
              .includes(kind) ||
            typeof taskId!=='string'||!/^task-[a-z0-9-]{1,45}$/.test(taskId)||
            typeof fallback!=='string'||!fallback||fallback.length>180||
            typeof context!=='string'||context.length>450)
          return sendJson(res,400,{error:'Diálogo não autorizado.'},allowed);
        const shopId=(agentId==='nina'?recipient:agentId).slice(5);
        store.get(shopId);
        const old=memory.recall(agentId,6).map(item=>item.text);
        const reply=await dialogueService({agentId,recipient,kind,fallback,
          context,memory:old});
        if(!reply || typeof reply.text!=='string' || !reply.text.trim() ||
            reply.text.length>180)
          return sendJson(res,502,{error:'Fala inválida da IA.'},allowed);
        memory.append(agentId,{kind:'dialogue',
          id:'speech:'+taskId+':'+kind,
          text:reply.text,partner:recipient});
        return sendJson(res,200,{text:reply.text,mode:'gemini',
          memorySaved:true},allowed);
      }
      if(url.pathname==='/api/agents/converse'&&req.method==='POST'){
        const body=await readJson(req,4096);
        const validId=id=>typeof id==='string'&&/^[a-z0-9:_-]{2,40}$/i.test(id);
        if(!validId(body.agentId)||!validId(body.recipientId)||
           body.agentId===body.recipientId)
          return sendJson(res,400,{error:'Agentes inválidos.'},allowed);
        const old=memory.recall(body.agentId,6).map(item=>item.text);
        const reply=await liveConverseService({
          agentId:body.agentId,
          agentName:String(body.agentName||body.agentId).slice(0,40),
          agentRole:String(body.agentRole||'Agente MCF').slice(0,80),
          recipientId:body.recipientId,
          recipientName:String(body.recipientName||body.recipientId).slice(0,40),
          topic:String(body.topic||'colaboração no mundo 3D').slice(0,140),
          context:String(body.context||'').slice(0,500),
          memory:old,
          canBuild:Boolean(body.canBuild),
          voiceName:typeof body.voiceName==='string'?body.voiceName:'Kore',
          withAudio:body.withAudio!==false
        });
        if(!reply||typeof reply.text!=='string'||!reply.text.trim())
          return sendJson(res,502,{error:'Fala inválida do Gemini Native Audio.'},allowed);
        memory.append(body.agentId,{
          kind:'swarm',
          id:'swarm-'+Date.now().toString(36),
          text:reply.text.slice(0,220),
          partner:body.recipientId
        });
        swarmHistory.append({
          fromId:body.agentId,
          fromName:String(body.agentName||body.agentId).slice(0,40),
          toId:body.recipientId,
          toName:String(body.recipientName||body.recipientId).slice(0,40),
          text:reply.text.slice(0,220),
          voiceName:reply.voiceName||body.voiceName||'Kore',
          model:reply.model||'gemini-2.5-flash-native-audio-latest',
          mentions:Array.isArray(body.mentions)?body.mentions:[],
          buildProposal:reply.buildProposal||null
        });
        return sendJson(res,200,{
          text:reply.text.slice(0,220),
          audioBase64:reply.audioBase64||null,
          sampleRate:reply.sampleRate||24000,
          voiceName:reply.voiceName||body.voiceName||'Kore',
          buildProposal:reply.buildProposal||null,
          mode:reply.mode||'gemini-2.5-native-audio',
          model:reply.model||'gemini-2.5-flash-native-audio-latest',
          memorySaved:true
        },allowed);
      }
      if(url.pathname==='/api/agents/history'&&req.method==='GET'){
        const limit=Number.parseInt(url.searchParams.get('limit')||'200',10)||200;
        const agent=url.searchParams.get('agent')||'';
        return sendJson(res,200,{entries:swarmHistory.list(limit,agent)},allowed);
      }
      if(url.pathname==='/api/agents/history'&&req.method==='POST'){
        const body=await readJson(req,2048);
        if(!body||typeof body.text!=='string'||!body.text.trim())
          return sendJson(res,400,{error:'Mensagem inválida.'},allowed);
        const saved=swarmHistory.append(body);
        return sendJson(res,201,{entry:saved},allowed);
      }
      if(url.pathname==='/api/social/feed'&&req.method==='GET'){
        const limit=Number.parseInt(url.searchParams.get('limit')||'120',10)||120;
        const agent=url.searchParams.get('agent')||'';
        return sendJson(res,200,engine.getState({limit,agent}),allowed);
      }
      if(url.pathname==='/api/social/post'&&req.method==='POST'){
        const body=await readJson(req,2048);
        const post=engine.createUserPost(body||{});
        return sendJson(res,201,{post},allowed);
      }
      if(url.pathname==='/api/social/like'&&req.method==='POST'){
        const body=await readJson(req,512);
        const post=engine.toggleLike(body?.postId,body?.actorId||'usuario');
        return sendJson(res,200,{post},allowed);
      }
      if(url.pathname==='/api/social/tick'&&req.method==='POST'){
        engine.tick();
        return sendJson(res,200,{ok:true},allowed);
      }
      if(url.pathname==='/api/social/orchestrate'&&req.method==='POST'){
        const body=await readJson(req,1024).catch(()=>({}));
        engine.orchestrate(typeof body?.directive==='string'?body.directive:'')?.catch(()=>{});
        return sendJson(res,200,{ok:true,orchestrator:'mcf-gemini'},allowed);
      }
      if(url.pathname==='/api/social/reset'&&req.method==='POST'){
        return sendJson(res,200,engine.resetBlankWorld(),allowed);
      }
      if(url.pathname==='/api/social/world'&&req.method==='GET'){
        return sendJson(res,200,engine.getWorld(),allowed);
      }
      const audioMatch=url.pathname.match(/^\/api\/social\/audio\/([a-z0-9-]+)$/i);
      if(audioMatch&&req.method==='GET'){
        const audio=engine.getAudio(audioMatch[1]);
        if(!audio)return sendJson(res,404,{error:'Áudio expirado ou indisponível.'},allowed);
        return sendJson(res,200,audio,allowed);
      }
      // Gateway multiagente somente leitura, executado por ferramenta MCP real.
      // Não expõe criação, compras ou reposição para agentes autônomos.
      const networkRoute = url.pathname.match(
        /^\/api\/shops\/([a-z0-9-]+)\/agents\/stock$/);
      if (networkRoute && req.method === 'GET') {
        const result = await invokeCommerceTool(store, 'consultar_estoque',
          { estabelecimento_id: networkRoute[1] });
        return sendJson(res, 200, result, allowed);
      }
      const match = url.pathname.match(/^\/api\/shops\/([a-z0-9-]+)\/(inventory|orders|restock|cash)$/);
      if (match) {
        const [, id, resource] = match;
        if (resource === 'inventory' && req.method === 'GET')
          return sendJson(res, 200, store.inventory(id), allowed);
        if (resource === 'cash' && req.method === 'GET')
          return sendJson(res, 200, store.cash(id), allowed);
        if (resource === 'orders' && req.method === 'POST')
          return sendJson(res, 201, store.order({ ...(await readJson(req)), shopId: id }), allowed);
        if (resource === 'restock' && req.method === 'POST')
          return sendJson(res, 200, store.restock({ ...(await readJson(req)), shopId: id }), allowed);
      }
      return sendJson(res, 404, { error: 'Operação inexistente.' }, allowed);
    } catch (error) {
      return sendJson(res, error.status || 500,
        { error: error.status ? error.message : 'Falha no armazenamento local.' }, allowed);
    }
  };
}
export function startCommerceServer(store = createCommerce(), port = COMMERCE_PORT) {
  const swarmEngine = createSwarmEngine({
    persist: true,
    converseService: converseWithGeminiLive,
    tickMs: 14000,
    maxParallel: 2
  });
  swarmEngine.start();
  const server = http.createServer(createCommerceHandler(store, { swarmEngine }));
  server.listen(port, '127.0.0.1', () =>
    console.log('HORIZONTE_COMMERCE_READY http://127.0.0.1:' + port +
      ' MCP=/mcp swarm24h=on data=local'));
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startCommerceServer();
}

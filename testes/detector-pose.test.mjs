// O detector de pose com um processo separado de mentira: carga, um quadro por vez, falha e travamento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DetectorPose } from '../js/motor/detector-pose.js';

const passar = () => new Promise((r) => setTimeout(r, 0));
globalThis.createImageBitmap = async () => ({ close() {} });
console.warn = () => {};

function montar({ responde = true, falha = false } = {}) {
  const enviadas = [];
  const lidas = [];
  const w = {
    enviadas,
    terminado: false,
    terminate() { this.terminado = true; },
    postMessage(m) {
      enviadas.push(m);
      if (m.tipo === 'iniciar') queueMicrotask(() => this.onmessage({ data: falha ? { tipo: 'erro', mensagem: 'x' } : { tipo: 'pronto', delegate: 'GPU' } }));
      if (m.tipo === 'quadro' && responde) this.responder = () => this.onmessage({ data: { tipo: 'resultado', carimbo: m.carimbo, poses: [], ms: 5 } });
    },
  };
  const local = { opcoes: [], setOptions: async (o) => local.opcoes.push(o), detectForVideo: (v, c, f) => f({ landmarks: [[{ x: 1, y: 2 }]] }) };
  const d = new DetectorPose({
    numPoses: 2, aoLer: (r) => lidas.push(r),
    criarTrabalhador: () => w,
    criarLocal: async () => ({ detector: local, delegate: 'CPU' }),
  });
  return { d, w, lidas, enviadas, local, quadros: () => enviadas.filter((m) => m.tipo === 'quadro').length };
}

test('manda um quadro por vez; o mais novo dos que esperam vai logo em seguida', async () => {
  const m = montar();
  await m.d.iniciar();
  assert.equal(m.d.separado, true);
  m.d.ler({}, 1);
  m.d.ler({}, 2);
  m.d.ler({}, 3);
  await passar();
  assert.equal(m.quadros(), 1);
  m.w.responder();
  await passar();
  assert.equal(m.quadros(), 2);
  m.w.responder();
  await passar();
  assert.equal(m.quadros(), 2);
  assert.deepEqual(m.lidas.map((r) => r.carimbo), [1, 3]);
});

test('o número de pessoas muda no processo separado, também durante a carga', async () => {
  const m = montar();
  const carga = m.d.iniciar();
  await m.d.definirPoses(1);
  await carga;
  assert.deepEqual(m.enviadas.at(-1), { tipo: 'poses', n: 1 });
});

test('processo separado que não carrega: detecta aqui mesmo', async () => {
  const m = montar({ falha: true });
  await m.d.iniciar();
  assert.equal(m.d.separado, false);
  assert.equal(m.w.terminado, true);
  m.d.ler({}, 7);
  assert.deepEqual(m.lidas[0].poses, [[{ x: 1, y: 2, visibility: 1 }]]);
});

test('processo separado que trava: volta para cá; aba escondida não conta como travamento', async () => {
  const m = montar({ responde: false });
  await m.d.iniciar();
  const agora = performance.now;
  let t = 0;
  performance.now = () => t;
  try {
    m.d.ler({}, 1);
    await passar();
    t += 3600000; // uma hora com a aba escondida: nenhum quadro
    m.d.ler({}, 2);
    assert.equal(m.d.separado, true);
    for (let i = 0; i < 300 && m.d.separado; i++) {
      t += 33;
      m.d.ler({}, 3 + i);
    }
    assert.equal(m.d.separado, false);
    await m.d.troca;
    m.d.ler({}, 999);
    assert.equal(m.lidas.length, 1);
  } finally {
    performance.now = agora;
  }
});

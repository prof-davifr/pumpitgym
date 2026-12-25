// Câmera que cai no meio do treino, com um navegador de mentira (sem câmera e sem MediaPipe).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const alvo = () => {
  const ouvintes = {};
  return {
    addEventListener: (nome, fn) => (ouvintes[nome] ??= []).push(fn),
    disparar: (nome) => (ouvintes[nome] || []).forEach((fn) => fn({})),
  };
};
const dispositivos = alvo();
const video = { videoWidth: 640, videoHeight: 360, readyState: 4, play: async () => {}, requestVideoFrameCallback: (fn) => (video.proximo = fn) };
globalThis.document = { getElementById: () => video };
globalThis.window = alvo();
Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: dispositivos }, configurable: true });

const { Entrada } = await import('../js/motor/entrada.js');
const { CameraPose } = await import('../js/motor/camera-pose.js');
const { Sessao } = await import('../js/treino/sessao.js');
const { testeDe30s } = await import('../js/treino/plano.js');
const { PERFIS_PADRAO } = await import('../js/treino/perfis.js');
const { ANIMACOES, paraCamera } = await import('../js/motor/poses.js');

const converter = (x, y) => ({ x, y });
const DT = 1 / 30;

function novaTrilha() {
  const t = { ...alvo(), readyState: 'live' };
  t.cair = () => {
    t.readyState = 'ended';
    t.disparar('ended');
  };
  return t;
}
function ligarCamera() {
  const trilha = novaTrilha();
  dispositivos.getUserMedia = async () => ({ getVideoTracks: () => [trilha] });
  return trilha;
}

test('câmera sem quadros por mais de 1 s: ninguém presente e as calorias param', () => {
  const e = new Entrada(alvo());
  e.definirJogadores(1);
  e.camera.estado = 'pronta';
  let t = 0;
  const quadro = (corpo) => {
    if (corpo) e.camera.fila.push({ tempo: t, poses: [paraCamera(corpo)] });
    e.atualizar(t, converter);
    t += DT;
  };
  for (let i = 0; i < 60; i++) quadro(ANIMACOES.parado(0));
  for (let i = 0; i < 30; i++) quadro(ANIMACOES.cadeirinha(0.5));
  assert.equal(e.j[0].presente, true);
  assert.equal(e.j[0].segurando.cadeirinha, true);
  for (let i = 0; i < 15; i++) quadro(null);
  assert.equal(e.j[0].presente, true, 'uma falha curta não conta como ausência');
  for (let i = 0; i < 30; i++) quadro(null);
  assert.equal(e.j[0].presente, false);
  assert.ok(!e.j[0].segurando.cadeirinha);
  assert.equal(e.j[0].medidas, null);
  assert.equal(e.j[0].cursor.ativo, false);

  const s = new Sessao(testeDe30s([PERFIS_PADRAO[1]]), [PERFIS_PADRAO[1]]);
  for (let i = 0; i < 300; i++) s.atualizar(DT, e.j);
  assert.equal(s.jogadores[0].kcal, 0);

  // a câmera volta: a pessoa aparece sem calibrar de novo
  for (let i = 0; i < 5; i++) quadro(ANIMACOES.parado(0));
  assert.equal(e.j[0].presente, true);
  assert.equal(e.j[0].calibrado, true);
});

test('cabo da câmera solto: o estado vira erro, e a câmera religada volta sozinha', async () => {
  const cam = new CameraPose();
  cam.carga = Promise.resolve(); // o detector já carregou
  const primeira = ligarCamera();
  await cam.iniciar();
  assert.equal(cam.estado, 'pronta');
  primeira.cair();
  assert.equal(cam.estado, 'erro');
  assert.equal(cam.erro, 'CÂMERA NÃO ENCONTRADA');

  ligarCamera();
  dispositivos.disparar('devicechange');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(cam.estado, 'pronta');
  primeira.disparar('ended'); // aviso atrasado da trilha antiga
  assert.equal(cam.estado, 'pronta');
});

test('aparelho virado: a proporção da imagem acompanha o vídeo', async () => {
  const cam = new CameraPose();
  cam.carga = Promise.resolve();
  ligarCamera();
  await cam.iniciar();
  video.videoWidth = 360;
  video.videoHeight = 640;
  video.onresize();
  assert.equal(cam.aspecto, 360 / 640);
  video.videoWidth = 640;
  video.videoHeight = 360;
});

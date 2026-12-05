import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Controles, BOTAO } from '../js/motor/controles.js';

// Controle falso no formato do navigator.getGamepads().
function pad(index, { botoes = [], eixos = [0, 0, 0, 0], ligado = true } = {}) {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: botoes.includes(i), value: botoes.includes(i) ? 1 : 0 }));
  return { index, connected: ligado, buttons, axes: eixos };
}

function montar() {
  let lista = [];
  const c = new Controles(() => lista);
  return { c, definir: (l) => (lista = l) };
}

test('aperto vale só no primeiro quadro; segurar continua valendo', () => {
  const { c, definir } = montar();
  definir([pad(0, { botoes: [BOTAO.a] })]);
  c.atualizar();
  assert.equal(c.apertou(c.todos(), 'a'), true);
  assert.equal(c.segura(c.todos(), 'a'), true);
  assert.equal(c.usado, true);
  c.atualizar();
  assert.equal(c.apertou(c.todos(), 'a'), false);
  assert.equal(c.segura(c.todos(), 'a'), true);
  assert.equal(c.usado, false);
  assert.equal(c.ativo(c.todos()), true);
  definir([pad(0, { eixos: [0.1, -0.2] })]);
  c.atualizar();
  assert.equal(c.ativo(c.todos()), false, 'analógico quase parado não conta');
});

test('direcional e analógico esquerdo dão a mesma direção', () => {
  const { c, definir } = montar();
  definir([pad(0, { eixos: [-0.9, 0.1] })]);
  c.atualizar();
  assert.equal(c.horizontal(c.todos()), -1);
  definir([pad(0, { botoes: [BOTAO.dir] })]);
  c.atualizar();
  assert.equal(c.horizontal(c.todos()), 1);
  definir([pad(0, { eixos: [0.2, 0.8] })]);
  c.atualizar();
  assert.equal(c.segura(c.todos(), 'baixo'), true);
  assert.equal(c.horizontal(c.todos()), 0);
});

test('dois jogadores: o primeiro controle é do jogador 1, o segundo do jogador 2', () => {
  const { c, definir } = montar();
  // o navegador pode dar índices com buraco (controle desligado no meio)
  definir([null, pad(1, { botoes: [BOTAO.a] }), pad(3, { botoes: [BOTAO.b] })]);
  c.atualizar();
  assert.equal(c.quantos, 2);
  assert.equal(c.apertou(c.doJogador(0, 2), 'a'), true);
  assert.equal(c.apertou(c.doJogador(0, 2), 'b'), false);
  assert.equal(c.apertou(c.doJogador(1, 2), 'b'), true);
  assert.equal(c.apertou(c.doJogador(1, 2), 'a'), false);
  // um jogador só: os dois controles valem para ele
  assert.equal(c.apertou(c.doJogador(0, 1), 'a'), true);
  assert.equal(c.apertou(c.doJogador(0, 1), 'b'), true);
  assert.deepEqual(c.doJogador(1, 1), []);
  // com dois jogadores e um controle só, o jogador 2 fica sem controle
  definir([pad(0)]);
  c.atualizar();
  assert.deepEqual(c.doJogador(1, 2), []);
});

test('controle desligado não conta', () => {
  const { c, definir } = montar();
  definir([pad(0, { botoes: [BOTAO.a], ligado: false })]);
  c.atualizar();
  assert.equal(c.quantos, 0);
  assert.equal(c.segura(c.todos(), 'a'), false);
});

test('menu: passo no aperto e repetição ao segurar', () => {
  const { c, definir } = montar();
  definir([pad(0, { botoes: [BOTAO.baixo] })]);
  let passos = 0;
  for (let q = 0; q < 60; q++) {
    c.atualizar(1 / 60);
    if (c.passo(c.todos(), 'baixo')) passos++;
  }
  // 1 no aperto + repetições depois de 0,45 s, a cada 0,15 s, até 1 s: 0,45 0,60 0,75 0,90
  assert.equal(passos, 5);
  definir([pad(0)]);
  c.atualizar();
  assert.equal(c.passo(c.todos(), 'baixo'), false);
});

test('sem a API de controles no navegador, nada quebra', () => {
  const c = new Controles();
  c.atualizar();
  assert.equal(c.quantos, 0);
  assert.equal(c.apertou(c.todos(), 'a'), false);
});

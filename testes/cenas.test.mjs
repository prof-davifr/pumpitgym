// Cenas com um app de mentira: só a lógica, sem desenhar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Historico } from '../js/dados/historico.js';
import { Esforco } from '../js/cenas/esforco.js';
import { CenaSessao } from '../js/cenas/sessao.js';
import { Sessao } from '../js/treino/sessao.js';
import { desafioDasPernas } from '../js/treino/plano.js';

function novoApp() {
  const dados = new Map();
  const historico = new Historico({ getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => dados.set(k, v) });
  const app = {
    t: 0,
    historico,
    jogadores: [historico.perfil('foco')],
    trocas: [],
    trocar: (nome, d) => app.trocas.push([nome, d]),
    audio: { pausada: false, pausar: (sim) => (app.audio.pausada = sim), tocar() {}, falar() {}, efeito() {}, bpmAtual: 124 },
    entrada: {
      n: 1, robo: false, espaco: null, roboCorpo: [null, null], teclas: new Set(), ponteiro: { dentro: false, clicou: false },
      j: [0, 1].map(() => ({ presente: false, eventos: [], segurando: {}, niveis: {}, medidas: null, leitor: {}, cursor: { escolher: () => null } })),
      tecla: (...k) => k.some((x) => app.entrada.teclas.has(x)),
    },
  };
  return app;
}

test('esforço: o treino já está gravado antes da resposta, e a resposta completa a mesma sessão', () => {
  const app = novoApp();
  const plano = desafioDasPernas(app.jogadores);
  app.historico.adicionar({ perfil: 'foco', plano: 'desafio', inicio: '2026-01-01T10:00:00.000Z', kcal: 5, blocos: [{ exercicio: 'agachamento', reps: 10, segundos: 60 }] });
  const s = new Sessao(plano, app.jogadores);
  for (let i = 0; s.fase !== 'fim'; i++) s.atualizar(1 / 30, [{ presente: true, eventos: i % 60 === 0 ? [{ nome: 'agachamento', qualidade: 1 }] : [] }]);
  const reps = s.jogadores[0].blocos[0].reps;
  assert.ok(reps > 10);

  const cena = new Esforco(app, { sessao: s });
  assert.equal(app.historico.sessoesDe('foco').length, 2);
  assert.equal(app.historico.sessoesDe('foco')[1].esforco, null);

  app.entrada.teclas = new Set(['Enter']);
  cena.menu.foco = 2; // nível 5
  cena.atualizar();
  assert.equal(app.historico.sessoesDe('foco').length, 2);
  assert.equal(app.historico.sessoesDe('foco')[1].esforco, 5);
  const [nome, dados] = app.trocas[0];
  assert.equal(nome, 'resultado');
  assert.equal(dados.anteriores[0].recorde, 10, 'o recorde anterior não conta a sessão nova');
});

test('sessão: continuar da pausa sem ninguém na frente da câmera deixa a música parada', () => {
  const app = novoApp();
  const cena = new CenaSessao(app, { plano: desafioDasPernas(app.jogadores) });
  const passar = (n) => {
    for (let i = 0; i < n; i++) cena.atualizar(1 / 30);
  };
  passar(90);
  assert.equal(cena.parada, 'ausente');
  assert.equal(app.audio.pausada, true);
  app.entrada.teclas = new Set(['Escape']);
  passar(1);
  assert.equal(cena.pausada, true);
  passar(1); // Esc na pausa continua
  app.entrada.teclas = new Set();
  passar(2);
  assert.equal(cena.pausada, false);
  assert.equal(app.audio.pausada, true);
});

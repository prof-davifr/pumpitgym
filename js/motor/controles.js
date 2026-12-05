// Controles (gamepads) no mapa padrão do navegador: Xbox, 8BitDo no modo X-input, PlayStation.
// Lê navigator.getGamepads() uma vez por quadro e guarda o quadro anterior para achar os apertos.
// Direções juntam o direcional e o analógico esquerdo. Com um jogador, todos os controles valem
// para ele; com dois, o primeiro controle ligado é do jogador 1 e o segundo do jogador 2.
// Este arquivo é igual em todos os jogos (testes/controles.test.mjs): corrija em um e copie.

export const BOTAO = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, select: 8, start: 9, l3: 10, r3: 11, cima: 12, baixo: 13, esq: 14, dir: 15 };

const LIMIAR = 0.5;
const REPETIR_DEPOIS = 0.45; // segundos segurando uma direção até o menu começar a andar sozinho
const REPETIR_A_CADA = 0.15;

function lerNavegador() {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
  try {
    return [...navigator.getGamepads()];
  } catch {
    return [];
  }
}

function ler(pad) {
  const b = (i) => {
    const x = pad.buttons[i];
    if (!x) return false;
    return typeof x === 'object' ? x.pressed || x.value > LIMIAR : x > LIMIAR;
  };
  const ex = pad.axes[0] || 0;
  const ey = pad.axes[1] || 0;
  const s = {};
  for (const [nome, i] of Object.entries(BOTAO)) s[nome] = b(i);
  s.cima ||= ey < -LIMIAR;
  s.baixo ||= ey > LIMIAR;
  s.esq ||= ex < -LIMIAR;
  s.dir ||= ex > LIMIAR;
  s.algum = pad.buttons.some((x, i) => (i <= 15 && (typeof x === 'object' ? x.pressed : x > LIMIAR))) || Math.abs(ex) > LIMIAR || Math.abs(ey) > LIMIAR;
  return s;
}

export class Controles {
  constructor(fonte = lerNavegador) {
    this.fonte = fonte;
    this.estados = new Map(); // índice do navegador → botões deste quadro
    this.antes = new Map();
    this.ordem = []; // índices do navegador em ordem: controle 1, controle 2...
    this.segurado = new Map(); // `${pad}:${nome}` → { t: segundos segurando, proximo: hora do próximo passo }
    this.passos = new Set(); // `${pad}:${nome}` com passo de menu neste quadro
    this.usado = false; // algum botão novo neste quadro
  }

  // Chame uma vez por quadro; dt em segundos.
  atualizar(dt = 1 / 60) {
    this.antes = this.estados;
    this.estados = new Map();
    for (const p of this.fonte()) {
      if (!p || p.connected === false) continue;
      this.estados.set(p.index, ler(p));
    }
    this.ordem = [...this.estados.keys()].sort((a, b) => a - b);
    this.usado = false;
    for (const [i, s] of this.estados) {
      const a = this.antes.get(i);
      if (s.algum && !(a && a.algum)) this.usado = true;
    }
    this.passos.clear();
    for (const k of this.segurado.keys()) if (!this.estados.has(Number(k.split(':')[0]))) this.segurado.delete(k);
    for (const n of this.ordem) {
      for (const nome of ['cima', 'baixo', 'esq', 'dir']) {
        const k = `${n}:${nome}`;
        const r = this.segurado.get(k);
        if (!this.estados.get(n)[nome]) this.segurado.delete(k);
        else if (!r) {
          this.segurado.set(k, { t: 0, proximo: REPETIR_DEPOIS });
          this.passos.add(k);
        } else {
          r.t += dt;
          if (r.t >= r.proximo) {
            r.proximo += REPETIR_A_CADA;
            this.passos.add(k);
          }
        }
      }
    }
  }

  get quantos() {
    return this.ordem.length;
  }

  // Controles (posições 0, 1...) que valem para o jogador j.
  doJogador(j, jogadores) {
    if (jogadores <= 1) return j === 0 ? this.todos() : [];
    return j < this.ordem.length ? [j] : [];
  }

  todos() {
    return this.ordem.map((_, i) => i);
  }

  segura(lista, ...nomes) {
    return lista.some((i) => {
      const s = this.estados.get(this.ordem[i]);
      return s && nomes.some((n) => s[n]);
    });
  }

  apertou(lista, ...nomes) {
    return lista.some((i) => {
      const n = this.ordem[i];
      const s = this.estados.get(n);
      const a = this.antes.get(n);
      return s && nomes.some((x) => s[x] && !(a && a[x]));
    });
  }

  // Algum botão ou direção segurado nestes controles.
  ativo(lista) {
    return lista.some((i) => {
      const s = this.estados.get(this.ordem[i]);
      return !!(s && s.algum);
    });
  }

  // -1, 0 ou 1 enquanto segura esquerda/direita.
  horizontal(lista) {
    return (this.segura(lista, 'dir') ? 1 : 0) - (this.segura(lista, 'esq') ? 1 : 0);
  }

  // Passo de menu numa direção: no aperto e, segurando, repete.
  passo(lista, nome) {
    return lista.some((i) => this.passos.has(`${this.ordem[i]}:${nome}`));
  }
}

export const controles = new Controles();

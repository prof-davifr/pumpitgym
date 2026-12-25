// Detecção de pose (MediaPipe) num processo separado: o jogo não para enquanto a imagem da câmera é lida.
// Recebe quadros da câmera (ImageBitmap) e devolve os pontos do corpo de cada pessoa.
// Mensagens recebidas: { tipo: 'iniciar', numPoses, modelo } · { tipo: 'quadro', imagem, carimbo } · { tipo: 'poses', n }
// Mensagens enviadas: { tipo: 'pronto', delegate } · { tipo: 'resultado', carimbo, poses, ms } · { tipo: 'erro', mensagem }

import { criarDetector, lerPoses } from './detector-pose.js';

// O carregador do wasm é um script comum que cria `ModuleFactory` no escopo global.
// Num processo do tipo módulo não há importScripts; o MediaPipe usa então `self.import`.
self.import = async (url) => {
  const codigo = await (await fetch(url)).text();
  (0, eval)(codigo);
};

let detector = null;
let ajustando = false;

function lerQuadro({ imagem, carimbo }) {
  // poses = null: quadro não lido (o detector ainda muda o número de pessoas)
  let poses = null;
  const inicio = performance.now();
  try {
    if (detector && !ajustando) poses = lerPoses(detector, imagem, carimbo);
  } finally {
    imagem.close();
  }
  self.postMessage({ tipo: 'resultado', carimbo, poses, ms: performance.now() - inicio });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.tipo === 'iniciar') {
      const r = await criarDetector(data);
      detector = r.detector;
      self.postMessage({ tipo: 'pronto', delegate: r.delegate });
    } else if (data.tipo === 'quadro') lerQuadro(data);
    else if (data.tipo === 'poses' && detector) {
      ajustando = true;
      try {
        await detector.setOptions({ numPoses: data.n });
      } finally {
        ajustando = false;
      }
    }
  } catch (e) {
    self.postMessage({ tipo: 'erro', mensagem: String(e && e.message ? e.message : e) });
  }
};

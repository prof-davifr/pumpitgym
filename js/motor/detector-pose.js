// Detector de pose (MediaPipe). Roda num processo separado (pose-trabalhador.js), para a leitura da câmera
// não segurar o desenho do jogo. Se o processo separado falhar ou travar, a detecção roda aqui mesmo.
// ?processo=local na URL força a detecção aqui (para comparar o desempenho).

const CAMINHO = new URL('../../vendor/mediapipe/', import.meta.url).href;
const ESPERA_CARGA = 60000; // ms até desistir de um processo separado que não responde
const ESPERA_PRIMEIRO = 8000; // o primeiro quadro prepara a placa de vídeo e pode demorar
const ESPERA_QUADRO = 5000;

export async function criarDetector({ numPoses, modelo }) {
  const { FilesetResolver, PoseLandmarker } = await import(`${CAMINHO}vision_bundle.mjs`);
  const arquivos = await FilesetResolver.forVisionTasks(`${CAMINHO}wasm`);
  const criar = (delegate) =>
    PoseLandmarker.createFromOptions(arquivos, {
      baseOptions: { modelAssetPath: `${CAMINHO}pose_landmarker_${modelo}.task`, delegate },
      runningMode: 'VIDEO',
      numPoses,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  try {
    return { detector: await criar('GPU'), delegate: 'GPU' };
  } catch {
    return { detector: await criar('CPU'), delegate: 'CPU' };
  }
}

export function lerPoses(detector, imagem, carimbo) {
  let poses = null;
  detector.detectForVideo(imagem, carimbo, (r) => {
    poses = (r.landmarks || []).map((pts) => pts.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility ?? 1 })));
  });
  return poses;
}

function novoTrabalhador() {
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  if (new URLSearchParams(location.search).get('processo') === 'local') return null;
  return new Worker(new URL('./pose-trabalhador.js', import.meta.url), { type: 'module' });
}

export class DetectorPose {
  /** @param {(leitura: {carimbo: number, poses: object[][], ms: number}) => void} aoLer */
  constructor({ numPoses, modelo = 'lite', aoLer, criarTrabalhador = novoTrabalhador, criarLocal = criarDetector }) {
    this.numPoses = numPoses;
    this.modelo = modelo;
    this.aoLer = aoLer;
    this.criarTrabalhador = criarTrabalhador;
    this.criarLocal = criarLocal;
    this.trabalhador = null;
    this.detector = null; // só na detecção local
    this.delegate = '';
    this.ajustando = false;
    this.ocupado = false; // um quadro está no processo separado
    this.pulado = null; // o quadro mais novo que chegou durante uma leitura: { video, carimbo }
    this.esperando = 0; // ms de espera pela resposta, contados só enquanto chegam quadros
    this.ultimoPedido = 0;
    this.leu = false;
  }

  get separado() {
    return !!this.trabalhador;
  }

  async iniciar() {
    if (!(await this.iniciarSeparado())) await this.iniciarLocal();
  }

  async iniciarSeparado() {
    let w = null;
    try {
      w = this.criarTrabalhador();
    } catch (e) {
      console.warn('Sem processo separado para a detecção:', e);
    }
    if (!w) return false;
    const usado = this.numPoses;
    let prazo;
    const falha = await new Promise((fim) => {
      prazo = setTimeout(() => fim('sem resposta'), ESPERA_CARGA);
      w.onmessage = ({ data }) => {
        if (data.tipo === 'pronto') {
          this.delegate = data.delegate;
          fim(null);
        } else if (data.tipo === 'erro') fim(data.mensagem);
      };
      w.onerror = (e) => {
        e.preventDefault?.();
        fim(e.message || 'não carregou');
      };
      w.postMessage({ tipo: 'iniciar', numPoses: usado, modelo: this.modelo });
    });
    clearTimeout(prazo);
    if (falha !== null) {
      console.warn('A detecção no processo separado falhou:', falha);
      w.terminate();
      return false;
    }
    w.onmessage = ({ data }) => {
      if (data.tipo === 'pronto') return;
      this.ocupado = false;
      this.esperando = 0;
      if (data.tipo === 'erro') console.warn(data.mensagem);
      else if (data.poses) {
        this.leu = true;
        this.aoLer(data);
      }
      this.enviarPulado();
    };
    this.trabalhador = w;
    // o número de jogadores mudou enquanto o detector carregava
    if (this.numPoses !== usado) w.postMessage({ tipo: 'poses', n: this.numPoses });
    return true;
  }

  async iniciarLocal() {
    const usado = this.numPoses;
    const { detector, delegate } = await this.criarLocal({ numPoses: usado, modelo: this.modelo });
    if (this.numPoses !== usado) await detector.setOptions({ numPoses: this.numPoses });
    this.delegate = delegate;
    this.detector = detector;
  }

  async definirPoses(n) {
    if (n === this.numPoses) return;
    this.numPoses = n;
    if (this.trabalhador) this.trabalhador.postMessage({ tipo: 'poses', n });
    if (!this.detector) return;
    this.ajustando = true;
    try {
      await this.detector.setOptions({ numPoses: n });
    } finally {
      this.ajustando = false;
    }
  }

  // Lê o quadro atual do vídeo. No processo separado vai um quadro por vez. Dos que chegam no meio, só o
  // mais novo fica guardado, e ele vai assim que a leitura termina: esperar o próximo quadro da câmera
  // deixava os gestos mais lentos.
  ler(video, carimbo) {
    if (this.trabalhador) this.enviar(video, carimbo);
    else if (this.detector && !this.ajustando) {
      const inicio = performance.now();
      const poses = lerPoses(this.detector, video, carimbo);
      if (poses) this.aoLer({ carimbo, poses, ms: performance.now() - inicio });
    }
  }

  enviar(video, carimbo) {
    const agora = performance.now();
    if (this.ocupado) {
      // no máximo 200 ms por quadro: a aba escondida ou o computador suspenso não contam como espera
      this.esperando += Math.min(200, agora - this.ultimoPedido);
      this.ultimoPedido = agora;
      this.pulado = { video, carimbo };
      if (this.esperando > (this.leu ? ESPERA_QUADRO : ESPERA_PRIMEIRO)) this.trocarParaLocal();
      return;
    }
    this.ocupado = true;
    this.esperando = 0;
    this.ultimoPedido = agora;
    const w = this.trabalhador;
    createImageBitmap(video).then((imagem) => {
      if (this.trabalhador === w) w.postMessage({ tipo: 'quadro', imagem, carimbo }, [imagem]);
      else imagem.close();
    }).catch(() => {
      this.ocupado = false;
    });
  }

  enviarPulado() {
    const p = this.pulado;
    this.pulado = null;
    if (p && this.trabalhador) this.enviar(p.video, p.carimbo);
  }

  trocarParaLocal() {
    console.warn('A detecção no processo separado parou: ela volta para o processo do jogo.');
    this.trabalhador.terminate();
    this.trabalhador = null;
    this.ocupado = false;
    this.pulado = null;
    this.troca = this.iniciarLocal().catch((e) => console.error(e));
  }
}

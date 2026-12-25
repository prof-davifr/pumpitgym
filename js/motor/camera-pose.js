// Webcam + detecção de pose. Guarda os pontos do corpo mais recentes de até 2 pessoas.
// A detecção roda em detector-pose.js, num processo separado do jogo.
import { opcoes } from '../config.js';
import { DetectorPose } from './detector-pose.js';

export class CameraPose {
  constructor() {
    this.estado = 'desligada'; // desligada | carregando | pronta | erro
    this.erro = '';
    this.poses = [];
    this.tempo = 0;
    this.aspecto = 16 / 9;
    this.video = document.getElementById('camera-video');
    this.ultimoTempoVideo = -1;
    this.atribuicao = [];
    this.rotulos = [];
    this.numPoses = 2;
    this.pausada = false;
    this.fila = []; // resultados ainda não lidos pelo jogo: { tempo, poses }
    this.ultimoCarimbo = 0;
    this.detector = null;
    this.placa = '';
    // medidas da janela de 1 s, para o painel F2 e o registro
    this.quadros = 0;
    this.fps = 0; // detecções por segundo
    this.fpsCamera = 0; // quadros novos da câmera por segundo
    this.msDeteccao = 0; // tempo médio de uma detecção
    this.msDeteccaoMax = 0;
    this.msAtraso = 0; // da captura do quadro ao fim da detecção
    this._janela = this._janelaVazia();
    this._tFps = performance.now();
    // a câmera apareceu (ou voltou) depois de um erro: tenta de novo
    navigator.mediaDevices?.addEventListener?.('devicechange', () => {
      if (this.estado === 'erro' && this.erro !== 'PERMISSÃO NEGADA') this.iniciar();
    });
  }

  // onde a detecção roda: GPU ou CPU, e se é no processo do jogo
  get delegate() {
    const d = this.detector;
    return d && d.delegate ? d.delegate + (d.separado ? '' : ' (local)') : '';
  }

  _janelaVazia() {
    return { deteccoes: 0, quadros: 0, ms: 0, msMax: 0, atraso: 0, comAtraso: 0 };
  }

  async iniciar() {
    if (this.estado === 'carregando' || this.estado === 'pronta') return;
    this.estado = 'carregando';
    try {
      // o detector (17 MB) carrega enquanto a pessoa libera a câmera; depois de uma queda, ele já está pronto
      this.carga ??= this.carregarDetector();
      this.carga.catch(() => {}); // o erro aparece no await, depois da câmera
      const fluxo = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 30 }, facingMode: 'user' },
        audio: false,
      });
      const trilha = fluxo.getVideoTracks()[0];
      trilha.addEventListener('ended', () => this.perder(trilha));
      this.video.srcObject = fluxo;
      await this.video.play();
      this.medirAspecto();
      this.video.onresize = () => this.medirAspecto(); // o celular ou o tablet virou
      await this.carga;
      if (trilha.readyState === 'ended') throw new Error('a câmera caiu enquanto o detector carregava');
      this.estado = 'pronta';
      this.lerQuadros();
    } catch (e) {
      console.error(e);
      this.estado = 'erro';
      this.erro = e && e.name === 'NotAllowedError' ? 'PERMISSÃO NEGADA' : 'CÂMERA NÃO ENCONTRADA';
    }
  }

  async carregarDetector() {
    try {
      const detector = new DetectorPose({ numPoses: this.numPoses, modelo: opcoes.precisao === 'alta' ? 'full' : 'lite', aoLer: (r) => this.receber(r) });
      this.detector = detector;
      await detector.iniciar();
      this.placa = nomeDaPlaca();
    } catch (e) {
      this.carga = null; // a próxima tentativa carrega de novo
      throw e;
    }
  }

  // Detecta uma vez por quadro novo da câmera, fora do laço do jogo.
  lerQuadros() {
    if (!this.video.requestVideoFrameCallback || this.lendo) return;
    this.lendo = true;
    let apresentados = null;
    const aoQuadro = (agora, meta) => {
      // pede o próximo quadro antes: um erro na detecção não para a leitura
      this.video.requestVideoFrameCallback(aoQuadro);
      // presentedFrames também conta os quadros pulados enquanto a detecção rodava
      this._janela.quadros += apresentados === null ? 1 : Math.max(1, meta.presentedFrames - apresentados);
      apresentados = meta.presentedFrames;
      this.detectar(meta.captureTime || agora);
    };
    this.video.requestVideoFrameCallback(aoQuadro);
  }

  medirAspecto() {
    this.aspecto = (this.video.videoWidth || 16) / (this.video.videoHeight || 9);
  }

  // A câmera parou (cabo solto, outro programa, permissão retirada). Volta sozinha quando reaparece.
  perder(trilha) {
    const atual = this.video.srcObject;
    if (!atual || !atual.getVideoTracks().includes(trilha)) return;
    if (this.estado !== 'pronta') return; // iniciar() ainda roda e mostra o erro
    this.estado = 'erro';
    this.erro = 'CÂMERA NÃO ENCONTRADA';
    this.poses = [];
    this.fila = [];
  }

  // Muda o número máximo de corpos. Com 1, o MediaPipe só procura uma pessoa nova quando perde
  // a que segue; com 2 e uma pessoa só, ele procura a segunda em todo quadro (fica bem mais lento).
  async definirPoses(n) {
    this.numPoses = n;
    await this.detector?.definirPoses(n);
  }

  // Pede a leitura de um quadro. `captura` = momento da captura (ms, mesma base de performance.now).
  detectar(captura) {
    if (this.estado !== 'pronta' || this.pausada || this.video.readyState < 2) return;
    // o MediaPipe exige carimbos de tempo crescentes
    const carimbo = Math.max(captura, this.ultimoCarimbo + 0.01);
    this.ultimoCarimbo = carimbo;
    this.detector.ler(this.video, carimbo);
  }

  // Chega aqui o resultado de cada leitura.
  receber({ carimbo, poses, ms }) {
    if (this.estado !== 'pronta' || this.pausada) return;
    const fim = performance.now();
    this.poses = poses;
    this.tempo = carimbo / 1000;
    this.fila.push({ tempo: this.tempo, poses });
    if (this.fila.length > 8) this.fila.shift();
    this.quadros++;

    const j = this._janela;
    j.deteccoes++;
    j.ms += ms;
    j.msMax = Math.max(j.msMax, ms);
    if (carimbo < fim) {
      j.atraso += fim - carimbo;
      j.comAtraso++;
    }
    if (fim - this._tFps > 1000) {
      this.fps = j.deteccoes;
      this.fpsCamera = j.quadros;
      this.msDeteccao = j.ms / j.deteccoes;
      this.msDeteccaoMax = j.msMax;
      this.msAtraso = j.comAtraso ? j.atraso / j.comAtraso : 0;
      this._janela = this._janelaVazia();
      this._tFps = fim;
    }
  }

  // Chamar a cada quadro do jogo. Devolve os resultados novos desde a última chamada, em ordem.
  processar() {
    if (this.estado !== 'pronta') return [];
    if (!this.video.requestVideoFrameCallback && this.video.currentTime !== this.ultimoTempoVideo) {
      // navegador sem callback de quadro: verifica o tempo do vídeo
      this.ultimoTempoVideo = this.video.currentTime;
      this._janela.quadros++;
      this.detectar(performance.now());
    }
    const novos = this.fila;
    this.fila = [];
    return novos;
  }
}

// Nome da placa de vídeo que o navegador usa para o WebGL (para saber se a detecção usa a placa certa).
function nomeDaPlaca() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl ? gl.getParameter(gl.RENDERER) : 'sem WebGL2';
  } catch {
    return '?';
  }
}

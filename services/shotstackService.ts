import { AnimatedVideoProject } from "../types/animatedVideo";
import { animatedVideoStorage } from "./animatedVideoService";

export interface ShotstackRenderResponse {
  success: boolean;
  message: string;
  id?: string;
  status?: 'queued' | 'rendering' | 'done' | 'failed';
  url?: string;
  payload?: any;
  isSandbox?: boolean;
}

/**
 * Builds the Shotstack Edit JSON API payload for the timeline
 */
export function buildShotstackTimelinePayload(project: AnimatedVideoProject): any {
  let currentTime = 0;
  const videoClips: any[] = [];
  const audioClips: any[] = [];

  project.scenes.forEach((scene, index) => {
    const duration = scene.durationSeconds || 5;

    // Video Clip
    if (scene.uploadedVideoUrl) {
      const clipObj: any = {
        asset: {
          type: "video",
          src: scene.uploadedVideoUrl
        },
        start: currentTime,
        length: duration,
        fit: "cover"
      };

      // Apply subtle fade transition only on initial intro and final outro to prevent mid-scene black gaps
      if (index === 0) {
        clipObj.transition = { in: "fade" };
      } else if (index === project.scenes.length - 1) {
        clipObj.transition = { out: "fade" };
      }

      videoClips.push(clipObj);
    }

    // Audio Narration Clip
    if (scene.generatedAudioUrl) {
      audioClips.push({
        asset: {
          type: "audio",
          src: scene.generatedAudioUrl
        },
        start: currentTime,
        length: duration
      });
    }

    currentTime += duration;
  });

  const tracks: any[] = [];

  // Track 1: Audio Narrations (Top priority)
  if (audioClips.length > 0) {
    tracks.push({ clips: audioClips });
  }

  // Track 2: Video Scenes
  if (videoClips.length > 0) {
    tracks.push({ clips: videoClips });
  }

  return {
    timeline: {
      background: "#000000",
      soundtrack: {
        src: "https://cdn.jsdelivr.net/gh/shotstack/test-media@main/audio/chill-background.mp3",
        effect: "fadeInFadeOut",
        volume: 0.12
      },
      tracks
    },
    output: {
      format: "mp4",
      resolution: "hd",
      aspectRatio: project.aspectRatio || "9:16",
      fps: 30
    }
  };
}

/**
 * Sends render request to Shotstack REST API or local proxy
 */
export async function submitShotstackRender(
  project: AnimatedVideoProject,
  customApiKey?: string,
  environment: 'stage' | 'v1' = 'stage'
): Promise<ShotstackRenderResponse> {
  const apiKey = customApiKey || animatedVideoStorage.getShotstackApiKey();
  const payload = buildShotstackTimelinePayload(project);

  // Check if any uploaded files or audio narrations use blob: or data: URLs (local browser memory)
  const hasLocalBlobs = project.scenes.some(s => 
    (s.uploadedVideoUrl && (s.uploadedVideoUrl.startsWith('blob:') || s.uploadedVideoUrl.startsWith('data:'))) ||
    (s.generatedAudioUrl && (s.generatedAudioUrl.startsWith('blob:') || s.generatedAudioUrl.startsWith('data:')))
  );

  if (hasLocalBlobs) {
    console.warn("[Shotstack Service] Detectadas mídias locais (blob/data). A API do Shotstack exige URLs públicas HTTP/HTTPS.");
  }

  if (!apiKey || apiKey.trim() === '' || apiKey.includes('YOUR_KEY')) {
    console.log("[Shotstack Service] No API Key provided. Running in Sandbox / Test Preview Mode.");
    
    // Create mock render ID
    const mockId = `shotstack_sandbox_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
    return {
      success: true,
      message: hasLocalBlobs
        ? "Nota: Arquivos locais (upload do PC/gravador do navegador) foram identificados. Para renderização na nuvem do Shotstack, use URLs HTTP/HTTPS públicas. Utilize também o nosso Renderizador Interno Direct-Browser abaixo!"
        : "Chave de API do Shotstack não configurada. Executando em MODO SANDBOX DE TESTES com JSON timeline gerado!",
      id: mockId,
      status: 'queued',
      payload,
      isSandbox: true
    };
  }

  try {
    // Call server proxy or direct Shotstack API
    const baseUrl = environment === 'v1' 
      ? 'https://api.shotstack.io/v1/render' 
      : 'https://api.shotstack.io/stage/render';

    const response = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey.trim(),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.message || data.response?.message || `Erro da API Shotstack HTTP ${response.status}`);
    }

    return {
      success: true,
      message: "Animação enviada para renderização no Shotstack!",
      id: data.response?.id || data.id,
      status: 'queued',
      payload
    };

  } catch (error: any) {
    console.error("Shotstack submission error:", error);
    return {
      success: false,
      message: `Erro ao conectar com Shotstack: ${error.message || 'Falha de rede'}. Você pode baixar o JSON timeline para importar no Shotstack Studio.`,
      payload
    };
  }
}

/**
 * Polls render status for Shotstack render job
 */
export async function checkShotstackRenderStatus(
  renderId: string,
  customApiKey?: string,
  environment: 'stage' | 'v1' = 'stage'
): Promise<{
  status: 'queued' | 'rendering' | 'done' | 'failed';
  progress?: number;
  url?: string;
  error?: string;
}> {
  if (renderId.startsWith('shotstack_sandbox_')) {
    // Sandbox progression simulation
    const createdTimestamp = parseInt(renderId.split('_')[2]) || Date.now();
    const elapsedSeconds = (Date.now() - createdTimestamp) / 1000;

    if (elapsedSeconds < 4) {
      return { status: 'queued', progress: 20 };
    } else if (elapsedSeconds < 10) {
      return { status: 'rendering', progress: Math.min(90, Math.round((elapsedSeconds / 10) * 100)) };
    } else {
      // Return a cute sample MP4 video for testing sandbox mode
      return {
        status: 'done',
        progress: 100,
        url: "https://cdn.jsdelivr.net/gh/shotstack/test-media@main/videos/earth-spinning.mp4"
      };
    }
  }

  const apiKey = customApiKey || animatedVideoStorage.getShotstackApiKey();
  const baseUrl = environment === 'v1'
    ? `https://api.shotstack.io/v1/render/${renderId}`
    : `https://api.shotstack.io/stage/render/${renderId}`;

  try {
    const response = await fetch(baseUrl, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey.trim(),
        'Content-Type': 'application/json'
      }
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || `HTTP ${response.status}`);
    }

    const res = data.response || data;
    const status = res.status as 'queued' | 'rendering' | 'done' | 'failed';

    return {
      status: status || 'rendering',
      progress: status === 'done' ? 100 : 50,
      url: res.url,
      error: res.error
    };

  } catch (error: any) {
    console.error("Shotstack status error:", error);
    return {
      status: 'failed',
      error: error.message
    };
  }
}

/**
 * Tests connection and validity of Shotstack API Key
 */
export async function testShotstackApiKey(
  apiKey: string,
  environment: 'stage' | 'v1' = 'stage'
): Promise<{ success: boolean; message: string }> {
  if (!apiKey || apiKey.trim() === '') {
    return {
      success: false,
      message: 'Nenhuma chave fornecida. O Shotstack funcionará no MODO SANDBOX simulado.'
    };
  }

  try {
    const baseUrl = environment === 'v1'
      ? 'https://api.shotstack.io/v1/render'
      : 'https://api.shotstack.io/stage/render';

    // Send lightweight render payload to test key validity
    const testPayload = {
      timeline: {
        tracks: [
          {
            clips: [
              {
                asset: { type: "html", html: "<div>test</div>" },
                start: 0,
                length: 1
              }
            ]
          }
        ]
      },
      output: { format: "mp4", resolution: "preview" }
    };

    const response = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey.trim(),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(testPayload)
    });

    const data = await response.json();

    if (response.status === 401 || response.status === 403) {
      return {
        success: false,
        message: `Chave recusada (HTTP ${response.status}). Verifique se a chave pertence ao ambiente ${environment === 'stage' ? 'Sandbox/Stage' : 'Produção/v1'}.`
      };
    }

    if (response.ok || data.success || data.response?.id) {
      return {
        success: true,
        message: `Chave Shotstack testada e conectada com sucesso no ambiente ${environment.toUpperCase()}! 🎬`
      };
    }

    return {
      success: false,
      message: `O Shotstack retornou: ${data.message || data.response?.message || 'Resposta inválida'}`
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Erro ao comunicar com o servidor do Shotstack: ${err.message || 'Falha de conexão'}`
    };
  }
}

import { GoogleGenAI, Type } from "@google/genai";
import { AnimatedVideoProject, AnimatedScene } from "../types/animatedVideo";
import { generateSpeech } from "./geminiService";

const STORAGE_KEY = 'CINEASTA_ANIMATED_VIDEO_PROJECTS';
const SHOTSTACK_KEY = 'CINEASTA_SHOTSTACK_API_KEY';
const GEMINI_KEY = 'CINEASTA_GEMINI_API_KEY';

// Get active Google AI instance (using passed custom key, localStorage key, or process.env)
const getGenAIClient = (customKey?: string) => {
  const apiKey = customKey || (typeof window !== 'undefined' ? localStorage.getItem(GEMINI_KEY) : null) || process.env.GEMINI_API_KEY || process.env.API_KEY || '';
  return new GoogleGenAI({ 
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build-animated-studio',
      }
    }
  });
};

/**
 * Tests connection and validity of Gemini API Key
 */
export async function testGeminiApiKey(keyToTest?: string): Promise<{ success: boolean; message: string }> {
  try {
    const ai = getGenAIClient(keyToTest);
    const result = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: 'Teste de conexão rápido. Responda com a palavra OK.',
    });
    if (result && result.text) {
      return {
        success: true,
        message: 'Conexão com Gemini testada e validada com sucesso! ⚡'
      };
    }
    return {
      success: false,
      message: 'O Gemini respondeu mas não retornou texto válido.'
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Falha ao testar chave Gemini: ${err.message || 'Chave inválida ou erro de rede'}`
    };
  }
}

/**
 * Deconstructs a raw script into structured animation scenes (3 to 10 seconds each)
 * and generates YouTube metadata following Cineasta Kids retention formulas.
 */
export async function deconstructScriptForAnimation(
  rawScript: string,
  aspectRatio: '9:16' | '16:9' = '9:16',
  targetSceneDuration: number = 5,
  customGeminiKey?: string
): Promise<{
  title: string;
  scenes: AnimatedScene[];
  youtubePromo: AnimatedVideoProject['youtubePromo'];
}> {
  const ai = getGenAIClient(customGeminiKey);

  const formatText = aspectRatio === '9:16' 
    ? 'Shorts Vertical 9:16 (YouTube Shorts / TikTok / Reels)' 
    : 'Vídeo Horizontal 16:9 (YouTube Standard)';

  const prompt = `
    VOCÊ É O DIRETOR DE ANIMAÇÃO 3D E ROTEIRISTA SÊNIOR DO CANAL "CINEASTA KIDS".
    Sua missão é desconstruir o seguinte ROTEIRO COMPLETO em CENA POR CENA de animação individual (de 3 a 10 segundos cada) para ser gerado em IAs de vídeo (Luma AI, Sora, Runway, Kling, Pika, Hailuo).

    FORMATO DO VÍDEO: ${formatText}
    DURAÇÃO ALVO DE CADA CENA DE ANIMAÇÃO: Aproximadamente ${targetSceneDuration} segundos (mínimo 3s, máximo 10s).

    ROTEIRO BRUTO FORNECIDO:
    """
    ${rawScript}
    """

    DIRETRIZES DE RETENÇÃO E ANIMAÇÃO CINEASTA KIDS:
    1. Divida a história em sequências lógicas curtas e ultra visuais. Cada cena DEVE ter entre 3 e 10 segundos.
    2. visualAnimationPrompt: DEVE SER EM INGLÊS ULTRA DETALHADO. Estilo "3D Pixar animation style, vibrant vivid colors, expressive main character, cute lighting, high contrast, cinematic composition, smooth motion, highly detailed character design". Deve incluir a ação do personagem e a câmera.
    3. narrationText: Texto falado da narração dessa cena específica em Português, com frases curtas, dinâmicas e entonação emocionante.
    4. suggestedSFX: Efeito sonoro entre colchetes em português (Ex: "[SFX: Boing de mola engraçado]", "[SFX: Risada de bebê]", "[SFX: Passos rápidos na floresta]").
    5. Gere também metadados para YouTube (titles com altíssimo CTR em CAIXA ALTA + emojis, description com timestamps fictícios e hashtags, tags de SEO e thumbnailPrompt 3D Pixar de alto contraste).

    A resposta DEVE seguir rigorosamente a estrutura JSON solicitada.
  `;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sceneNumber: { type: Type.NUMBER },
                  durationSeconds: { type: Type.NUMBER },
                  visualAnimationPrompt: { type: Type.STRING },
                  narrationText: { type: Type.STRING },
                  suggestedSFX: { type: Type.STRING }
                },
                required: ["sceneNumber", "durationSeconds", "visualAnimationPrompt", "narrationText"]
              }
            },
            youtubePromo: {
              type: Type.OBJECT,
              properties: {
                titles: { type: Type.ARRAY, items: { type: Type.STRING } },
                description: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                thumbnailPrompt: { type: Type.STRING },
                thumbnailIdea: { type: Type.STRING },
                thumbnailText: { type: Type.STRING }
              },
              required: ["titles", "description", "tags", "thumbnailPrompt", "thumbnailIdea", "thumbnailText"]
            }
          },
          required: ["title", "scenes", "youtubePromo"]
        }
      }
    });

    const parsed = JSON.parse(response.text || '{}');

    const formattedScenes: AnimatedScene[] = (parsed.scenes || []).map((sc: any, idx: number) => ({
      id: `scene_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 7)}`,
      sceneNumber: sc.sceneNumber || idx + 1,
      durationSeconds: Math.max(3, Math.min(10, sc.durationSeconds || targetSceneDuration)),
      visualAnimationPrompt: sc.visualAnimationPrompt || '',
      narrationText: sc.narrationText || '',
      suggestedSFX: sc.suggestedSFX || ''
    }));

    return {
      title: parsed.title || 'História Animada Cineasta Kids',
      scenes: formattedScenes,
      youtubePromo: parsed.youtubePromo
    };

  } catch (err: any) {
    console.error("Error in deconstructScriptForAnimation:", err);
    throw new Error(`Falha ao desconstruir roteiro com Gemini: ${err.message || 'Erro desconhecido'}`);
  }
}

/**
 * Converts raw Gemini 24kHz 16-bit PCM audio base64 into a valid RIFF WAV Data URL
 */
export function pcmToWavDataUrl(rawBase64Pcm: string, sampleRate: number = 24000): string {
  try {
    const base64Str = rawBase64Pcm.replace(/^data:.*?;base64,/, '');
    const binaryString = atob(base64Str);
    const pcmLen = binaryString.length;
    
    const buffer = new ArrayBuffer(44 + pcmLen);
    const view = new DataView(buffer);
    
    // RIFF chunk
    view.setUint32(0, 0x52494646, false); // "RIFF"
    view.setUint32(4, 36 + pcmLen, true);  // File size - 8
    view.setUint32(8, 0x57415645, false); // "WAVE"
    
    // Subchunk1 ("fmt ")
    view.setUint32(12, 0x666d7420, false);
    view.setUint32(16, 16, true);          // Subchunk1 size (16 for PCM)
    view.setUint16(20, 1, true);           // AudioFormat (1 = PCM)
    view.setUint16(22, 1, true);           // NumChannels (1 = Mono)
    view.setUint32(24, sampleRate, true);  // SampleRate (24000 Hz)
    view.setUint32(28, sampleRate * 2, true); // ByteRate (sampleRate * 1 * 2)
    view.setUint16(32, 2, true);           // BlockAlign (1 * 2)
    view.setUint16(34, 16, true);          // BitsPerSample (16 bit)
    
    // Subchunk2 ("data")
    view.setUint32(36, 0x64617461, false);
    view.setUint32(40, pcmLen, true);
    
    const bytes = new Uint8Array(buffer, 44);
    for (let i = 0; i < pcmLen; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    
    let binary = '';
    const resultBytes = new Uint8Array(buffer);
    for (let i = 0; i < resultBytes.byteLength; i++) {
      binary += String.fromCharCode(resultBytes[i]);
    }
    
    return `data:audio/wav;base64,${btoa(binary)}`;
  } catch (err) {
    console.error("Error converting PCM to WAV:", err);
    return rawBase64Pcm.startsWith('data:') ? rawBase64Pcm : `data:audio/wav;base64,${rawBase64Pcm}`;
  }
}

/**
 * Uploads media (base64 audio/video) to server public storage endpoint /api/upload-media
 */
export async function uploadMediaToServer(base64Data: string, filename?: string, fileType: 'audio' | 'video' = 'audio'): Promise<string> {
  try {
    const res = await fetch('/api/upload-media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data, filename, fileType })
    });
    const data = await res.json();
    if (data && data.url) {
      return data.url;
    }
    if (data && data.relativeUrl) {
      return data.relativeUrl;
    }
  } catch (err) {
    console.warn("Could not upload media to server storage, using data URL fallback:", err);
  }
  return base64Data;
}

/**
 * Speech Audio Generator (TTS) for scene narration
 * Tries Gemini TTS API first, converts PCM to 24kHz WAV, uploads to server storage for Shotstack
 */
export async function generateSpeechForScene(
  text: string,
  voiceName: string = 'Kore'
): Promise<string> {
  let cleanText = (text || '').trim();
  
  // Clean text so it only narrates the speech line and avoids technical visual prompt instructions
  cleanText = cleanText
    .replace(/^\[SFX:.*?\]/gi, '')
    .replace(/3D Pixar animation style/gi, '')
    .replace(/vibrant vivid colors/gi, '')
    .replace(/wide cinematic shot/gi, '')
    .trim();

  if (!cleanText) return '';

  try {
    const base64Audio = await generateSpeech(cleanText, voiceName);
    if (base64Audio) {
      // 1. Convert Gemini PCM to clean WAV Data URL
      const wavDataUrl = pcmToWavDataUrl(base64Audio, 24000);
      
      // 2. Upload WAV audio to server database storage so Shotstack can download it via public HTTP URL
      const serverUrl = await uploadMediaToServer(wavDataUrl, `narration_${Date.now()}_${Math.floor(Math.random()*1000)}.wav`, 'audio');
      return serverUrl;
    }
  } catch (err) {
    console.warn("Gemini TTS API error, falling back to Web Speech synthesis:", err);
  }

  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = 'pt-BR';
      utterance.rate = 0.95;
      utterance.pitch = 1.1;

      const voices = window.speechSynthesis.getVoices();
      const ptVoices = voices.filter(v => v.lang.includes('pt') || v.lang.includes('BR'));
      if (ptVoices.length > 0) {
        utterance.voice = ptVoices.find(v => v.name.toLowerCase().includes('google') || v.name.toLowerCase().includes('luciana') || v.name.toLowerCase().includes('francisca') || v.name.toLowerCase().includes('daniel')) || ptVoices[0];
      }
      window.speechSynthesis.speak(utterance);
    }

    try {
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      const sampleRate = audioContext.sampleRate;
      const duration = Math.max(2, Math.ceil(cleanText.length / 15));
      const buffer = audioContext.createBuffer(1, sampleRate * duration, sampleRate);
      const data = buffer.getChannelData(0);

      for (let i = 0; i < buffer.length; i++) {
        const t = i / sampleRate;
        data[i] = Math.sin(2 * Math.PI * 220 * t) * 0.05 * Math.exp(-t * 0.5);
      }

      const wavBlob = audioBufferToWavBlob(buffer);
      const dataUrl = URL.createObjectURL(wavBlob);
      resolve(dataUrl);
    } catch {
      resolve('');
    }
  });
}

function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numOfChan = buffer.numberOfChannels;
  const length = buffer.length * numOfChan * 2 + 44;
  const out = new DataView(new ArrayBuffer(length));
  let channels: Float32Array[] = [];
  let sampleRate = buffer.sampleRate;
  let offset = 0;
  let pos = 0;

  function writeString(str: string) {
    for (let i = 0; i < str.length; i++) {
      out.setUint8(pos++, str.charCodeAt(i));
    }
  }

  function setUint16(data: number) {
    out.setUint16(pos, data, true);
    pos += 2;
  }

  function setUint32(data: number) {
    out.setUint32(pos, data, true);
    pos += 4;
  }

  writeString('RIFF');
  setUint32(length - 8);
  writeString('WAVE');
  writeString('fmt ');
  setUint32(16);
  setUint16(1);
  setUint16(numOfChan);
  setUint32(sampleRate);
  setUint32(sampleRate * 2 * numOfChan);
  setUint16(numOfChan * 2);
  setUint16(16);
  writeString('data');
  setUint32(length - pos - 4);

  for (let i = 0; i < buffer.numberOfChannels; i++) {
    channels.push(buffer.getChannelData(i));
  }

  while (offset < buffer.length) {
    for (let i = 0; i < numOfChan; i++) {
      let sample = Math.max(-1, Math.min(1, channels[i][offset]));
      sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767) | 0;
      out.setInt16(pos, sample, true);
      pos += 2;
    }
    offset++;
  }

  return new Blob([out.buffer], { type: 'audio/wav' });
}

// Storage helpers in localStorage for strict isolation
export const animatedVideoStorage = {
  getProjects: (): AnimatedVideoProject[] => {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      console.error("Error reading animated video projects:", e);
      return [];
    }
  },

  getProjectById: (id: string): AnimatedVideoProject | null => {
    const projects = animatedVideoStorage.getProjects();
    return projects.find(p => p.id === id) || null;
  },

  saveProject: (project: AnimatedVideoProject): void => {
    try {
      const projects = animatedVideoStorage.getProjects();
      
      // Clean huge inline base64 strings (>300KB) before storing in localStorage to prevent QuotaExceededError
      const sanitizedProject = {
        ...project,
        scenes: project.scenes.map(s => ({
          ...s,
          uploadedVideoUrl: (s.uploadedVideoUrl && s.uploadedVideoUrl.length > 300000 && s.uploadedVideoUrl.startsWith('data:')) 
            ? '' 
            : s.uploadedVideoUrl,
          generatedAudioUrl: (s.generatedAudioUrl && s.generatedAudioUrl.length > 300000 && s.generatedAudioUrl.startsWith('data:'))
            ? ''
            : s.generatedAudioUrl
        }))
      };

      const existingIdx = projects.findIndex(p => p.id === project.id);
      if (existingIdx >= 0) {
        projects[existingIdx] = sanitizedProject;
      } else {
        projects.unshift(sanitizedProject);
      }

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
      } catch (quotaError) {
        console.warn("QuotaExceededError ao salvar no localStorage. Mantendo dados em memória do app:", quotaError);
      }
    } catch (e) {
      console.error("Error saving animated video project:", e);
    }
  },

  deleteProject: (id: string): void => {
    try {
      const projects = animatedVideoStorage.getProjects().filter(p => p.id !== id);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    } catch (e) {
      console.error("Error deleting animated video project:", e);
    }
  },

  getShotstackApiKey: (): string => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem(SHOTSTACK_KEY) || 
             localStorage.getItem('CINEASTA_SHOTSTACK_KEY') || 
             localStorage.getItem('SHOTSTACK_API_KEY') || 
             process.env.VITE_SHOTSTACK_API_KEY || '';
    }
    return process.env.VITE_SHOTSTACK_API_KEY || '';
  },

  setShotstackApiKey: (key: string): void => {
    localStorage.setItem(SHOTSTACK_KEY, key);
    localStorage.setItem('SHOTSTACK_API_KEY', key);
  },

  getGeminiApiKey: (): string => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem(GEMINI_KEY) || 
             localStorage.getItem('CINEASTA_GEMINI_KEY') || 
             localStorage.getItem('GEMINI_API_KEY') || 
             process.env.GEMINI_API_KEY || 
             process.env.API_KEY || '';
    }
    return process.env.GEMINI_API_KEY || process.env.API_KEY || '';
  },

  setGeminiApiKey: (key: string): void => {
    localStorage.setItem(GEMINI_KEY, key);
    localStorage.setItem('GEMINI_API_KEY', key);
  },

  // Short-term Memory & Auto-save draft methods
  getScriptDraft: (): string => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('CINEASTA_SCRIPT_DRAFT') || '';
    }
    return '';
  },

  setScriptDraft: (draft: string): void => {
    if (typeof window !== 'undefined') {
      if (draft) {
        localStorage.setItem('CINEASTA_SCRIPT_DRAFT', draft);
      } else {
        localStorage.removeItem('CINEASTA_SCRIPT_DRAFT');
      }
    }
  },

  getActiveProjectId: (): string => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('CINEASTA_ACTIVE_PROJECT_ID') || '';
    }
    return '';
  },

  setActiveProjectId: (id: string): void => {
    if (typeof window !== 'undefined') {
      if (id) {
        localStorage.setItem('CINEASTA_ACTIVE_PROJECT_ID', id);
      } else {
        localStorage.removeItem('CINEASTA_ACTIVE_PROJECT_ID');
      }
    }
  },

  clearAllProjects: (): void => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem('CINEASTA_SCRIPT_DRAFT');
      localStorage.removeItem('CINEASTA_ACTIVE_PROJECT_ID');
      localStorage.removeItem('CINEASTA_CURRENT_STEP');
    }
  },

  getCurrentStep: (): number => {
    if (typeof window !== 'undefined') {
      const val = localStorage.getItem('CINEASTA_CURRENT_STEP');
      return val ? parseInt(val, 10) : 1;
    }
    return 1;
  },

  setCurrentStep: (step: number): void => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('CINEASTA_CURRENT_STEP', String(step));
    }
  }
};

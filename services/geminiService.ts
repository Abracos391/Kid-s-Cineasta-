
import {
  Avatar,
  StoryChapter,
  LivingSceneConfig,
  LivingSceneLayer,
  StoryDirectionConfig,
  DialogueTurn,
  StoryUsageMetrics,
  CharacterRole,
} from "../types";
import {
  AGE_OPTIONS,
  GENRE_OPTIONS,
  ROLE_LABEL_MAP,
  accumulateUsage,
  createEmptyUsageMetrics,
} from "./storyDirectionConfig";
import { getCompactEffectIdList, validateAndSanitizeEffectCues } from "./storyEffectsLibrary";

// --- CONFIGURAÇÃO DO CLIENTE (VIA SERVIDOR) ---

const Modality = {
  AUDIO: 'AUDIO',
} as const;

const Type = {
  OBJECT: 'OBJECT',
  ARRAY: 'ARRAY',
  STRING: 'STRING',
  INTEGER: 'INTEGER',
  NUMBER: 'NUMBER',
  BOOLEAN: 'BOOLEAN',
} as const;

export interface GeminiUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
  input_tokens?: number;
  output_tokens?: number;
  total_input_tokens?: number;
  total_output_tokens?: number;
}

export interface ServerGeminiResponse {
  text?: string;
  candidates?: any[];
  usageMetadata?: GeminiUsageMetadata | null;
}

export const callServerGemini = async (payload: {
  model: string;
  contents: any;
  config?: Record<string, any>;
}): Promise<ServerGeminiResponse> => {
  const res = await fetch('/api/gemini/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data?.error || `Erro na API do Gemini (HTTP ${res.status})`);
    err.status = data?.status || res.status;
    throw err;
  }
  return data;
};

// Helper para converter códigos de idioma para nomes completos que a IA entende bem
const getLanguageName = (langCode: string): string => {
  const map: Record<string, string> = {
    'pt-BR': 'Português do Brasil',
    'en-US': 'English',
    'es-ES': 'Español',
    'fr-FR': 'Français'
  };
  return map[langCode] || 'Português do Brasil';
};

// --- TRATAMENTO DE ERROS DA API ---
const handleGenAIError = (error: any) => {
  const errorString = JSON.stringify(error, Object.getOwnPropertyNames(error)).toLowerCase();
  const msg = (error?.message || '').toLowerCase();
  const combined = errorString + msg;
  
  if (combined.includes("leaked") || combined.includes("api key not valid")) {
    throw new Error("CRITICAL_API_KEY_LEAKED: Sua chave de API foi bloqueada pelo Google por segurança.");
  }
  
  if (combined.includes("429") || combined.includes("quota") || combined.includes("resource_exhausted")) {
      throw new Error("⏳ Cota de uso da IA excedida. Aguarde alguns minutos e tente novamente.");
  }

  if (combined.includes("syntaxerror") || combined.includes("json")) {
      throw new Error("A IA não conseguiu gerar a história neste momento. O tema pode ter sido bloqueado pelos filtros de segurança.");
  }

  console.error("Gemini Error Raw:", error);
  const rawMessage = typeof error?.message === 'string' ? error.message.trim() : '';
  if (rawMessage && rawMessage.length > 5 && rawMessage.length < 220 && !rawMessage.startsWith('{')) {
    throw new Error(rawMessage);
  }
  throw new Error("Ocorreu um erro na comunicação com a IA. Tente novamente.");
};

// --- HELPER DE LIMPEZA E SANITIZAÇÃO DE TEXTO (DIRETRIZ CINEASTA KIDS) ---
/**
 * Remove completamente tags de bastidores, [SFX:...], direções de cena [Câmera...],
 * anotações técnicas e metadados indesejados para manter a tela e áudio 100% limpos.
 */
export const sanitizeScriptText = (text?: string): string => {
  if (!text) return '';
  return text
    // Remove tags entre colchetes como [SFX: ...], [TADA!], [Câmera aproxima], [Som de buzina], etc.
    .replace(/\[\s*(?:SFX|sfx|Fx|FX|Câmera|Camera|Som|Efeito|Áudio|Audio|Tada|TADA|Direction|Nota|Trilha)[^\]]*\]/gi, '')
    .replace(/\[[^\]]*\]/g, '') // Remove quaisquer outros colchetes de instruções
    // Remove marcadores de canto como 🎵 (Cantando):
    .replace(/🎵\s*\([^)]*\):?/gi, '')
    .replace(/\([^)]*cantando[^)]*\):?/gi, '')
    // Remove múltiplos espaços e quebras de linha em excesso
    .replace(/\s+/g, ' ')
    .trim();
};

// --- HELPER DE PARSING ---
const cleanAndParseJSON = (text: string | undefined): any => {
  if (!text) throw new Error("A IA retornou uma resposta vazia.");

  try {
    return JSON.parse(text);
  } catch (e) {
    const cleanText = text.replace(/```json/gi, '').replace(/```/g, '').trim();
    try {
      return JSON.parse(cleanText);
    } catch (e2) {
      console.error("Falha ao ler JSON:", text);
      throw new Error("Erro de formatação da IA. Tente novamente.");
    }
  }
};

// --- SERVIÇOS EXPORTADOS ---

export interface CaricatureVerificationResult {
  matchesSubject: boolean;
  sameSpeciesOrHuman: boolean;
  hasCleanWhiteBackground: boolean;
  hasExtraObjectsOrScenery: boolean;
  issueSummary: string;
  characterDescription: string;
}

const extractGeneratedImageData = (response: any): string | null => {
  for (const part of response?.candidates?.[0]?.content?.parts || []) {
    if (part?.inlineData?.data) {
      const mime = part.inlineData.mimeType || 'image/png';
      return `data:${mime};base64,${part.inlineData.data}`;
    }
  }
  return null;
};

export const analyzeFaceForAvatar = async (
  base64Image: string,
  characterName: string = '',
  mimeType: string = 'image/jpeg'
): Promise<string> => {
  try {
    const response = await callServerGemini({
      model: 'gemini-3.6-flash',
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: base64Image } },
            { text: `Focus STRICTLY on the main FOREGROUND subject (person or pet) in this photo. COMPLETELY IGNORE everything in the background (TVs, walls, furniture, posters, objects, lighting, other rooms).

CONTEXT HINT: Name "${characterName}" (do NOT invent an animal/object just because of the name — trust ONLY what you actually see in the main foreground subject!).

RULES:
1. If it is a human (child, adult, or senior), explicitly state "human" (NEVER turn a human into an animal, insect, or cartoon creature).
2. Capture distinctive likeness traits: exact skin tone, approximate age, face shape, eyes (color/shape), eyebrows, nose, smile/teeth/dimples, exact hair color/texture/length/parting, beard/mustache/glasses/earrings/hats, and visible clothing colors/style.
3. Zero text, no letters, no logos, no background description.

Output ONLY a concise, accurate English description of the foreground character.` }
          ]
        }
      ]
    });
    const text = (response.text || '').trim();
    if (!text) throw new Error('Empty face analysis response');
    return text;
  } catch (error) {
    console.error("AnalyzeFace falhou:", error);
    const strErr = JSON.stringify(error || {}).toLowerCase();
    if (strErr.includes("leaked")) throw error;
    return "";
  }
};

/**
 * Generates a faithful 3D Disney/Pixar full-body caricature directly from the ACTUAL user photo.
 * NEVER falls back to Pollinations or random text-only generation, guaranteeing the user never
 * receives an unrelated character (e.g., a bee watching TV) or a cluttered room background.
 */
export const generateCaricatureFromPhoto = async (
  referencePhotoBase64: string,
  referenceMimeType: string = 'image/jpeg',
  characterName: string = '',
  strictCorrectionHint: string = ''
): Promise<string> => {
  const prompt = `Transform the EXACT main FOREGROUND subject in the attached photo into a single lovable, faithful 3D Disney/Pixar-style full-body caricature so the person immediately recognizes themselves and feels genuinely represented!

ABSOLUTE RULES (ZERO EXCEPTIONS):
1. SUBJECT IDENTITY: Keep the EXACT same person (or pet if the foreground subject is literally an animal). If the photo shows a human, the output MUST be a HUMAN caricature — NEVER turn a human into an animal, insect, bee, mascot, robot, or fantasy creature!
2. LIKENESS PRESERVATION: Faithfully preserve the real skin tone/undertone, age range, gender presentation, face shape, cheeks, eye shape/color, eyebrows, nose shape, mouth/smile/teeth/dimples, hairstyle/texture (straight/wavy/curly/coily/braids/bald/length/color), facial hair (beard/mustache/stubble), glasses (exact frame shape & color), earrings, and clothing colors/style from the photo. Gently stylize with Pixar warmth (slightly bigger expressive eyes, crisp 3D shading) without changing who the person is.
3. IGNORE THE ENTIRE BACKGROUND: Completely ignore TVs, walls, curtains, sofas, furniture, posters, objects, cars, trees, and anything behind the subject. Do NOT draw ANY room, scenery, television, prop, chair, couch, pet, or extra character.
4. MANDATORY ISOLATION FOR VIDEO CUTOUT:
   - SINGLE FULL-BODY standing character visible completely head-to-toe (including shoes/feet), centered facing slightly toward the viewer with a friendly smile.
   - If the photo only shows face/chest/waist, naturally complete matching pants/skirt/shoes in a harmonious everyday outfit.
   - Leave generous pure white margin on all 4 sides (at least 10% empty white padding above head and below shoes).
   - 100% solid, flat, uniform PURE WHITE background (#FFFFFF) edge-to-edge. ZERO floor, ZERO horizon line, ZERO cast shadow, ZERO vignette, ZERO gradient, ZERO border, ZERO text, ZERO watermark.
${characterName ? `(Character label for reference only — do NOT draw text or invent objects from it: "${characterName}".)` : ''}
${strictCorrectionHint ? `\nCRITICAL CORRECTION FROM PREVIOUS ATTEMPT (MUST FIX):\n${strictCorrectionHint}` : ''}`;

  const response = await callServerGemini({
    model: 'gemini-3.1-flash-lite-image',
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: referenceMimeType, data: referencePhotoBase64 } },
          { text: prompt }
        ]
      }
    ],
    config: {
      imageConfig: {
        aspectRatio: "1:1"
      }
    }
  });

  const imgUrl = extractGeneratedImageData(response);
  if (!imgUrl) {
    throw new Error("A IA não retornou a imagem da caricatura. Tente uma foto mais nítida e bem iluminada.");
  }
  return imgUrl;
};

/**
 * Verifies the generated caricature against the original photo to catch:
 *  - wrong subject / species hallucination (e.g., human turned into a bee/animal)
 *  - dirty scenery / room / TV / extra props in the background
 * Also writes the accurate permanent characterDescription used for story illustrations.
 */
export const verifyCaricatureAndDescribe = async (
  referencePhotoBase64: string,
  referenceMimeType: string,
  caricatureDataUrl: string,
  characterName: string = ''
): Promise<CaricatureVerificationResult> => {
  const mimeMatch = caricatureDataUrl.match(/^data:([^;]+);base64,/);
  const carMime = mimeMatch?.[1] || 'image/png';
  const carBase64 = caricatureDataUrl.includes(',') ? caricatureDataUrl.split(',')[1] : caricatureDataUrl;

  const fallback: CaricatureVerificationResult = {
    matchesSubject: true,
    sameSpeciesOrHuman: true,
    hasCleanWhiteBackground: true,
    hasExtraObjectsOrScenery: false,
    issueSummary: '',
    characterDescription: characterName ? `3D Pixar caricature of ${characterName}` : '3D Pixar character caricature',
  };

  try {
    const response = await callServerGemini({
      model: 'gemini-3.6-flash',
      contents: [
        {
          role: 'user',
          parts: [
            { text: 'IMAGE 1 (ORIGINAL REFERENCE PHOTO):' },
            { inlineData: { mimeType: referenceMimeType, data: referencePhotoBase64 } },
            { text: 'IMAGE 2 (GENERATED 3D CARICATURE TO AUDIT):' },
            { inlineData: { mimeType: carMime, data: carBase64 } },
            { text: `Strictly audit IMAGE 2 against IMAGE 1 for a children's avatar video app.

Check carefully:
1. "sameSpeciesOrHuman": TRUE only if both are the same type (e.g., human in IMAGE 1 -> human in IMAGE 2; dog -> dog). FALSE if a human was turned into an animal, insect, bee, mascot, or random creature!
2. "matchesSubject": TRUE only if IMAGE 2 clearly resembles the main foreground person/subject in IMAGE 1 (skin tone, hair, age, face features, glasses if worn).
3. "hasCleanWhiteBackground": TRUE only if the background around the character in IMAGE 2 is solid, plain, flat pure white/off-white with NO room, NO walls, NO TV, NO scenery, NO furniture, NO floor, NO landscape.
4. "hasExtraObjectsOrScenery": TRUE if IMAGE 2 contains any extra objects, TVs, furniture, props, room elements, or extra characters.
5. "issueSummary": If any check failed, write a brief English instruction explaining exactly what must be corrected. Empty string if everything passed.
6. "characterDescription": Write a concise English permanent visual description of IMAGE 2's character (species/human, skin tone, hair, eyes, glasses/beard if any, outfit colors) with ZERO mention of background or text.

Respond strictly as JSON matching the schema.` }
          ]
        }
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            matchesSubject: { type: Type.BOOLEAN },
            sameSpeciesOrHuman: { type: Type.BOOLEAN },
            hasCleanWhiteBackground: { type: Type.BOOLEAN },
            hasExtraObjectsOrScenery: { type: Type.BOOLEAN },
            issueSummary: { type: Type.STRING },
            characterDescription: { type: Type.STRING },
          },
          required: [
            'matchesSubject',
            'sameSpeciesOrHuman',
            'hasCleanWhiteBackground',
            'hasExtraObjectsOrScenery',
            'issueSummary',
            'characterDescription',
          ],
        },
        temperature: 0.1,
      },
    });

    const parsed = cleanAndParseJSON(response.text || '{}');
    return {
      matchesSubject: Boolean(parsed.matchesSubject),
      sameSpeciesOrHuman: Boolean(parsed.sameSpeciesOrHuman),
      hasCleanWhiteBackground: Boolean(parsed.hasCleanWhiteBackground),
      hasExtraObjectsOrScenery: Boolean(parsed.hasExtraObjectsOrScenery),
      issueSummary: typeof parsed.issueSummary === 'string' ? parsed.issueSummary.trim() : '',
      characterDescription:
        typeof parsed.characterDescription === 'string' && parsed.characterDescription.trim()
          ? parsed.characterDescription.trim()
          : fallback.characterDescription,
    };
  } catch (err) {
    console.warn('verifyCaricatureAndDescribe skipped:', err);
    return fallback;
  }
};

export const generateCaricatureImage = async (
  description: string,
  referencePhotoBase64?: string,
  referenceMimeType: string = 'image/jpeg'
): Promise<string> => {
  // Primary path: direct photo-to-caricature with zero random Pollinations fallback!
  if (referencePhotoBase64) {
    return generateCaricatureFromPhoto(referencePhotoBase64, referenceMimeType, '');
  }

  // Legacy description-only call (no reference photo provided)
  const textOnlyPrompt = `cute 3d disney pixar character caricature, SINGLE FULL BODY standing head-to-toe completely visible inside the frame with generous white margin around feet and head, ${description}, isolated on solid flat pure plain white background #FFFFFF, soft studio lighting, 4k, crisp silhouette. STRICT CONSTRAINT: Full body only (never cropped at waist or chest), no scenery, no room, no props, no floor, no cast shadows, absolutely ZERO text, no letters, no words, no logos, no watermark, no captions.`;

  const response = await callServerGemini({
    model: 'gemini-3.1-flash-lite-image',
    contents: [{ role: 'user', parts: [{ text: textOnlyPrompt }] }],
    config: {
      imageConfig: {
        aspectRatio: "1:1"
      }
    }
  });
  const imgUrl = extractGeneratedImageData(response);
  if (!imgUrl) {
    throw new Error("Não foi possível gerar a imagem do avatar. Tente novamente.");
  }
  return imgUrl;
};

export const generateChapterIllustration = async (visualDescription: string, charactersDescription: string = '', aspectRatio: '16:9' | '9:16' = '16:9'): Promise<string> => {
  const prompt = `children book illustration, vibrant 3d pixar style, colorful, cute, highly detailed cinematic lighting, ${visualDescription}, featuring ${charactersDescription}. STRICT CONSTRAINT: Pure visual illustration. Absolutely ZERO text, no letters, no words, no logos, no watermark, no captions, no residual prompt text or vector coordinates`;
  
  try {
    const response = await callServerGemini({
      model: 'gemini-3.1-flash-lite-image',
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        imageConfig: {
          aspectRatio: aspectRatio === '9:16' ? '3:4' : '16:9'
        }
      }
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    throw new Error("Illustration generation failed");
  } catch (error) {
    console.error("Gemini Illustration Gen failed:", error);
    const seed = Math.floor(Math.random() * 99999);
    const width = aspectRatio === '9:16' ? 600 : 1024;
    const height = aspectRatio === '9:16' ? 1024 : 600;
    return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&seed=${seed}&nologo=true&model=flux`;
  }
};

export const generateYoutubeThumbnailImage = async (thumbnailPrompt: string, charactersDescription: string = ''): Promise<string> => {
  const prompt = `A highly engaging professional YouTube thumbnail background, vibrant colors, epic dramatic lighting, highly detailed 3D Pixar style, featuring ${charactersDescription}. The scene is: ${thumbnailPrompt}. The composition is clean, high contrast, perfect for YouTube Kids. STRICT CONSTRAINT: Absolutely ZERO text, no letters, no words, no logos, no watermark, no captions on the image itself, keep composition completely clean for external overlays.`;
  
  try {
    const response = await callServerGemini({
      model: 'gemini-3.1-flash-lite-image',
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        imageConfig: {
          aspectRatio: "16:9"
        }
      }
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    throw new Error("Thumbnail generation failed");
  } catch (error) {
    console.error("Gemini Thumbnail Gen failed:", error);
    const seed = Math.floor(Math.random() * 99999);
    return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1280&height=720&seed=${seed}&nologo=true&model=flux`;
  }
};

const storySchema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    chapters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          text: { type: Type.STRING },
          visualDescription: { type: Type.STRING },
        },
        required: ["title", "text", "visualDescription"],
      },
    },
    educationalGoal: { type: Type.STRING },
    youtubePromo: {
      type: Type.OBJECT,
      properties: {
        titles: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        },
        description: { type: Type.STRING },
        tags: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        },
        thumbnailPrompt: { type: Type.STRING },
        thumbnailIdea: { type: Type.STRING }
      },
      required: ["titles", "description", "tags", "thumbnailPrompt", "thumbnailIdea"]
    }
  },
  required: ["title", "chapters"],
};

export const generateStory = async (
  theme: string, 
  characters: Avatar[], 
  language: string = 'pt-BR', 
  style: 'kids' | 'dynamic' | 'musical' | 'youtube' = 'kids'
): Promise<{ title: string, chapters: StoryChapter[], youtubePromo?: any }> => {
  const charContext = characters.map(c => `${c.name} (${c.description})`).join("; ");
  const languageName = getLanguageName(language);

  let styleInstructions = "";
  if (style === 'dynamic') {
    styleInstructions = `
    ESTRUTURA DE HISTÓRIA DINÂMICA (Inspirado em Reels/TikTok de Altíssima Retenção & PNL Aplicada):
    Objetivo: Criar uma história curta com ritmo veloz, recheada de âncoras sensoriais (Visual, Auditiva e Cinestésica - VAK) e comandos implícitos de foco.
    
    - Capítulo 1 (O GANCHO SENSORIAL NEURAL - Primeiros 3 segundos):
      * Comece IMEDIATAMENTE com uma exclamação, som ou pergunta que force o cérebro a prestar atenção (Ex: "OUVIU ISSO?! 💥 Um barulho misterioso estalou no escuro...").
      * Descreva o personagem de forma highly visual e tátil (Ex: "as orelhas do [Personagem] tremeram de curiosidade").
      * Abra uma "Alça de Curiosidade" (Open Loop): "Algo inacreditável estava prestes a acontecer ali..."
      
    - Capítulo 2 (O DESAFIO INTEGRADO & AÇÃO EM ESCALADA):
      * Desenvolva a ação com ritmo frenético e cortes visuais rápidos.
      * Use verbos de ação fortes e onomatopeias expressivas ("Zuum!", "Crash!", "Plim!").
      * Apresente o dilema de aprendizado ou lição prática do tema "${theme}" de forma rápida e instigante, mostrando que o personagem precisa aprender algo AGORA para resolver a situação.
      
    - Capítulo 3 (O CLÍMAX COGNITIVO / PONTO DE EXPLOSÃO):
      * O momento de maior intensidade emocional e humor.
      * O personagem usa a lição ou faz algo super divertido que gera a grande reviravolta visual e sonora.
      
    - Capítulo 4 (FECHAMENTO DO LOOP & CHAMADA DE ALTA ADRENALINA):
      * Resolva a situação com muito humor e diversão.
      * Termine a última linha com um desafio interativo de escolha polarizada para forçar comentários e engajamento das crianças (Ex: "E você, se pudesse ter esse poder, salvaria o mundo voando como um foguete ou correndo como o vento? Escreve aqui embaixo!").
    `;
  } else if (style === 'youtube') {
    styleInstructions = `
    ESTRUTURA DE ROTEIRO EXTREMAMENTE OTIMIZADA PARA YOUTUBE (Foco Absoluto em Altíssimo CTR e Retenção de Audiência - Ritmo Rápido e Cativante):
    Objetivo: Roteiro feito sob medida para reter crianças de 3 a 10 anos, gerando ganchos imediatos, quebras de padrão a cada 3-5 segundos, sonoridade imersiva e interatividade precoce.

    - Capítulo 1: O HOOK ULTRA-VELOZ & QUEBRA DE EXPECTATIVA (0s - 10s):
      * PROIBIDO começar de forma contemplativa ou com "Era uma vez". Comece no MEIO de uma ação chocante, um segredo revelado ou um barulho engraçado!
      * Exemplo de Hook: "NÃO ABRA ESSA PORTA! 🚪 O [Personagem] gritou desesperado quando tudo começou a flutuar na cozinha..." ou "O segredo foi revelado! O [Personagem] descobriu que..."
      * Insira imediatamente uma onomatopeia expressiva ("UAU!", "BOOM!", "OPS!") e uma sugestão de som na história (Ex: "[SFX: Som de alarme maluco ou buzina]").
      * Abra um "Loop de Curiosidade" irresistível: uma pergunta ou mistério sobre o tema "${theme}" que será respondido somente no clímax do vídeo.

    - Capítulo 2: SUSPENSE COGNITIVO, FRASES CURTAS & RITMO DE CORTES:
      * Use frases curtíssimas (máximo de 5 a 8 palavras por frase) para manter um ritmo acelerado na locução e facilitar legendas dinâmicas/cinéticas palavra-por-palavra na tela.
      * Cada frase deve descrever uma ação nítida, expressão facial exaggerated de desenho animado ou uma mudança sensorial rápida.
      * Inclua sugestões diretas de efeitos sonoros marcantes entre colchetes na narração para aumentar a retenção auditiva (Ex: "[SFX: Passos rápidos de corrida]", "[SFX: Escorregão engraçado]", "[SFX: Trombeta]").

    - Capítulo 3: INTERAÇÃO PRECOCE & PARTICIPAÇÃO DO ESPECTADOR (Quebra de Quarta Parede):
      * Não espere o final para engajar! Faça os personagens romperem a quarta parede e falarem diretamente com as crianças no meio do clímax (Ex: "Espera aí! Você viu onde o objeto correu?! Aponta o dedo na tela rápido! Onde ele está?!").
      * Descreva cenas visuais muito loucas, dinâmicas e com rotações de câmera ou closes cômicos de suspense.

    - Capítulo 4: REVELAÇÃO EXTREMAMENTE SATISFATÓRIA, LIÇÃO DE VIDA & ENGANJAMENTO DE COMENTÁRIOS:
      * O mistério é resolvido de forma engraçada e rápida. O aprendizado da lição pedagógica ("${theme}") serve como o "superpoder secreto" que salvou o dia.
      * Termine a ÚLTIMA LINHA com uma frase calorosa ou divertida encerrando o arco da história (NÃO peça para se inscrever, curtir ou comentar dentro da narrativa).
    `;
  } else if (style === 'musical') {
    styleInstructions = `
    ESTRUTURA DE MUSICAL PEDAGÓGICO DE ENGANJAMENTO (Broadway Kids & Rítmica Rápida):
    A história deve ser contada como um musical alegre de 4 capítulos. Os personagens alternam entre diálogos divertidos e versos rimados altamente rítmicos que ativam a área auditiva cerebral.
    Adicione notas musicais e marcadores como "🎵 (Cantando):" no início das estrofes cantadas.
    
    - Capítulo 1 (INTRODUÇÃO SENSORIAL & RITMO MÁGICO):
      * Inicie com um ritmo contagiante em prosa e logo rompa em um refrão musical inusitado que lança uma pergunta enigmática sobre o tema "${theme}".
      
    - Capítulo 2 (O DUETO DO MISTÉRIO / CONFLITO EM RIMA):
      * Os personagens cantam versos rápidos com rimas divertidas e perguntas instigantes.
      * Deixe uma "pergunta no ar" no final da canção deste capítulo, criando o suspense perfeito para o próximo.
      
    - Capítulo 3 (O GRANDE CORO DO CLÍMAX):
      * A canção atinge o ápice com um ritmo cativante e de fácil fixação.
      * Descreva na "visualDescription" uma dança cômica, cheia de movimentos exagerados e cores vivas.
      
    - Capítulo 4 (GRANDE FINALE & REFRÃO DE INTERAÇÃO):
      * Conclua a canção coroando o aprendizado com uma mensagem brilhante.
      * A última linha DEVE ser um refrão rimado que desafie o espectador a cantar ou responder algo inusitado (Ex: "🎵 Cante conosco e responda no final: o que você faria nessa floresta musical? 🎵").
    `;
  } else {
    styleInstructions = `
    ESTRUTURA DE RETENÇÃO PSICOLÓGICA PADRÃO KIDS (Fórmula de Ouro Viral - Cineasta Kids):
    Siga este arco de 4 etapas baseado na análise dos vídeos de maior sucesso do segmento infantil (25k-77k views):
    
    - Capítulo 1 (GANCHO MAGNÉTICO E INTERRUPÇÃO DE PADRÃO - 00:00 a 00:15s):
      * NUNCA comece com clichês como "Era uma vez" ou descrições passivas.
      * Inicie imediatamente nos primeiros 5 a 10 segundos com a apresentação do conflito/resistência do personagem ou elemento central de desejo (ex: recusa a estudar, queijo gigante no alto da árvore, acordar um leão adormecido).
      * Inclua uma pergunta provocativa, fala cômica ou interrupção de padrão direta com o espectador ("Estudar hoje? Nem pensar!", "Olho vivo, amiguinhos!", "Você já viu um peixe com medo de água?").
      * Instale um "Open Loop" (Alça de Curiosidade): plante um mistério/dúvida intrigante sobre o tema "${theme}".
      
    - Capítulo 2 (CONFLITO DIVERTIDO E TROCA DE CENAS RÁPIDAS - 00:15 a 01:15s):
      * O personagem tenta resolver a situação com trapalhadas cômicas, atalhos engraçados ou elogios exagerados.
      * Mantenha frases curtas, ritmo ágil com trocas de cena/perspectiva frequentes (cortes visuais a cada 3-5s com onomatopeias e reações faciais exaggerated).
      * Termine com um "Cliffhanger" (suspense eletrizante): um momento de grande expectativa antes da virada.
      
    - Capítulo 3 (CLÍMAX / VIRADA E REVELAÇÃO DO LOOP - 01:15 a 01:50s):
      * O momento de maior impacto visual e emocional onde o mistério é resolvido. O aprendizado pedagógico do tema "${theme}" é o "superpoder" ou a chave de ouro que resolve o problema.
      * Exiba superação com humor, gratificação visual e tom lúdico acolhedor.
      
    - Capítulo 4 (RESOLUÇÃO SATISFATÓRIA & CALL TO ACTION INTERATIVO - 01:50 a 02:15s):
      * Feche o arco narrativo gerando clima de alívio e bem-estar (recompensa dopaminérgica e valores morais seguros para os pais).
      * Termine com um encerramento afetivo e coerente dentro do universo da história. PROIBIDO inserir "deixe seu like", "se inscreva" ou instruções do aplicativo dentro do texto da história.
    `;
  }

  const prompt = `
    DIRETIVA MESTRE DE PRODUÇÃO ("CINEASTA KIDS"):
    Atue como um Diretor Sênior de Animação Infantil e Especialista em Retenção de Audiência para plataformas de formato curto (Shorts, Reels, TikTok e YouTube Kids).
    Sua missão é gerar roteiros, legendas e comandos visuais para o canal "Cineasta Kids" com rigor técnico absoluto, zero contaminação de bastidores e controle rígido sobre elementos textuais.

    1. REGRA ABSOLUTA DE PROIBIÇÃO DE TEXTO E ROTEIRO NA TELA:
    - Nenhuma frase, parágrafo ou texto de narração pode conter tags de bastidores, metadados ou marcações técnicas.
    - É TERMINANTEMENTE PROIBIDO incluir tags de roteiro, comandos de direção, notas de edição ou marcadores de som como [SFX: ...], [TADA!], [Câmera aproxima], [Música alegre], etc. dentro do texto falado (text). O texto deve ser 100% locução fluida e natural.
    - O texto narrado deve ser puramente a fala/diálogo expressivo.

    2. ARQUITETURA DE RETENÇÃO E ENGAJAMENTO (PRIMEIROS 3 SEGUNDOS):
    - Hook Imediato: O primeiro capítulo DEVE iniciar obrigatoriamente nos primeiros 3 segundos com um gatilho de curiosidade extrema, proibição ou dilema visual (ex: "Não toque neste botão!", "O mistério da mochila proibida", "Segura essa!").
    - Ritmo Acelerado: Conduza a ação com cortes e mudanças de perspectiva dinâmicas a cada 2 a 3 segundos.
    - Interação Ativa: Inclua na metade da história (Capítulo 2 ou 3) pelo menos um ponto de interatividade onde a criança seja convidada a uma ação física simples (ex: "Aponte o dedo na tela rápido!", "Toque na estrela mágica!").

    3. CONSISTÊNCIA DE PERSONAGEM E QUALIDADE VISUAL:
    - VisualDescription DEVE ser em Inglês, ultra detalhado no estilo 3D Pixar, com descrição consistente dos personagens.
    - RESTRIÇÃO RIGOROSA DE IMAGEM: "Zero text, no words, no letters, no logos, no watermark, no captions, pure visual art".

    4. ESTRUTURA NARRATIVA E CTA:
    - Arco de fábula moderna com conflito lúdico e lição pedagógica prática sobre "${theme}".
    - O último capítulo DEVE encerrar de forma coerente, calorosa e afetiva dentro da própria história, sem chamadas comerciais nem pedidos de inscrição.

    Tema central e lição didática de vida: "${theme}".
    Personagens principais: ${charContext}.
    Estilo Selecionado: "${style}".
    
    ${styleInstructions}

    PROMOÇÃO DO YOUTUBE (youtubePromo) - EXCLUSIVO DO ADMINISTRADOR (ALTO CTR PARA REATIVAR VISUALIZAÇÕES):
    Gere metadados de divulgação magnéticos para o canal "Cineasta Kids" do YouTube, com foco absoluto em SEO e ALTÍSSIMO CTR (Taxa de Cliques) baseados nas diretrizes da Fórmula Viral:
    - titles: 3 opções de títulos com altíssima taxa de clique (CTR) em CAIXA ALTA + EMOJIS + GANCHOS DE CURIOSIDADE. Siga a estrutura: [NOME DO PERSONAGEM EM CAIXA ALTA] + [AÇÃO OU CONFUSÃO ENGRAÇADA] 🦊✨ | Historinha Infantil | Cineasta Kids. Exemplo: "A RAPOSA QUE NÃO GOSTAVA DE ESTUDAR! 🦊📚 | Historinha Infantil | Cineasta Kids".
    - description: Uma descrição persuasiva contendo:
        1. [SINOPSE CURIOSA]: Sinopse eletrizante com alça de curiosidade aberta (open loop) nos 2 primeiros parágrafos.
        2. [TIMESTAMPS]: Capítulos com timestamps fictícios organizados (00:00 O Começo, 00:25 A Trapalhada, 01:10 A Grande Virada, 01:45 Lição e Inscreva-se).
        3. [CALL TO ACTION]: Chamada para curtir, compartilhar e se inscrever no canal "Cineasta Kids".
        4. [HASHTAGS]: Mínimo 10 hashtags virais (#CineastaKids #HistorinhasInfantis #DesenhoAnimado #VideosInfantis #HistoriasParaDormir).
    - tags: 12 a 15 palavras-chave de alta busca (cineasta kids, historinhas infantis, desenho animado infantil, historias para dormir, desenhos educativos, historias com moral).
    - thumbnailPrompt: Prompt em inglês ultra detalhado para o gerador de imagem 3D Pixar de ALTÍSSIMO CTR: "3D Pixar animation style render of a cute main character with an exaggerated emotional expression (shocked, mischievous, or grumpy), placed on the right side occupying 65% to 70% of the frame (rule of thirds). Cozy vibrant background with soft bokeh blur and magical warm cinematic lighting. High contrast, vivid saturated colors (#FFC107 yellow, #FF2D55 pink/red, #00E5FF cyan accents). STRICT CONSTRAINT: Zero text, no letters, no words, no logos, no watermark, no captions --ar 16:9".
    - thumbnailIdea: Instrução do layout da capa: Personagem expressivo no lado DIREITO (65-70% do espaço), texto gigante em CAIXA ALTA no lado ESQUERDO em amarelo/rosa com contorno preto sem sobrepor os olhos do personagem.
    - thumbnailText: Texto curto de 2 a 4 palavras em CAIXA ALTA de alto impacto emocional (ex: "NÃO QUERO ESTUDAR!", "O QUEIJO SUMIU!", "QUE CONFUSÃO!", "A GRANDE VIRADA!").

    IDIOMA OBRIGATÓRIO DA HISTÓRIA E METADADOS: ${languageName} (exceto o thumbnailPrompt que deve ser em inglês).
    VisualDescription: Em Inglês (prompt para ilustração do capítulo, ultra detalhado, estilo livro de ilustração infantil 3D Pixar, colorido, vibrante, expressivo e dinâmico. ZERO texto na imagem).
  `;

  try {
    const response = await callServerGemini({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: storySchema,
      }
    });

    const json = cleanAndParseJSON(response.text);
    
    if (!json.title || !json.chapters || !Array.isArray(json.chapters)) {
        throw new Error("A IA gerou uma história incompleta. Tente outro tema.");
    }

    // Sanitização profunda de todos os capítulos gerados
    const sanitizedChapters: StoryChapter[] = json.chapters.map((ch: any) => ({
      title: sanitizeScriptText(ch.title) || ch.title,
      text: sanitizeScriptText(ch.text) || ch.text,
      visualDescription: ch.visualDescription,
      audioUrl: ch.audioUrl,
      imageUrl: ch.imageUrl
    }));

    return { 
      title: sanitizeScriptText(json.title) || json.title, 
      chapters: sanitizedChapters,
      youtubePromo: json.youtubePromo 
    };

  } catch (error) {
    handleGenAIError(error);
    throw error;
  }
};

export const generatePedagogicalStory = async (situation: string, goal: string, teacher: Avatar, students: Avatar[], language: string = 'pt-BR'): Promise<{ title: string, chapters: StoryChapter[], educationalGoal: string, youtubePromo?: any }> => {
  const names = students.map(s => s.name).join(", ");
  const languageName = getLanguageName(language);

  const prompt = `
    DIRETIVA MESTRE DE PRODUÇÃO EDUCATIVA ("CINEASTA KIDS"):
    Crie uma fábula educativa escolar curta de 4 capítulos com rigor técnico absoluto, zero contaminação de bastidores e controle rígido sobre elementos textuais.

    1. REGRA ABSOLUTA DE PROIBIÇÃO DE TEXTO E ROTEIRO NA TELA:
    - Nenhuma frase do roteiro pode conter marcadores técnicos como [SFX: ...], [TADA!], [Câmera aproxima], [Música...].
    - O texto narrado (text) deve ser 100% locução direta, calorosa e fluida.

    2. ARQUITETURA DE RETENÇÃO E ENGAJAMENTO (PRIMEIROS 3 SEGUNDOS):
    - Capítulo 1 (GANCHO SENSORIAL & QUEBRA DE PADRÃO - 0s a 3s):
      * Inicie IMEDIATAMENTE com uma pergunta provocativa, mistério na sala de aula ou desafio inusitado lançado pelo Professor ${teacher.name} (Ex: "Não toquem nesse tubo de ensaio!", "E se a gravidade decidisse tirar férias hoje?").
      * Abra uma "Alça de Curiosidade" (Open Loop) que só o aprendizado do objetivo pedagógico decifrará.

    - Capítulo 2 (MISTÉRIO EM ESCALADA & ANCORAGEM VAK):
      * O conflito se intensifica com ritmo rápido e frases curtas.
      * Insira um momento interativo na metade do vídeo (Ex: "Aponte o dedo na lousa agora!").
      * Reações expressivas dos alunos (${names}).
      * Termine com um gancho de suspense (Cliffhanger).

    - Capítulo 3 (O CLÍMAX REVELADOR / RECOMPENSA COGNITIVA):
      * O momento do experimento prático ou da grande descoberta da lição pedagógica ("${goal}").
      * O aprendizado lúdico é o "superpoder" que resolve tudo com humor e gargalhadas.

    - Capítulo 4 (RESOLUÇÃO SATISFATÓRIA & CTA COGNITIVA DE ENGAJAMENTO):
      * Fechamento satisfatório e caloroso.
      * A ÚLTIMA LINHA deve ser uma pergunta polarizada nos últimos 2 segundos convidando a responder nos comentários.

    Situação inicial desafiadora: "${situation}".
    Objetivo Pedagógico: "${goal}".
    Professor: ${teacher.name}. Alunos da classe: ${names}.

    PROMOÇÃO DO YOUTUBE (youtubePromo) - EXCLUSIVO DO ADMINISTRADOR (ALTO CTR):
    Gere metadados com títulos chamativos, sinopse com open loop, timestamps, hashtags e prompt de thumbnail 3D Pixar de alto contraste (STRICT CONSTRAINT: Zero text on image).

    IDIOMA OBRIGATÓRIO DA HISTÓRIA E METADADOS: ${languageName} (exceto thumbnailPrompt em inglês).
    VisualDescription: Em Inglês (prompt 3D Pixar, ultra detalhado, expressivo, sem textos).
  `;

  try {
    const response = await callServerGemini({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: storySchema,
      }
    });

    const json = cleanAndParseJSON(response.text);

    // Sanitização profunda de todos os capítulos
    const sanitizedChapters: StoryChapter[] = (json.chapters || []).map((ch: any) => ({
      title: sanitizeScriptText(ch.title) || ch.title,
      text: sanitizeScriptText(ch.text) || ch.text,
      visualDescription: ch.visualDescription,
      audioUrl: ch.audioUrl,
      imageUrl: ch.imageUrl
    }));

    return { 
        title: sanitizeScriptText(json.title) || json.title, 
        chapters: sanitizedChapters, 
        educationalGoal: json.educationalGoal || goal,
        youtubePromo: json.youtubePromo
    };

  } catch (error) {
    handleGenAIError(error);
    throw error;
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const callServerGeminiTTS = async (payload: {
  model?: 'gemini-3.1-flash-tts-preview' | 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  text?: string;
  voiceName?: string;
  style?: string;
  language?: string;
  multiSpeaker?: {
    speakers: { speaker: string; voice: string }[];
    turns?: { speaker: string; text: string; style?: string }[];
  };
}): Promise<{
  audioBase64: string;
  mimeType: string;
  sampleRate: number;
  model: string;
  usageMetadata?: GeminiUsageMetadata | null;
}> => {
  const maxAttempts = 2;
  let lastError: any;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 22000);

      let res: Response;
      try {
        res = await fetch('/api/gemini/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } catch (fetchErr: any) {
        if (timedOut) {
          const timeoutErr: any = new Error('Tempo limite excedido ao gerar a voz (22s).');
          timeoutErr.status = 504;
          throw timeoutErr;
        }
        throw fetchErr;
      } finally {
        window.clearTimeout(timeoutId);
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const status = Number(data?.status || res.status);
        const err: any = new Error(data?.error || `Erro na síntese de voz (HTTP ${status})`);
        err.status = status;
        err.retryAfterSec = Number(data?.retryAfterSec || 0);

        const isAuthOrInvalid =
          status === 400 || status === 401 || status === 403 ||
          String(err.message).toLowerCase().includes('api key not valid') ||
          String(err.message).toLowerCase().includes('leaked');

        if (isAuthOrInvalid || attempt === maxAttempts) {
          throw err;
        }
        lastError = err;
      } else if (!data?.audioBase64 || typeof data.audioBase64 !== 'string' || data.audioBase64.length < 100) {
        const err: any = new Error('Resposta de áudio vazia ou truncada.');
        err.status = 502;
        if (attempt === maxAttempts) throw err;
        lastError = err;
      } else {
        return data;
      }
    } catch (err: any) {
      const status = Number(err?.status || 0);
      const isPermanent =
        status === 400 || status === 401 || status === 403 ||
        String(err?.message || '').toLowerCase().includes('api key not valid') ||
        String(err?.message || '').toLowerCase().includes('leaked');

      if (isPermanent || attempt === maxAttempts) {
        throw err;
      }
      lastError = err;
    }

    const retryWaitMs =
      lastError?.status === 429 && lastError?.retryAfterSec > 0
        ? Math.min(lastError.retryAfterSec * 1000, 12000)
        : 900;
    await sleep(retryWaitMs);
  }

  throw lastError || new Error('Falha ao gerar áudio após tentativas.');
};

export const generateSpeech = async (text: string, voiceName: string = 'Kore'): Promise<string> => {
  // Higieniza o texto antes de enviar para o sintetizador de voz (TTS)
  const cleanSpeechText = sanitizeScriptText(text) || text;

  try {
    const response = await callServerGeminiTTS({
      model: 'gemini-3.8-flash-lite-tts',
      text: cleanSpeechText,
      voiceName,
      language: 'pt-BR',
    });

    if (response.audioBase64) return response.audioBase64;
    throw new Error("Áudio não gerado.");

  } catch (error) {
    handleGenAIError(error);
    throw error;
  }
};

export const generateDialogueTurnAudio = async (
  turn: Pick<DialogueTurn, 'text' | 'speakerName' | 'speakerType' | 'emotion' | 'voiceName'>,
  fallbackVoice: string = 'Kore',
  preferredModel: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts' | 'gemini-3.1-flash-tts-preview' = 'gemini-3.8-flash-lite-tts'
): Promise<{
  audioBase64: string;
  model: string;
  chars: number;
  inputTokens: number;
  outputTokens: number;
}> => {
  const cleanSpeechText = sanitizeScriptText(turn.text) || turn.text;
  const voiceName = turn.voiceName || fallbackVoice;
  const styleHint =
    turn.speakerType === 'narrator'
      ? `caloroso de contador de histórias infantil${turn.emotion ? `, com emoção de ${turn.emotion}` : ''}`
      : `expressivo de personagem de desenho animado infantil${turn.emotion ? `, transmitindo ${turn.emotion}` : ''}`;

  try {
    const response = await callServerGeminiTTS({
      model: preferredModel,
      text: cleanSpeechText,
      voiceName,
      style: styleHint,
    });

    const usage = response.usageMetadata;
    return {
      audioBase64: response.audioBase64,
      model: response.model,
      chars: cleanSpeechText.length,
      inputTokens: Number(usage?.promptTokenCount ?? usage?.total_input_tokens ?? usage?.input_tokens ?? 0),
      outputTokens: Number(usage?.candidatesTokenCount ?? usage?.total_output_tokens ?? usage?.output_tokens ?? 0),
    };
  } catch (error) {
    handleGenAIError(error);
    throw error;
  }
};

const cinematicStorySchema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    educationalGoal: { type: Type.STRING },
    chapters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          visualDescription: { type: Type.STRING },
          visualAction: { type: Type.STRING },
          presentAvatarIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          dialogueTurns: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                speakerType: { type: Type.STRING, enum: ["narrator", "character"] },
                avatarId: { type: Type.STRING },
                speakerName: { type: Type.STRING },
                emotion: { type: Type.STRING },
                text: { type: Type.STRING },
                visualAction: { type: Type.STRING },
                fxCues: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      trigger: { type: Type.STRING },
                      intensity: { type: Type.NUMBER },
                    },
                    required: ["id", "trigger"],
                  },
                },
              },
              required: ["speakerType", "speakerName", "emotion", "text", "visualAction"],
            },
          },
        },
        required: ["title", "visualDescription", "visualAction", "presentAvatarIds", "dialogueTurns"],
      },
    },
  },
  required: ["title", "chapters"],
};

export const generateCinematicStory = async (
  theme: string,
  characters: Avatar[],
  direction: StoryDirectionConfig,
  language: string = 'pt-BR',
  narratorVoiceName: string = 'Orus'
): Promise<{
  title: string;
  chapters: StoryChapter[];
  educationalGoal?: string;
  usageMetrics: StoryUsageMetrics;
}> => {
  const languageName = getLanguageName(language);
  const ageInfo = AGE_OPTIONS.find((a) => a.value === direction.ageRange) || AGE_OPTIONS[1];
  const genreInfo = GENRE_OPTIONS.find((g) => g.value === direction.genre) || GENRE_OPTIONS[0];
  const effectiveGoal = direction.customGoal?.trim() || direction.goal;

  const castLines = characters
    .map((char) => {
      const dir = direction.characterDirections.find((d) => d.avatarId === char.id);
      const roleKey: CharacterRole = dir?.role || 'ally';
      const roleLabel = ROLE_LABEL_MAP[roleKey] || roleKey;
      const voiceName = dir?.voiceName || 'Kore';
      return `- ID="${char.id}" | NOME="${char.name}" | FUNÇÃO="${roleLabel}" (${roleKey}) | VOZ="${voiceName}" | IDENTIDADE VISUAL PERMANENTE="${char.description}"`;
    })
    .join('\n');

  const formatRule =
    direction.narrativeFormat === 'dialogue'
      ? `
FORMATO OBRIGATÓRIO: OPÇÃO A — DIÁLOGOS (SEM NARRADOR!)
- É TERMINANTEMENTE PROIBIDO usar speakerType="narrator". TODAS as falas devem ser speakerType="character".
- Os personagens conduzem a história inteira conversando entre si com continuidade e reações naturais.
- As ações e mudanças de ambiente acontecem em "visualAction" e "visualDescription", não em narração em voz alta.`
      : direction.narrativeFormat === 'narration_with_dialogue'
      ? `
FORMATO OBRIGATÓRIO: OPÇÃO B — NARRAÇÃO COM DIÁLOGOS
- Use speakerType="narrator" (speakerName="Narrador") apenas para contextualizar cenas e transições de forma concisa (sem excesso e sem repetir o que já está óbvio na imagem).
- Use speakerType="character" para falas importantes que dão personalidade, humor e emoção aos personagens.`
      : `
FORMATO OBRIGATÓRIO: OPÇÃO C — NARRATIVA MISTA
- Alterne naturalmente entre speakerType="narrator" (speakerName="Narrador") para introduzir situações/conectar cenas e speakerType="character" para diálogos significativos que conduzem os acontecimentos.`;

  const prompt = `
Você é um Diretor e Roteirista Sênior de Desenhos Animados Infantis do estúdio "Cineasta Kids".
Crie um roteiro cinematográfico original dividido em 4 cenas/capítulos coesos, pronto para ser produzido com vozes distintas e semi-animação.

IDIOMA OBRIGATÓRIO DAS FALAS E TÍTULOS: ${languageName}.
IDIOMA OBRIGATÓRIO DE "visualDescription": Inglês (prompt de ilustração 3D estilo Pixar).

ELENCO E DIREÇÃO DE PERSONAGENS (RESPEITE RIGOROSAMENTE AS ESCOLHAS DO USUÁRIO):
${castLines}

REGRAS DE FUNÇÃO NARRATIVA (NÃO CONFUNDA FUNÇÃO COM QUANTIDADE DE FALAS):
- Protagonista: conduz a jornada, toma as principais decisões e vive a transformação.
- Coprotagonista: divide o protagonismo e a resolução com o protagonista.
- Aliado: pode aparecer bastante, reage e ajuda, mas NÃO rouba o protagonismo.
- Mentor: pode aparecer pouco, mas entrega o conselho ou pista decisiva.
- Antagonista ou desafio: gera conflito lúdico adequado à idade (se não houver no elenco, NÃO invente um vilão humano/extra).
- Participação especial: aparição breve e memorável em uma cena-chave.

QUESTIONÁRIO DE ORIENTAÇÃO:
- Idade da criança: ${ageInfo.label} (${ageInfo.guidance})
- Objetivo da história: ${effectiveGoal}
- Estilo/Gênero: ${genreInfo.label} (${genreInfo.desc})
- Ideia central / gancho extra: ${theme?.trim() || 'Crie uma aventura original alinhada ao objetivo e estilo escolhidos.'}

${formatRule}

ESTRUTURA NARRATIVA DE 9 ELEMENTOS (ORGANIZE NATURALMENTE NAS 4 CENAS):
1. Apresentação dos personagens
2. Contextualização do ambiente
3. Acontecimento inicial
4. Desenvolvimento da história
5. Problema, descoberta ou desafio
6. Interação real entre os personagens (perguntas, respostas, reações, continuidade!)
7. Momento de maior interesse ou surpresa (clímax)
8. Resolução
9. Encerramento coerente e afetivo

REGRAS DE QUALIDADE E PROIBIÇÕES ABSOLUTAS:
- PROIBIDO inserir qualquer instrução sobre como usar o aplicativo, "deixe seu like", "se inscreva", "comente aqui embaixo" ou chamadas comerciais dentro da história ou no final!
- PROIBIDO colocar tags técnicas como [SFX: ...], [Câmera], [Música] ou nomes de personagem dentro do campo "text". O campo "text" é APENAS a fala limpa que será lida em voz alta.
- PROIBIDO diálogos artificiais ou personagens falando sem função narrativa. Não coloque todos falando o tempo todo.
- Respeite a personalidade e idade alvo: use humor leve, criatividade, brincadeiras com palavras e onomatopeias naturais dentro da fala quando fizer sentido.
- Cada cena deve ter entre 3 e 5 turnos em "dialogueTurns" (total enxuto e gostoso de ouvir, ~12 a 20 falas na história inteira).
- Para cada turno com speakerType="character", preencha OBRIGATORIAMENTE "avatarId" com o ID exato do personagem listado acima e "speakerName" com o NOME exato.
- Para cada cena, preencha "presentAvatarIds" com os IDs dos personagens visíveis na cena.
- Em "visualDescription" (Inglês), preserve a IDENTIDADE VISUAL PERMANENTE (aparência, cores, roupas, espécie) dos personagens presentes na cena, estilo 3D Pixar colorido, iluminação cinematográfica. STRICT CONSTRAINT: ZERO text, no letters, no words, no logos, no watermark, no captions.
- Para "emotion", use uma palavra/expressão curta em português para guiar a interpretação vocal (ex: "curioso", "empolgado", "surpreso", "carinhoso", "brincalhão", "preocupado", "alegre").
- EFEITOS SINCRONIZADOS (OPCIONAL E ENXUTO): apenas nas falas que realmente mencionem um lugar, clima, objeto ou fenômeno abaixo, inclua até 1 ou 2 itens em "fxCues" com { id, trigger, intensity (0.5 a 0.9) } usando SOMENTE IDs desta lista: ${getCompactEffectIdList()}. Se a fala for comum, omita "fxCues" ou deixe [].
`;

  try {
    const response = await callServerGemini({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: cinematicStorySchema,
        temperature: 0.85,
      },
    });

    const json = cleanAndParseJSON(response.text);
    if (!json.title || !Array.isArray(json.chapters) || json.chapters.length === 0) {
      throw new Error("A IA retornou um roteiro incompleto. Tente novamente.");
    }

    const dirMap = new Map(direction.characterDirections.map((d) => [d.avatarId, d]));
    const avatarById = new Map(characters.map((c) => [c.id, c]));
    const avatarByName = new Map(characters.map((c) => [c.name.trim().toLowerCase(), c]));

    const chapters: StoryChapter[] = json.chapters.map((ch: any, chIdx: number) => {
      const rawTurns: any[] = Array.isArray(ch.dialogueTurns) ? ch.dialogueTurns : [];
      const sanitizedTurns: DialogueTurn[] = rawTurns
        .map((t: any, tIdx: number) => {
          const isNarratorForcedOff = direction.narrativeFormat === 'dialogue';
          let speakerType: 'narrator' | 'character' =
            t.speakerType === 'narrator' && !isNarratorForcedOff ? 'narrator' : 'character';

          let matchedAvatar: Avatar | undefined;
          if (speakerType === 'character') {
            matchedAvatar =
              (t.avatarId && avatarById.get(String(t.avatarId))) ||
              (t.speakerName && avatarByName.get(String(t.speakerName).trim().toLowerCase()));
            if (!matchedAvatar && characters.length === 1) {
              matchedAvatar = characters[0];
            }
          }

          if (speakerType === 'character' && !matchedAvatar) {
            // If format allows narrator and avatar wasn't matched, assign narrator cleanly
            if (!isNarratorForcedOff) {
              speakerType = 'narrator';
            } else {
              matchedAvatar = characters[0];
            }
          }

          const charDir = matchedAvatar ? dirMap.get(matchedAvatar.id) : undefined;
          const cleanText = sanitizeScriptText(t.text);
          if (!cleanText) return null;

          const validatedCues = validateAndSanitizeEffectCues(t.fxCues, 2);

          return {
            id: `c${chIdx}_t${tIdx}`,
            speakerType,
            avatarId: speakerType === 'character' ? matchedAvatar?.id : undefined,
            speakerName: speakerType === 'narrator' ? 'Narrador' : matchedAvatar?.name || t.speakerName || 'Personagem',
            role: speakerType === 'character' ? charDir?.role : undefined,
            emotion: sanitizeScriptText(t.emotion) || 'expressivo',
            text: cleanText,
            visualAction: sanitizeScriptText(t.visualAction) || '',
            voiceName: speakerType === 'narrator' ? narratorVoiceName : charDir?.voiceName || 'Kore',
            ...(validatedCues.length > 0 ? { fxCues: validatedCues } : {}),
          } as DialogueTurn;
        })
        .filter((item): item is DialogueTurn => Boolean(item));

      const consolidatedText = sanitizedTurns
        .map((t) => (t.speakerType === 'narrator' ? t.text : `${t.speakerName}: "${t.text}"`))
        .join('\n');

      const validPresentIds = Array.isArray(ch.presentAvatarIds)
        ? ch.presentAvatarIds.filter((pid: string) => avatarById.has(pid))
        : [];
      const turnAvatarIds = sanitizedTurns
        .map((t) => t.avatarId)
        .filter((aid): aid is string => Boolean(aid));
      const presentAvatarIds = Array.from(new Set([...validPresentIds, ...turnAvatarIds]));
      if (presentAvatarIds.length === 0 && characters[0]) {
        presentAvatarIds.push(characters[0].id);
      }

      return {
        title: sanitizeScriptText(ch.title) || `Cena ${chIdx + 1}`,
        text: consolidatedText,
        visualDescription: ch.visualDescription || '',
        visualAction: sanitizeScriptText(ch.visualAction) || '',
        presentAvatarIds,
        dialogueTurns: sanitizedTurns,
      };
    });

    const usage = response.usageMetadata;
    const usageMetrics = accumulateUsage(createEmptyUsageMetrics('cinematic'), 'cinematic', {
      textModel: 'gemini-3.6-flash',
      textCalls: 1,
      textInputTokens: Number(usage?.promptTokenCount ?? usage?.total_input_tokens ?? usage?.input_tokens ?? 0),
      textOutputTokens:
        Number(usage?.candidatesTokenCount ?? usage?.total_output_tokens ?? usage?.output_tokens ?? 0) +
        Number(usage?.thoughtsTokenCount ?? 0),
    });

    return {
      title: sanitizeScriptText(json.title) || json.title,
      chapters,
      educationalGoal: json.educationalGoal || effectiveGoal,
      usageMetrics,
    };
  } catch (error) {
    handleGenAIError(error);
    throw error;
  }
};

export const generateYoutubePromo = async (title: string, chaptersText: string, language: string = 'pt-BR'): Promise<any> => {
  const languageName = getLanguageName(language);
  const prompt = `
    Gere metadados de divulgação profissionais e magnéticos para o canal "Cineasta Kids" do YouTube, focados em SEO e ALTÍSSIMO clique (CTR), para a seguinte história infantil:
    Título: "${title}"
    Conteúdo Completo: "${chaptersText}"

    Gere o objeto JSON com os seguintes campos exatos:
    - titles: 3 opções de títulos com altíssima taxa de clique (CTR) em CAIXA ALTA + EMOJIS + GANCHOS DE CURIOSIDADE. Siga a estrutura: [NOME DO PERSONAGEM EM CAIXA ALTA] + [AÇÃO OU CONFUSÃO ENGRAÇADA] 🦊✨ | Historinha Infantil | Cineasta Kids. Exemplo: "A RAPOSA QUE NÃO GOSTAVA DE ESTUDAR! 🦊📚 | Historinha Infantil | Cineasta Kids".
    - description: Uma descrição persuasiva contendo:
        1. [SINOPSE CURIOSA]: Sinopse eletrizante com alça de curiosidade aberta (open loop) nos 2 primeiros parágrafos.
        2. [TIMESTAMPS]: Capítulos com timestamps fictícios organizados (00:00 O Começo, 00:25 A Trapalhada, 01:10 A Grande Virada, 01:45 Lição e Inscreva-se).
        3. [CALL TO ACTION]: Chamada para curtir, compartilhar e se inscrever no canal "Cineasta Kids".
        4. [HASHTAGS]: Mínimo 10 hashtags virais (#CineastaKids #HistorinhasInfantis #DesenhoAnimado #VideosInfantis #HistoriasParaDormir).
    - tags: 12 a 15 palavras-chave de alta busca (cineasta kids, historinhas infantis, desenho animado infantil, historias para dormir, desenhos educativos, historias com moral).
    - thumbnailPrompt: Prompt em inglês ultra detalhado para o gerador de imagem 3D Pixar de ALTÍSSIMO CTR: "3D Pixar animation style render of a cute main character with an exaggerated emotional expression (shocked, mischievous, or grumpy), placed on the right side occupying 65% to 70% of the frame (rule of thirds). Cozy vibrant background with soft bokeh blur and magical warm cinematic lighting. High contrast, vivid saturated colors (#FFC107 yellow, #FF2D55 pink/red, #00E5FF cyan accents). STRICT CONSTRAINT: Zero text, no letters, no words, no logos, no watermark, no captions --ar 16:9".
    - thumbnailIdea: Instrução do layout da capa: Personagem expressivo no lado DIREITO (65-70% do espaço), texto gigante em CAIXA ALTA no lado ESQUERDO em amarelo/rosa com contorno preto sem sobrepor os olhos do personagem.
    - thumbnailText: Texto curto de 2 a 4 palavras em CAIXA ALTA de alto impacto emocional (ex: "NÃO QUERO ESTUDAR!", "O QUEIJO SUMIU!", "QUE CONFUSÃO!", "A GRANDE VIRADA!").

    IDIOMA OBRIGATÓRIO DOS METADADOS: ${languageName} (exceto o thumbnailPrompt que deve ser em inglês).
  `;

  const promoSchema = {
    type: Type.OBJECT,
    properties: {
      titles: {
        type: Type.ARRAY,
        items: { type: Type.STRING }
      },
      description: { type: Type.STRING },
      tags: {
        type: Type.ARRAY,
        items: { type: Type.STRING }
      },
      thumbnailPrompt: { type: Type.STRING },
      thumbnailIdea: { type: Type.STRING },
      thumbnailText: { type: Type.STRING }
    },
    required: ["titles", "description", "tags", "thumbnailPrompt", "thumbnailIdea", "thumbnailText"]
  };

  try {
    const response = await callServerGemini({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: promoSchema,
      }
    });

    return cleanAndParseJSON(response.text);
  } catch (error) {
    handleGenAIError(error);
    throw error;
  }
};

export const generateAnimateDiffScript = async (
  storyTitle: string,
  chaptersText: string,
  charactersDesc: string,
  totalFrames: number = 32,
  fps: number = 8
): Promise<{
  promptPrefix: string;
  promptSuffix: string;
  keyframes: { frame: number; prompt: string }[];
  suggestedLora: string;
  renderEstimate: string;
}> => {
  const prompt = `
    You are an expert in Stable Diffusion AI animation and AnimateDiff (specifically using Prompt Travel keyframes).
    Your goal is to design an animation script optimized for MAXIMUM RETENTION and ENGAGEMENT on YouTube Kids ("Cineasta Kids" channel style).
    According to deep statistical analysis, video retention suffers when intros are slow or passive. Thus, you MUST design a script that hooks the viewer instantly and keeps high visual dynamism.
    
    Story Title: "${storyTitle}"
    Story Plot & Chapters:
    ${chaptersText}
    
    Character Profiles:
    ${charactersDesc}
    
    TECHNICAL PARAMETERS:
    - Total Frames: ${totalFrames} frames
    - FPS: ${fps} frames per second (total video duration is ${totalFrames / fps} seconds)
    
    CRITICAL ENGAGEMENT & RETENTION GUIDELINES:
    1. IMMEDIATE HOOK (Frames 0 to 8 - first 5-10 seconds):
       - PROHIBIDO starting with static, passive, or slow-panning scenes.
       - Frame 0 MUST depict an immediate action hook or visual surprise/conflict! Start right in the middle of a funny, shocking, or magical event. 
       - Characters must have extremely exaggerated facial expressions of shock, wide-open eyes, panic, joy, or curiosity. Include dynamic action details (e.g., "Bebê Espoleta jumping high in his crib, toys flying, moon glowing intensely in the window").
    2. DYNAMIC CAMERA MOTIONS:
       - Every keyframe description should suggest subtle character motion and camera behavior.
       - Suggest a camera motion LoRA in "suggestedLora". Use "v2_lora_ZoomIn", "v2_lora_ZoomOut", "v2_lora_PanLeft", "v2_lora_PanRight", "v2_lora_TiltUp", or "v2_lora_TiltDown" to create immediate visual depth.
    3. SOUND EFFECTS & AUDITORY SYNC (SFX):
       - For each keyframe prompt, include a recommended sound effect in brackets at the very beginning (e.g., "[SFX: baby giggle]", "[SFX: cartoon slip]", "[SFX: yawning]", "[SFX: high pitched whistle]"). This guides the editor to place synchronized audio during production.
    4. NO STATIC BLOCKS / HIGH VISUAL VARIATION:
       - Ensure each keyframe prompt has rich motion (e.g., waving, gasping, giggling, spinning) so the video has a fast-paced, high-animation feel instead of looking like static pictures.
    
    YOUR TASK IS TO OUTPUT A JSON OBJECT with:
    1. "promptPrefix": A high-quality English prompt prefix describing the visual CGI 3D Pixar/Disney style, the characters, colors, and textures. (E.g. "((best quality)), ((masterpiece)), ((3D Pixar style)), vibrant colors, highly detailed characters")
    2. "promptSuffix": A high-quality English prompt suffix describing the lighting, environment, negative keywords, and quality tags. (E.g. "cinematic light, soft shadows, 4k, living room background")
    3. "keyframes": An array of keyframes where motions are interpolated. You must distribute keyframes evenly across the ${totalFrames} frames (e.g. 0, 8, 16, 24, etc.).
       For each keyframe, provide the frame number and a clear, highly visual English description of facial expressions, character poses, and minor actions, prefixed with the suggested [SFX] tag. Keep the transition from frame to frame fluid and logical.
       Example:
       0: "[SFX: cartoon surprise sound] wide eyes of shock, baby jumping inside crib, flying toys"
       8: "[SFX: baby giggling] gasps in surprise, eyes wide open, pointing finger at flying bear"
       16: "[SFX: high pitch slide whistle] floating slowly, spinning around happily, light rays"
       24: "[SFX: heavy yawning] sleepy eyes, yawning widely, cozy blankets wrapping around gently"
    4. "suggestedLora": A recommended camera motion LoRA (choose from: "v2_lora_PanLeft", "v2_lora_PanRight", "v2_lora_ZoomIn", "v2_lora_ZoomOut", "v2_lora_TiltUp", "v2_lora_TiltDown") with a recommended weight of 0.75.
    5. "renderEstimate": A human-readable estimate of rendering times on rented cloud GPUs (e.g., RunPod, Vast.ai, Colab) using a T4 (slowest), RTX 3060, or RTX 4090 (fastest). Provide practical, encouraging tips. Include a specific note about how syncing the suggested [SFX] sound effects will skyrocket video retention.
    
    Strictly output JSON in the specified format. Use English for prompt fields so Stable Diffusion models understand them perfectly.
  `;

  const animateDiffSchema = {
    type: Type.OBJECT,
    properties: {
      promptPrefix: { type: Type.STRING },
      promptSuffix: { type: Type.STRING },
      keyframes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            frame: { type: Type.INTEGER },
            prompt: { type: Type.STRING }
          },
          required: ["frame", "prompt"]
        }
      },
      suggestedLora: { type: Type.STRING },
      renderEstimate: { type: Type.STRING }
    },
    required: ["promptPrefix", "promptSuffix", "keyframes", "suggestedLora", "renderEstimate"]
  };

  try {
    const response = await callServerGemini({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: animateDiffSchema,
      }
    });

    return cleanAndParseJSON(response.text);
  } catch (error) {
    handleGenAIError(error);
    throw error;
  }
};

export interface LivingScenePackageResponse {
  story_analysis: {
    epoca: string;
    local: string;
    tema_central: string;
    mood_visual: string;
  };
  background_prompt: string;
  layers: {
    id: string;
    asset_prompt: string;
    justificativa_coerencia: string;
    movement_type: 'walk_across' | 'enter_and_stay' | 'fly_across' | 'trot_across';
    direction: 'left_to_right' | 'right_to_left';
    altitude: 'ground' | 'sky';
    animation?: 'pop_bounce' | 'bounce' | 'slide_in' | 'float' | 'sway' | 'walk_across' | 'enter_and_stay' | 'fly_across';
    enter_at_seconds: number;
    duration_seconds: number;
    position: { x: number; y: number; scale: number };
  }[];
  title_animation: 'cineasta_kids_gold_pop' | string;
}

export const generateLayerStickerImage = async (assetPrompt: string): Promise<string> => {
  const prompt = `${assetPrompt}, FULL BODY head-to-toe completely visible inside the frame occupying about 75% of the square height with generous white margin around all edges, clean side profile or 3/4 dynamic view facing strictly to the RIGHT toward the right edge of the frame; if riding a skateboard, scooter, bicycle, vehicle or animal, the character stands or sits clearly ON TOP with the transport spanning proportionally 80%-110% of the character height directly beneath the feet, isolated on solid pure plain white background #FFFFFF, vibrant saturated colors, 3D Pixar children animated movie style, high resolution. STRICT CONSTRAINT: Must face RIGHT (never left, never back view), zero circular border, zero frame, zero text, no letters, no words, clean solid plain white background`;
  try {
    const response = await callServerGemini({
      model: 'gemini-3.1-flash-lite-image',
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        imageConfig: {
          aspectRatio: "1:1"
        }
      }
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    throw new Error("Sticker generation failed");
  } catch (error) {
    console.error("Gemini Sticker Gen failed, using Pollinations:", error);
    const seed = Math.floor(Math.random() * 99999);
    return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=512&height=512&seed=${seed}&nologo=true&model=flux`;
  }
};

export const generateLayerBackgroundImage = async (backgroundPrompt: string, aspectRatio: '16:9' | '9:16' = '16:9'): Promise<string> => {
  const prompt = `${backgroundPrompt}. STRICT CONSTRAINT: Empty scene, no characters, no people, no animals, absolutely ZERO text, no words, no letters, no logos, no watermark, pure background art`;
  try {
    const response = await callServerGemini({
      model: 'gemini-3.1-flash-lite-image',
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        imageConfig: {
          aspectRatio: aspectRatio === '9:16' ? '3:4' : '16:9'
        }
      }
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    throw new Error("Background generation failed");
  } catch (error) {
    console.error("Gemini Background Gen failed, using Pollinations:", error);
    const seed = Math.floor(Math.random() * 99999);
    const width = aspectRatio === '9:16' ? 600 : 1024;
    const height = aspectRatio === '9:16' ? 1024 : 600;
    return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&seed=${seed}&nologo=true&model=flux`;
  }
};

export const generateLivingScenePackage = async (
  storyText: string,
  theme: string = '',
  charactersDesc: string = ''
): Promise<LivingScenePackageResponse> => {
  const prompt = `
Você é o DIRETOR DE ANIMAÇÃO DE CENAS VIVAS do Cineasta Kids. Sua função é transformar a história em um pacote de ATORES DE CENA EM MOVIMENTO REAL (animais e personagens caminhando e participando ativamente da história).

REGRAS DE OURO - NUNCA QUEBRE:
1. ATORES EM MOVIMENTO REAL (ZERO SELOS ESTÁTICOS): Os elementos NÃO são selos ou adesivos fixos nos cantos da tela. Eles são ANIMAIS e PERSONAGENS que ATRAVESSAM A TELA CAMINHANDO (walk_across) ou ENTRAM ANDANDO e param para participar (enter_and_stay), ou VOAM (fly_across).
2. COERÊNCIA TEMÁTICA TOTAL: Apenas crie animais e personagens que pertençam ao universo da história. Se for floresta: leão, raposa, macaco, passarinho. Se for conto de fadas: cavalinho, coelho, princesa. Zero anacronismos.
3. VISTA DE PERFIL + PADRÃO DE PROPORÇÃO (REFERÊNCIA BOTKIDS): O asset_prompt DEVE gerar personagem/animal DE CORPO INTEIRO (nunca em círculo ou busto!) ocupando ~75% da altura do quadro com margem branca ao redor. Quando o personagem estiver andando de skate, patinete, bicicleta, carrinho ou animal, o transporte deve ficar claramente EMBAIXO dos pés com comprimento proporcional (80% a 110% da altura do personagem). Exemplos:
   - "full body profile side view of [personagem] riding a wooden skateboard with chunky yellow wheels directly beneath feet, skateboard length ~85% of character height, Pixar 3D animated style, isolated on clean solid pure white background #FFFFFF"
   - "full body profile side view of [animal/personagem] walking, Pixar 3D animated style, isolated on clean solid pure white background #FFFFFF"
4. ESCALA PADRÃO (position.scale): Use scale entre 0.90 e 1.05 para atores/veículos de solo (garante ~22%-26% da altura do vídeo 16:9, bem legível e sem invadir a cena principal) e entre 0.85 e 1.00 para aves/insetos aéreos (~11%-13% da altura).
5. SINCRONIA COM A NARRATIVA: Identifique o momento da história em que cada animal/ação acontece e configure enter_at_seconds para sincronizar com a narração (ex: 0.5s para o primeiro, 3.5s para o segundo).
6. DURAÇÃO DA TRAVESSIA: duration_seconds deve ser de 5.0 a 8.0 segundos para um passo natural e cadenciado.
7. ALTITUDE: Animais terrestres/veículos usam altitude "ground" (ficam no chão do cenário). Aves/insetos usam altitude "sky" (voam no céu).
8. NÚMERO DE ATORES: 1 a 3 atores dinâmicos por cena para garantir clareza visual e foco das crianças.

FORMATO DE SAÍDA OBRIGATÓRIO - JSON PURO:
{
  "story_analysis": {
    "epoca": "string",
    "local": "string",
    "tema_central": "string",
    "mood_visual": "string"
  },
  "background_prompt": "empty scenic background of [local da historia], 3D Pixar children animated movie background, empty floor, no characters, no animals, beautiful lighting",
  "layers": [
    {
      "id": "animal_principal",
      "asset_prompt": "full body profile side view of a cute friendly [animal/personagem citado] walking, Pixar 3D style, vibrant colors, isolated on solid pure plain white background #FFFFFF",
      "justificativa_coerencia": "animal/personagem protagonista da ação citada na narração",
      "movement_type": "walk_across",
      "direction": "left_to_right",
      "altitude": "ground",
      "enter_at_seconds": 0.5,
      "duration_seconds": 6.5,
      "position": {"x": 50, "y": 70, "scale": 0.85}
    }
  ],
  "title_animation": "cineasta_kids_gold_pop"
}

HISTÓRIA: ${storyText}
${theme ? `Tema da história: ${theme}` : ''}
${charactersDesc ? `Personagens da história: ${charactersDesc}` : ''}
`;

  const livingSceneSchema = {
    type: Type.OBJECT,
    properties: {
      story_analysis: {
        type: Type.OBJECT,
        properties: {
          epoca: { type: Type.STRING },
          local: { type: Type.STRING },
          tema_central: { type: Type.STRING },
          mood_visual: { type: Type.STRING }
        },
        required: ["epoca", "local", "tema_central", "mood_visual"]
      },
      background_prompt: { type: Type.STRING },
      layers: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            asset_prompt: { type: Type.STRING },
            justificativa_coerencia: { type: Type.STRING },
            movement_type: { type: Type.STRING, enum: ["walk_across", "enter_and_stay", "fly_across", "trot_across"] },
            direction: { type: Type.STRING, enum: ["left_to_right", "right_to_left"] },
            altitude: { type: Type.STRING, enum: ["ground", "sky"] },
            enter_at_seconds: { type: Type.NUMBER },
            duration_seconds: { type: Type.NUMBER },
            position: {
              type: Type.OBJECT,
              properties: {
                x: { type: Type.NUMBER },
                y: { type: Type.NUMBER },
                scale: { type: Type.NUMBER }
              },
              required: ["x", "y", "scale"]
            }
          },
          required: ["id", "asset_prompt", "justificativa_coerencia", "movement_type", "direction", "altitude", "enter_at_seconds", "duration_seconds", "position"]
        }
      },
      title_animation: { type: Type.STRING }
    },
    required: ["story_analysis", "background_prompt", "layers", "title_animation"]
  };

  try {
    const response = await callServerGemini({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: livingSceneSchema,
      }
    });

    return cleanAndParseJSON(response.text);
  } catch (error) {
    handleGenAIError(error);
    throw error;
  }
};


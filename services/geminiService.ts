
import { Avatar, StoryChapter, LivingSceneConfig, LivingSceneLayer } from "../types";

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

export interface ServerGeminiResponse {
  text?: string;
  candidates?: any[];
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

export const analyzeFaceForAvatar = async (base64Image: string, characterName: string = ''): Promise<string> => {
  try {
    const response = await callServerGemini({
      model: 'gemini-3.6-flash',
      contents: {
        parts: [
          { inlineData: { mimeType: 'image/jpeg', data: base64Image } },
          { text: `Identify and analyze the character, animal, human, or creature shown in this photo/drawing to describe them for a highly detailed 3D animated character (Disney/Pixar style).

CONTEXT & HINTS:
The user named this character: "${characterName}". Use this name as a hint to help identify the creature's species, profession, or role if it matches the visual cues in the image.

ANALYSIS GUIDELINES:
1. DETECT THE SUBJECT SPECIES: Is it a bird, chick (pintinho), rooster, cow, horse, dog, dragon, robot, human child, human adult, or something else? Do not default to a human if it is clearly an animal or fantasy character. If it is an animal, explicitly describe it as that animal (e.g., "a yellow baby chick", "a friendly cow", "a funny long-necked rooster").
2. DESCRIBE KEY VISUAL FEATURES:
   - Body shape, posture, skin/fur/feather textures and colors.
   - Eyes: color, size, shape, expression (e.g., big cartoon eyes, expressive and joyful).
   - Head details: beak, snout, horns, hair, comb (crista), ears.
   - Clothing & Accessories: description of any garments, overalls, hats, glasses, or items they are holding (like paintbrushes, paint palettes, etc.).
3. STYLE & PERSPECTIVE: The description must be optimized for generating a polished, cinematic 3D CGI character.
4. STRICT CONSTRAINT: Zero text, no letters, no words, no logos, no watermark, no captions, clean background without residual prompt text.

Output ONLY a continuous, detailed English description, optimized to be used directly as an image generation prompt. Do NOT include any intro or conversational text.` }
        ]
      }
    });
    return response.text || "Cute cartoon character";
  } catch (error) {
    console.error("AnalyzeFace falhou, usando fallback.", error);
    const strErr = JSON.stringify(error || {}).toLowerCase();
    if (strErr.includes("leaked")) throw error;
    
    return "Happy cartoon character"; 
  }
};

export const generateCaricatureImage = async (description: string): Promise<string> => {
  const prompt = `cute 3d disney pixar character, ${description}, white background, soft lighting, 4k, clean composition. STRICT CONSTRAINT: Absolutely ZERO text, no letters, no words, no logos, no watermark, no captions, pure visual art`;
  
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
    throw new Error("Image generation failed");
  } catch (error) {
    console.error("Gemini Image Gen failed:", error);
    const seed = Math.floor(Math.random() * 99999);
    return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=800&height=800&seed=${seed}&nologo=true&model=flux`;
  }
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
      * Termine a ÚLTIMA LINHA com uma pergunta de escolha polarizada hilária que COMPRE a resposta imediata da criança no campo de comentários (Ex: "E você? Se pudesse salvar o dia, preferiria ter um super-sopro congelante ou um super-pulo de elástico? Responde rápido nos comentários para o algoritmo explodir!").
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
      * Termine a ÚLTIMA LINHA com um Call To Action (CTA) interativo perguntando a opinião da criança e convidando a se inscrever no canal (Ex: "E você, amiguinho? O que faria se estivesse lá? Deixe seu like e se inscreva no Cineasta Kids!").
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
    - O último capítulo DEVE encerrar na última linha com uma pergunta aberta e polarizada nos últimos 2 segundos, estimulando diretamente a seção de comentários (ex: "E você? Escolheria a asa de fogo ou a capa invisível? Deixe seu comentário aqui embaixo!").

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

export const generateSpeech = async (text: string, voiceName: string = 'Kore'): Promise<string> => {
  // Higieniza o texto antes de enviar para o sintetizador de voz (TTS)
  // Impedindo que o locutor fale tags como [SFX:...], direções de câmera ou marcadores
  const cleanSpeechText = sanitizeScriptText(text) || text;

  try {
    const response = await callServerGemini({
      model: 'gemini-3.1-flash-tts-preview',
      contents: [{ parts: [{ text: cleanSpeechText }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { 
            prebuiltVoiceConfig: { voiceName } 
          }
        }
      }
    });

    const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (audioData) return audioData;
    throw new Error("Áudio não gerado.");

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
  const prompt = `${assetPrompt}, full body, complete character or animal visible walking or moving in clean side profile view facing strictly to the RIGHT toward the right edge of the frame, isolated on solid pure plain white background #FFFFFF, vibrant saturated colors, 3D Pixar children animated movie style, high resolution. STRICT CONSTRAINT: Must face RIGHT (never left, never back view), zero text, no letters, no words, clean solid plain white background`;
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
3. VISTA DE PERFIL (PROFILE SIDE VIEW): Para que o animal/personagem pareça estar realmente andando pelo cenário, o asset_prompt DEVE especificar: "full body profile side view of [animal/personagem] walking, Pixar 3D animated style, isolated on clean solid pure white background #FFFFFF".
4. SINCRONIA COM A NARRATIVA: Identifique o momento da história em que cada animal/ação acontece e configure enter_at_seconds para sincronizar com a narração (ex: 0.5s para o primeiro, 3.5s para o segundo).
5. DURAÇÃO DA TRAVESSIA: duration_seconds deve ser de 5.0 a 8.0 segundos para um passo natural e cadenciado.
6. ALTITUDE: Animais terrestres usam altitude "ground" (ficam no chão do cenário). Aves/insetos usam altitude "sky" (voam no céu).
7. NÚMERO DE ATORES: 1 a 3 atores dinâmicos por cena para garantir clareza visual e foco das crianças.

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


import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

const ALLOWED_GEMINI_MODELS = new Set([
  "gemini-3.6-flash",
  "gemini-3.1-flash-lite-image",
  "gemini-3.1-flash-tts-preview",
  "gemini-helium",
  "gemini-3.8-flash-lite-tts",
  "gemini-3.8-flash-tts",
]);

function getServerGeminiApiKey(): string {
  const raw =
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    process.env.GOOGLE_API_KEY ||
    "";
  return raw.replace(/^["']|["']$/g, "").trim();
}

function getServerGenAI() {
  const apiKey = getServerGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// Audio TTS requires v1beta for Gemini 3.8 TTS models
function getServerAudioAI() {
  const apiKey = getServerGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Ensure /tmp/uploads exists
  const uploadsDir = "/tmp/uploads";
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  // Increase body size limit for base64 images
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  // Global CORS Middleware to prevent canvas tainting and download blocks
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
      return;
    }
    next();
  });

  // Check if server-side Gemini API key is configured (never returns the key value)
  app.get("/api/gemini/status", (_req, res) => {
    res.json({ configured: Boolean(getServerGeminiApiKey()) });
  });

  // Server-side Gemini content generation endpoint
  app.post("/api/gemini/generate", async (req, res) => {
    try {
      const ai = getServerGenAI();
      if (!ai) {
        res.status(500).json({
          error: "Chave Gemini (GEMINI_API_KEY ou API_KEY) não configurada no servidor. Verifique as variáveis de ambiente.",
          code: "MISSING_API_KEY",
        });
        return;
      }

      const { model, contents, config } = req.body || {};
      if (typeof model !== "string" || !ALLOWED_GEMINI_MODELS.has(model)) {
        res.status(400).json({ error: `Modelo inválido ou não permitido: ${String(model)}` });
        return;
      }
      if (contents === undefined || contents === null) {
        res.status(400).json({ error: "Parâmetro 'contents' obrigatório." });
        return;
      }

      // Allowlist safe generation config properties
      const safeConfig: Record<string, any> = {};
      if (config && typeof config === "object") {
        const allowedKeys = [
          "responseMimeType",
          "responseSchema",
          "responseModalities",
          "imageConfig",
          "speechConfig",
          "systemInstruction",
          "temperature",
        ];
        for (const key of allowedKeys) {
          if (config[key] !== undefined) {
            safeConfig[key] = config[key];
          }
        }
      }

      const response = await ai.models.generateContent({
        model,
        contents,
        ...(Object.keys(safeConfig).length > 0 ? { config: safeConfig } : {}),
      });

      res.json({
        text: response.text,
        candidates: response.candidates,
        usageMetadata: (response as any).usageMetadata || null,
      });
    } catch (error: any) {
      console.error("[Gemini Server Proxy] Error:", error?.message || error);
      const rawStatus = Number(error?.status || error?.statusCode);
      const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
      res.status(status).json({
        error: error?.message || "Erro na comunicação com a API do Gemini.",
        status,
      });
    }
  });

  // Track per-model 429 cooldown timestamps so batch exports immediately skip rate-limited models
  const ttsModelCooldownUntil = new Map<string, number>();

  const parseRetryDelaySec = (rawMsg: string): number => {
    const match = String(rawMsg || "").match(/retry(?:Delay["']?\s*[:=]\s*["']?|\s+in\s+)(\d+(?:\.\d+)?)s/i);
    const parsed = match ? Math.ceil(Number(match[1])) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 120) : 35;
  };

  // Server-side expressive TTS endpoint with automatic multi-model failover & 429 cooldown
  app.post("/api/gemini/tts", async (req, res) => {
    try {
      const apiKey = getServerGeminiApiKey();
      if (!apiKey) {
        res.status(500).json({
          error: "Chave Gemini (GEMINI_API_KEY ou API_KEY) não configurada no servidor.",
          code: "MISSING_API_KEY",
        });
        return;
      }

      const {
        model = "gemini-3.8-flash-lite-tts",
        text,
        voiceName = "Kore",
        style,
        language = "pt-BR",
        multiSpeaker,
      } = req.body || {};

      const allowedTtsModels = new Set([
        "gemini-3.1-flash-tts-preview",
        "gemini-3.8-flash-lite-tts",
        "gemini-3.8-flash-tts",
      ]);

      const requestedModel = allowedTtsModels.has(model) ? String(model) : "gemini-3.8-flash-lite-tts";
      const safeVoiceName =
        typeof voiceName === "string" && /^[A-Za-z]{2,32}$/.test(voiceName.trim())
          ? voiceName.trim().charAt(0).toUpperCase() + voiceName.trim().slice(1).toLowerCase()
          : "Kore";

      const isMultiSpeaker =
        Array.isArray(multiSpeaker?.turns) && multiSpeaker.turns.length > 0;

      if (!isMultiSpeaker && (!text || typeof text !== "string" || !text.trim())) {
        res.status(400).json({ error: "Texto obrigatório para geração de voz." });
        return;
      }

      const cleanText = String(text || "").trim();

      const runInteractionsTts = async (targetModel: string) => {
        const audioAi = getServerAudioAI()!;
        let input: any[];
        let speechConfig: any;

        if (isMultiSpeaker && targetModel === "gemini-3.8-flash-tts") {
          input = multiSpeaker.turns.map((turn: any) => ({
            type: "text",
            text: `${turn.speaker}: ${String(turn.text || "").trim()}`,
            annotations: [
              {
                type: "speech_metadata",
                speaker: turn.speaker,
                style: turn.style || style || "Natural, expressive children's animation voice acting in Brazilian Portuguese",
              },
            ],
          }));
          speechConfig = {
            speakers: (multiSpeaker.speakers || []).map((s: any) => ({
              speaker: s.speaker,
              voice: s.voice || safeVoiceName,
            })),
          };
        } else {
          input = [
            {
              type: "text",
              text: cleanText,
              annotations: [
                {
                  type: "speech_metadata",
                  style: style || "Warm, expressive children's storytelling voice in Brazilian Portuguese",
                },
              ],
            },
          ];
          speechConfig = [{ language, voice: safeVoiceName }];
        }

        const interaction = await (audioAi as any).interactions.create({
          model: targetModel,
          input,
          response_format: {
            type: "audio",
            mime_type: "audio/l16",
            sample_rate: 24000,
          },
          generation_config: {
            speech_config: speechConfig,
          },
          store: false,
        });

        const audioData = interaction?.output_audio?.data;
        if (!audioData || typeof audioData !== "string" || audioData.length < 32) {
          throw Object.assign(new Error(`Áudio vazio retornado por ${targetModel}.`), { status: 502 });
        }

        return {
          audioBase64: audioData,
          mimeType: interaction?.output_audio?.mime_type || "audio/l16; rate=24000; channels=1",
          sampleRate: 24000,
          model: targetModel,
          usageMetadata: interaction?.usage || interaction?.usage_metadata || null,
        };
      };

      const runPreview31Tts = async () => {
        const ai = getServerGenAI()!;
        const promptText = style
          ? `Fale em português do Brasil com tom ${style}, respeitando pausas e pontuação natural:\n${cleanText}`
          : cleanText;

        const speechConfig: any =
          Array.isArray(multiSpeaker?.speakers) && multiSpeaker.speakers.length >= 2
            ? {
                multiSpeakerVoiceConfig: {
                  speakerVoiceConfigs: multiSpeaker.speakers.map((s: any) => ({
                    speaker: s.speaker,
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: s.voice || safeVoiceName },
                    },
                  })),
                },
              }
            : {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: safeVoiceName },
                },
              };

        const response = await ai.models.generateContent({
          model: "gemini-3.1-flash-tts-preview",
          contents: [{ parts: [{ text: promptText }] }],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig,
          },
        });

        const parts = response.candidates?.[0]?.content?.parts || [];
        const audioPart = parts.find((p: any) => p?.inlineData?.data && p.inlineData.data.length >= 32);
        const audioData = audioPart?.inlineData?.data;
        if (!audioData) {
          throw Object.assign(new Error("Áudio vazio ou incompleto retornado por gemini-3.1-flash-tts-preview."), {
            status: 502,
          });
        }

        const returnedMime = audioPart?.inlineData?.mimeType || "audio/l16;rate=24000";
        const rateMatch = returnedMime.match(/rate=(\d+)/i);
        const parsedSampleRate = rateMatch ? Number(rateMatch[1]) : 24000;

        return {
          audioBase64: audioData,
          mimeType: returnedMime,
          sampleRate: Number.isFinite(parsedSampleRate) && parsedSampleRate >= 8000 ? parsedSampleRate : 24000,
          model: "gemini-3.1-flash-tts-preview",
          usageMetadata: (response as any).usageMetadata || null,
        };
      };

      // Build ordered failover list (requested first, then backups) skipping models in active 429 cooldown
      const baseChain = isMultiSpeaker
        ? [requestedModel, "gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview"]
        : [requestedModel, "gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview"];
      const uniqueChain = Array.from(new Set(baseChain));
      const now = Date.now();
      const readyModels = uniqueChain.filter((m) => (ttsModelCooldownUntil.get(m) || 0) <= now);
      const tryOrder = readyModels.length > 0 ? readyModels : uniqueChain;

      let lastErr: any = null;
      let lastStatus = 500;
      let minRetryAfterSec = 0;

      for (const candidateModel of tryOrder) {
        try {
          const result =
            candidateModel === "gemini-3.1-flash-tts-preview"
              ? await runPreview31Tts()
              : await runInteractionsTts(candidateModel);
          res.json(result);
          return;
        } catch (err: any) {
          const rawMsg = String(err?.message || err || "");
          const rawStatus = Number(err?.status || err?.statusCode);
          const isRateLimit =
            rawStatus === 429 ||
            rawMsg.toLowerCase().includes("429") ||
            rawMsg.toLowerCase().includes("quota") ||
            rawMsg.toLowerCase().includes("resource_exhausted");
          const isAuthFatal =
            rawStatus === 401 ||
            rawStatus === 403 ||
            rawMsg.toLowerCase().includes("api key not valid") ||
            rawMsg.toLowerCase().includes("leaked");

          if (isAuthFatal) {
            res.status(rawStatus || 403).json({ error: rawMsg, status: rawStatus || 403 });
            return;
          }

          if (isRateLimit) {
            const delaySec = parseRetryDelaySec(rawMsg);
            ttsModelCooldownUntil.set(candidateModel, Date.now() + delaySec * 1000);
            if (!minRetryAfterSec || delaySec < minRetryAfterSec) {
              minRetryAfterSec = delaySec;
            }
            console.warn(`[TTS Failover] ${candidateModel} rate-limited (429), cooldown ${delaySec}s -> trying next model`);
            lastStatus = 429;
          } else {
            console.warn(`[TTS Failover] ${candidateModel} failed (${rawStatus || "err"}): ${rawMsg.slice(0, 180)}`);
            lastStatus = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
          }
          lastErr = err;
        }
      }

      const finalMsg =
        lastStatus === 429
          ? `Limite de voz da API atingido temporariamente. Aguarde ~${minRetryAfterSec || 20}s e tente novamente.`
          : String(lastErr?.message || "Erro na síntese de voz com Gemini TTS.");

      res.status(lastStatus).json({
        error: finalMsg,
        status: lastStatus,
        retryAfterSec: minRetryAfterSec || undefined,
        triedModels: tryOrder,
      });
    } catch (error: any) {
      console.error("[Gemini TTS Server Proxy] Error:", error?.message || error);
      const rawStatus = Number(error?.status || error?.statusCode);
      const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
      res.status(status).json({
        error: error?.message || "Erro na síntese de voz com Gemini TTS.",
        status,
      });
    }
  });

  // API Route to upload/save base64 audio/video media files with public URLs
  app.post("/api/upload-media", (req, res) => {
    try {
      const { base64Data, filename, fileType } = req.body;
      if (!base64Data) {
        res.status(400).json({ error: "Missing base64Data" });
        return;
      }

      const matches = base64Data.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      let dataBuffer: Buffer;
      let ext = fileType === 'video' ? 'mp4' : 'wav';

      if (matches && matches.length === 3) {
        const mimeType = matches[1];
        if (mimeType.includes("mp4")) ext = "mp4";
        else if (mimeType.includes("webm")) ext = "webm";
        else if (mimeType.includes("wav")) ext = "wav";
        else if (mimeType.includes("mp3") || mimeType.includes("mpeg")) ext = "mp3";
        dataBuffer = Buffer.from(matches[2], 'base64');
      } else {
        dataBuffer = Buffer.from(base64Data, 'base64');
      }

      const safeFilename = filename 
        ? filename.replace(/[^a-zA-Z0-9.\-_]/g, '') 
        : `media_${Date.now()}_${Math.floor(Math.random() * 10000)}.${ext}`;

      const filePath = path.join(uploadsDir, safeFilename);
      fs.writeFileSync(filePath, dataBuffer);

      const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
      const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
      const absoluteUrl = `${protocol}://${host}/uploads/${safeFilename}`;

      console.log(`[Media Upload Server] Saved file: ${safeFilename} (${dataBuffer.length} bytes) -> ${absoluteUrl}`);

      res.json({ 
        success: true, 
        filename: safeFilename,
        relativeUrl: `/uploads/${safeFilename}`,
        url: absoluteUrl
      });
    } catch (error: any) {
      console.error("Media Upload error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // API Route to proxy and cache remote images server-side (preventing CORS issues and timeout on external networks)
  app.post("/api/cache-image", async (req, res) => {
    try {
      const { imageUrl, index } = req.body;
      if (!imageUrl) {
        res.status(400).json({ error: "Missing imageUrl" });
        return;
      }

      // If it's already a local URL, just return it
      if (imageUrl.startsWith("/") || imageUrl.includes("localhost") || imageUrl.includes("127.0.0.1") || imageUrl.includes(".run.app") || imageUrl.includes("onrender.com")) {
        res.json({ success: true, url: imageUrl });
        return;
      }

      console.log(`[Cache Image Server] Fetching remote image for cache: ${imageUrl}`);
      const remoteResponse = await fetch(imageUrl);
      if (!remoteResponse.ok) {
        throw new Error(`Failed to fetch image from external source. Status: ${remoteResponse.status}`);
      }

      const arrayBuffer = await remoteResponse.arrayBuffer();
      const dataBuffer = Buffer.from(arrayBuffer);
      const ext = imageUrl.includes(".png") ? "png" : "jpg";
      const safeFilename = `cached_story_img_${Date.now()}_${index || Math.floor(Math.random() * 1000)}.${ext}`;
      const filePath = path.join(uploadsDir, safeFilename);
      
      fs.writeFileSync(filePath, dataBuffer);
      console.log(`[Cache Image Server] Successfully cached to ${filePath}`);

      res.json({
        success: true,
        filename: safeFilename,
        url: `/uploads/${safeFilename}`
      });
    } catch (error: any) {
      console.error("Cache remote image error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // API Route to generate Luma video
  app.post("/api/generate-luma-video", async (req, res) => {
    try {
      const { imageUrl, prompt } = req.body;
      if (!imageUrl) {
        res.status(400).json({ error: "Missing imageUrl" });
        return;
      }

      const apiKey = process.env.LUMA_API_KEY;
      if (!apiKey || apiKey === "YOUR_LUMA_API_KEY_HERE" || apiKey === "") {
        // Mock Sandbox Mode for Testing when API Key is missing
        console.log("[Luma Proxy] No LUMA_API_KEY found, entering Sandbox Mock Mode");
        const mockId = `mock_luma_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        res.json({
          success: true,
          id: mockId,
          sandbox: true,
          message: "Luma API Key não configurada. Executando em modo de teste/simulação com vídeo de exemplo!"
        });
        return;
      }

      console.log(`[Luma Proxy] Initiating generation on Luma API with image: ${imageUrl}`);
      const lumaResponse = await fetch("https://api.lumalabs.ai/dream-machine/v1/generations", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          prompt: prompt || "câmera lenta 3D com zoom suave e animação realista de desenho infantil",
          keyframes: {
            frame0: {
              type: "image",
              url: imageUrl
            }
          }
        })
      });

      if (!lumaResponse.ok) {
        const errText = await lumaResponse.text();
        console.error(`[Luma Proxy] Luma API error: ${errText}`);
        res.status(lumaResponse.status).json({ error: `Luma API Error: ${errText}` });
        return;
      }

      const lumaData = await lumaResponse.json();
      console.log("[Luma Proxy] Generation queued successfully:", lumaData);
      res.json({
        success: true,
        id: lumaData.id,
        sandbox: false,
        state: lumaData.state
      });
    } catch (error: any) {
      console.error("[Luma Proxy] Unexpected error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // API Route to debug/test Luma API key and status
  app.get("/api/debug-luma", async (req, res) => {
    try {
      const apiKey = process.env.LUMA_API_KEY;
      if (!apiKey || apiKey === "YOUR_LUMA_API_KEY_HERE" || apiKey === "") {
        res.json({
          configured: false,
          status: "sandbox",
          message: "A chave LUMA_API_KEY não foi configurada nas variáveis de ambiente (.env). O sistema está operando em Modo de Simulação (Sandbox)."
        });
        return;
      }

      console.log("[Luma Debug] Testing LUMA_API_KEY by fetching generations list...");
      const lumaResponse = await fetch("https://api.lumalabs.ai/dream-machine/v1/generations?limit=1", {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        }
      });

      const responseText = await lumaResponse.text();
      let responseJson: any = null;
      try {
        responseJson = JSON.parse(responseText);
      } catch (e) {}

      if (lumaResponse.ok) {
        res.json({
          configured: true,
          status: "active",
          statusCode: lumaResponse.status,
          message: "Sucesso! A chave de API do Luma AI é válida, está ativa e respondendo corretamente.",
          details: responseJson || responseText
        });
      } else {
        let customMsg = "Erro ao conectar com a API do Luma AI.";
        if (lumaResponse.status === 401) {
          customMsg = "A chave de API do Luma AI (LUMA_API_KEY) está incorreta, expirada ou não é válida.";
        } else if (lumaResponse.status === 403) {
          customMsg = "Acesso Negado (Erro 403 Forbidden). A sua chave de API (LUMA_API_KEY) foi recusada pela Luma Labs. Isso geralmente significa que: 1) A chave de API está inativa ou foi deletada, ou 2) A sua conta Luma não possui o plano de desenvolvedor/créditos de API ativos. Atenção: O plano de API de desenvolvedor é contratado separadamente da assinatura de consumidor do site comum da Luma AI. Acesse https://lumalabs.ai/dream-machine/api para recarregar seus créditos de API e gerar uma nova chave de acesso.";
        } else if (lumaResponse.status === 402) {
          customMsg = "A conta do Luma AI está sem saldo/créditos ou o pagamento falhou. Recarregue os créditos no painel da Luma.";
        } else if (lumaResponse.status === 429) {
          customMsg = "Limite de requisições excedido (Rate Limit) na API do Luma AI. Aguarde alguns instantes.";
        }

        res.json({
          configured: true,
          status: "error",
          statusCode: lumaResponse.status,
          message: customMsg,
          details: responseJson || responseText
        });
      }
    } catch (error: any) {
      console.error("[Luma Debug] Unexpected error:", error);
      res.json({
        configured: true,
        status: "exception",
        message: `Falha de rede ou exceção ao contatar Luma AI: ${error.message}`
      });
    }
  });

  // API Route to check Luma video status
  app.get("/api/luma-video-status/:id", async (req, res) => {
    try {
      const { id } = req.params;
      
      if (id.startsWith("mock_luma_")) {
        // Mock progression for testing/sandbox
        const elapsed = (Date.now() - parseInt(id.split("_")[2])) / 1000;
        if (elapsed < 12) {
          res.json({
            id,
            state: "generating",
            progress: Math.min(95, Math.round((elapsed / 12) * 100))
          });
        } else {
          // Cute animal animations for kids app mock
          const mockVideos = [
            "https://cdn.jsdelivr.net/gh/shotstack/test-media@main/videos/earth-spinning.mp4",
            "https://cdn.jsdelivr.net/gh/shotstack/test-media@main/videos/skiing.mp4",
            "https://cdn.jsdelivr.net/gh/shotstack/test-media@main/videos/drones.mp4",
            "https://cdn.jsdelivr.net/gh/shotstack/test-media@main/videos/time-lapse.mp4"
          ];
          const seedIndex = parseInt(id.split("_")[3]) || 0;
          const chosenMock = mockVideos[seedIndex % mockVideos.length];
          res.json({
            id,
            state: "completed",
            assets: {
              video: chosenMock
            }
          });
        }
        return;
      }

      const apiKey = process.env.LUMA_API_KEY;
      if (!apiKey) {
        res.status(401).json({ error: "LUMA_API_KEY missing" });
        return;
      }

      const lumaResponse = await fetch(`https://api.lumalabs.ai/dream-machine/v1/generations/${id}`, {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        }
      });

      if (!lumaResponse.ok) {
        const errText = await lumaResponse.text();
        res.status(lumaResponse.status).json({ error: `Failed to check Luma status: ${errText}` });
        return;
      }

      const lumaData = await lumaResponse.json();
      res.json(lumaData);
    } catch (error: any) {
      console.error("[Luma Proxy] Status check error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // API Route for Shotstack Video Rendering
  app.post("/api/shotstack/render", async (req, res) => {
    try {
      const apiKey = req.headers['x-api-key'] as string || process.env.SHOTSTACK_API_KEY || process.env.VITE_SHOTSTACK_API_KEY;
      let { payload, env } = req.body;

      if (!payload) {
        res.status(400).json({ error: "Missing payload in body" });
        return;
      }

      // Convert any relative URLs in payload to absolute public URLs
      const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
      const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
      const baseUrlHost = `${protocol}://${host}`;

      let payloadStr = typeof payload === 'string' ? payload : JSON.stringify(payload);
      // Replace relative "/uploads/" paths with full absolute URL "http(s)://domain/uploads/"
      payloadStr = payloadStr.replace(/\\"\/uploads\//g, `\\"${baseUrlHost}/uploads/`);
      payloadStr = payloadStr.replace(/"\/uploads\//g, `"${baseUrlHost}/uploads/`);

      try {
        payload = JSON.parse(payloadStr);
      } catch {
        // Keep string if parse fails
      }

      if (!apiKey || apiKey.includes('YOUR_KEY')) {
        const mockId = `shotstack_sandbox_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
        res.json({
          success: true,
          message: "Shotstack API Key não configurada. Executando em modo de teste/sandbox!",
          id: mockId,
          sandbox: true,
          payload
        });
        return;
      }

      const baseUrl = env === 'v1' ? 'https://api.shotstack.io/v1/render' : 'https://api.shotstack.io/stage/render';
      console.log(`[Shotstack Proxy] Submitting render request to ${baseUrl}...`);

      const shotstackRes = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey.trim(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const shotstackData = await shotstackRes.json();
      if (!shotstackRes.ok) {
        res.status(shotstackRes.status).json(shotstackData);
        return;
      }

      res.json(shotstackData);
    } catch (error: any) {
      console.error("[Shotstack Proxy] Render error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // API Route to check Shotstack status
  app.get("/api/shotstack/status/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const env = req.query.env === 'v1' ? 'v1' : 'stage';
      const apiKey = req.headers['x-api-key'] as string || process.env.SHOTSTACK_API_KEY || process.env.VITE_SHOTSTACK_API_KEY;

      if (id.startsWith("shotstack_sandbox_")) {
        const created = parseInt(id.split("_")[2]) || Date.now();
        const elapsed = (Date.now() - created) / 1000;
        if (elapsed < 3) {
          res.json({ status: "queued", progress: 20 });
        } else if (elapsed < 8) {
          res.json({ status: "rendering", progress: Math.min(95, Math.round((elapsed / 8) * 100)) });
        } else {
          res.json({
            status: "done",
            progress: 100,
            url: "https://cdn.jsdelivr.net/gh/shotstack/test-media@main/videos/earth-spinning.mp4"
          });
        }
        return;
      }

      if (!apiKey) {
        res.status(401).json({ error: "Missing SHOTSTACK_API_KEY" });
        return;
      }

      const baseUrl = env === 'v1' 
        ? `https://api.shotstack.io/v1/render/${id}`
        : `https://api.shotstack.io/stage/render/${id}`;

      const shotstackRes = await fetch(baseUrl, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey.trim(),
          'Content-Type': 'application/json'
        }
      });

      const data = await shotstackRes.json();
      res.json(data);
    } catch (error: any) {
      console.error("[Shotstack Proxy] Status check error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Serve saved uploads with explicit CORS headers to prevent canvas tainting
  app.use('/uploads', express.static(uploadsDir, {
    setHeaders: (res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');
    }
  }));

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();

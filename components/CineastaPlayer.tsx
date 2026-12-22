import React, { useEffect, useRef, useState } from 'react';
import { Story, StoryChapter, Avatar, LivingSceneLayer, LivingSceneConfig, DialogueTurn } from '../types';
import Button from './ui/Button';
import Card from './ui/Card';
import {
  generateSpeech,
  generateDialogueTurnAudio,
  generateLivingScenePackage,
  generateLayerBackgroundImage,
  generateLayerStickerImage,
} from '../services/geminiService';
import { accumulateUsage } from '../services/storyDirectionConfig';
import { dbService } from '../services/dbService';
import { useAuth } from '../context/AuthContext';
import {
  MotionPreset,
  MotionMode,
  SubtitleStyle,
  MotionParticleSystem,
  preloadImageSafe,
  decodeBase64PCMToAudioBuffer,
  renderMotionSceneFrame,
  getPreferredVideoMimeType,
  getFileExtensionForMimeType,
  getVideoFormatLabel,
  processStickerChromaKey,
  convertAssetToTransparentPng,
  CastAvatarRenderItem,
  ActiveSpeakerInfo,
} from '../services/cineastaMotionEngine';
import {
  extractRawPCMBytes,
  buildWavBlobFromPCMChunks,
  attachSilentKeepAlive,
  startGentleAmbientMusicBed,
  AmbientMusicBed,
} from '../services/audioUtils';
import { buildStoryParadePlans, processAvatarCutout } from '../services/characterParadeEngine';
import { loadParadeLibraryCatalog, preloadParadeVehicleSprites } from '../services/paradeLibrary';
import {
  loadStoryEffectsCatalog,
  preloadStoryEffectSprites,
  resolveTurnEffectCues,
} from '../services/storyEffectsLibrary';
import { scheduleEffectSfx } from '../services/storyEffectsAudio';
import {
  buildStoryNarrativePlan,
  auditStoryDirection,
  isDuplicateCastLayer,
} from '../services/narrativeDirector';

interface VoiceFailureItem {
  sceneIndex: number;
  turnIndex: number;
  speakerName: string;
  reason: string;
}

interface VoicePreparationResult {
  ok: boolean;
  story: Story;
  chapters: StoryChapter[];
  failedTurns: VoiceFailureItem[];
}

interface CineastaPlayerProps {
  story: Story;
  onClose: () => void;
  onUpdateStory?: (updatedStory: Story) => void;
  initialMode?: 'selection' | 'playback' | 'record';
}

export const CineastaPlayer: React.FC<CineastaPlayerProps> = ({
  story,
  onClose,
  onUpdateStory,
  initialMode = 'selection',
}) => {
  const { user } = useAuth();

  // Mode: Selection Splash, Live Interactive Playback, or Export/Record
  const [mode, setMode] = useState<'selection' | 'playback' | 'record'>(initialMode);

  // Engine Configurations
  const [motionPreset, setMotionPreset] = useState<MotionPreset>('calmo');
  const [motionMode, setMotionMode] = useState<MotionMode>('premium'); // 'free' | 'premium'
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>('karaoke'); // 'karaoke' | 'clean' | 'classic'
  const [paradeEnabled, setParadeEnabled] = useState<boolean>(true); // Desfile Surpresa dos Personagens Falantes
  const [effectsEnabled, setEffectsEnabled] = useState<boolean>(true); // Efeitos 3D sincronizados com a narração
  const isPaidPlan = user?.plan === 'premium' || user?.plan === 'enterprise';
  const [removeAppBrand, setRemoveAppBrand] = useState<boolean>(isPaidPlan);
  const hasInitializedBrandRef = useRef<boolean>(false);
  useEffect(() => {
    if (!hasInitializedBrandRef.current && user) {
      setRemoveAppBrand(isPaidPlan);
      hasInitializedBrandRef.current = true;
    } else if (!isPaidPlan && removeAppBrand) {
      setRemoveAppBrand(false);
    }
  }, [user, isPaidPlan, removeAppBrand]);
  const resolveTitleAnimation = (chapter?: StoryChapter): string => {
    if (isPaidPlan && removeAppBrand) return 'none';
    if (!isPaidPlan) return 'cineasta_kids_gold_pop';
    return (
      chapter?.livingScene?.titleAnimation ||
      (motionMode === 'premium' ? 'cineasta_kids_gold_pop' : 'none')
    );
  };
  const [selectedVoice, setSelectedVoice] = useState<string>(story.voiceName || 'Puck');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16'>(story.videoAspectRatio || '16:9');

  // Playback Control States
  const [currentChapterIndex, setCurrentChapterIndex] = useState(0);
  const [currentTurnIndex, setCurrentTurnIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [voicesLoading, setVoicesLoading] = useState(false);
  const [voiceLoadingText, setVoiceLoadingText] = useState('');

  // Export / Recording States
  const [recordProgress, setRecordProgress] = useState(0);
  const [voicePrepProgress, setVoicePrepProgress] = useState(0);
  const [recordStatus, setRecordStatus] = useState<'idle' | 'preparing' | 'recording' | 'finished' | 'error'>('idle');
  const [recordStatusText, setRecordStatusText] = useState('');
  const [exportErrorMessage, setExportErrorMessage] = useState<string | null>(null);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const [recordedMimeType, setRecordedMimeType] = useState<string>('video/webm');
  const cancelExportRef = useRef<boolean>(false);

  // Always holds the freshest story snapshot (prevents stale closure bugs after dubbing)
  const latestStoryRef = useRef<Story>(story);
  useEffect(() => {
    latestStoryRef.current = story;
  }, [story]);

  // Live Canvas and Audio References
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const exportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveAnimRef = useRef<number | null>(null);
  const particleSystemRef = useRef<MotionParticleSystem>(new MotionParticleSystem('calmo', 1280, 720));

  const narratorAudioRef = useRef<HTMLAudioElement | null>(null);
  const liveMusicCtxRef = useRef<AudioContext | null>(null);
  const liveMusicBedRef = useRef<AmbientMusicBed | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);
  const recordedVideoUrlRef = useRef<string | null>(null);

  useEffect(() => {
    recordedVideoUrlRef.current = recordedVideoUrl;
  }, [recordedVideoUrl]);

  // Cached Preloaded Images
  const preloadedChapterImages = useRef<Map<number, HTMLImageElement>>(new Map());
  const preloadedAvatarImages = useRef<HTMLImageElement[]>([]);
  const preloadedCastAvatars = useRef<CastAvatarRenderItem[]>([]);
  const preloadedLivingLayers = useRef<Map<number, { layer: LivingSceneLayer; img: HTMLImageElement | HTMLCanvasElement }[]>>(new Map());

  const chapters = story.chapters || [];
  const currentChapter = chapters[currentChapterIndex];
  const hasDialogueTurns = chapters.some((c) => Array.isArray(c.dialogueTurns) && c.dialogueTurns.length > 0);
  const currentTurns = currentChapter?.dialogueTurns || [];
  const activeTurn: DialogueTurn | undefined =
    hasDialogueTurns && currentTurns.length > 0
      ? currentTurns[Math.min(currentTurnIndex, currentTurns.length - 1)]
      : undefined;

  // Living Scene Generation States
  const [livingScenesLoading, setLivingScenesLoading] = useState(false);
  const [livingLoadingText, setLivingLoadingText] = useState('');

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (liveMusicBedRef.current) {
        liveMusicBedRef.current.stop();
        liveMusicBedRef.current = null;
      }
      if (liveMusicCtxRef.current) {
        liveMusicCtxRef.current.close().catch(() => {});
        liveMusicCtxRef.current = null;
      }
      if (narratorAudioRef.current) narratorAudioRef.current.pause();
      if (liveAnimRef.current) cancelAnimationFrame(liveAnimRef.current);
      if (activeBlobUrlRef.current) URL.revokeObjectURL(activeBlobUrlRef.current);
      if (recordedVideoUrlRef.current) URL.revokeObjectURL(recordedVideoUrlRef.current);
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Update Mute Status
  useEffect(() => {
    if (liveMusicBedRef.current) {
      liveMusicBedRef.current.setGain(isMuted || !isPlaying || mode !== 'playback' ? 0 : 0.04, 0.15);
    }
    if (narratorAudioRef.current) {
      narratorAudioRef.current.volume = isMuted ? 0 : 1.0;
    }
  }, [isMuted, isPlaying, mode]);

  // Update Particle System preset when changed
  useEffect(() => {
    particleSystemRef.current.setPreset(motionPreset);
  }, [motionPreset]);

  // Preload Scene, Avatar and Living Layer Images
  useEffect(() => {
    const preloadAll = async () => {
      const castNames = (story.characters || []).map((c) => c.name).filter(Boolean);
      // Preload Chapter Images (ALWAYS prefer clean empty video background over book illustration!)
      for (let i = 0; i < chapters.length; i++) {
        const chap = chapters[i];
        const videoBgUrl = chap.livingScene?.backgroundImageUrl || chap.generatedImage;
        if (videoBgUrl && !preloadedChapterImages.current.has(i)) {
          const img = await preloadImageSafe(videoBgUrl);
          preloadedChapterImages.current.set(i, img);
        }

        // Preload Living Scene ambient layers (deterministically drop duplicate cast/human stickers)
        if (chap.livingScene?.layers && chap.livingScene.layers.length > 0) {
          const loadedLayers: { layer: LivingSceneLayer; img: HTMLImageElement | HTMLCanvasElement }[] = [];
          for (const l of chap.livingScene.layers) {
            if (!l.imageUrl || isDuplicateCastLayer(l, castNames)) continue;
            const lImg = await preloadImageSafe(l.imageUrl);
            const layerCutout = processAvatarCutout(lImg);
            const cleanCanvas =
              layerCutout.mode === 'transparent_sprite'
                ? layerCutout.canvas
                : processStickerChromaKey(lImg);
            loadedLayers.push({ layer: l, img: cleanCanvas });
          }
          preloadedLivingLayers.current.set(i, loadedLayers);
        }
      }
      // Preload 3D Parade Library catalog & vehicles used by this story
      try {
        await loadParadeLibraryCatalog();
        const plannedVehicles = Array.from(
          new Set(
            Array.from(buildStoryParadePlans(chapters, story.theme || '').values()).map((p) => p.vehicle)
          )
        );
        void preloadParadeVehicleSprites(plannedVehicles);
      } catch (libErr) {
        console.warn('Parade library warm-up skipped:', libErr);
      }

      // Preload 3D Synchronized Effects catalog & sprites used by this story
      try {
        await loadStoryEffectsCatalog();
        const neededFxIds = new Set<string>();
        for (const ch of chapters) {
          const turns = ch.dialogueTurns || [];
          if (turns.length > 0) {
            for (const t of turns) {
              for (const cue of resolveTurnEffectCues(t, true)) {
                neededFxIds.add(cue.id);
              }
            }
          } else {
            for (const cue of resolveTurnEffectCues(ch.text, true)) {
              neededFxIds.add(cue.id);
            }
          }
        }
        if (neededFxIds.size > 0) {
          void preloadStoryEffectSprites(Array.from(neededFxIds));
        }
      } catch (fxErr) {
        console.warn('Effects library warm-up skipped:', fxErr);
      }

      // Preload Cast Avatar Images with cached full-body transparent cutouts (prefers pre-cut spriteUrl!)
      if (story.characters && story.characters.length > 0) {
        const avImgs: HTMLImageElement[] = [];
        const castItems: CastAvatarRenderItem[] = [];
        for (const char of story.characters.slice(0, 5)) {
          const sourceUrl = char.spriteUrl || char.imageUrl;
          if (sourceUrl) {
            const img = await preloadImageSafe(sourceUrl);
            const cutout = processAvatarCutout(img);
            if (avImgs.length < 2) avImgs.push(img);
            castItems.push({ id: char.id, name: char.name, img, cutout });
          }
        }
        preloadedAvatarImages.current = avImgs;
        preloadedCastAvatars.current = castItems;
      }
    };
    preloadAll();
  }, [story]);

  // Convert Base64 PCM to playable WAV Blob URL (safe alignment + RIFF header stripping)
  const pcmToWavUrl = (base64PCM: string, sampleRate = 24000): string => {
    if (activeBlobUrlRef.current) {
      const oldUrl = activeBlobUrlRef.current;
      window.setTimeout(() => URL.revokeObjectURL(oldUrl), 1500);
    }
    const { bytes, sampleRate: parsedRate } = extractRawPCMBytes(base64PCM, sampleRate);
    const blob = buildWavBlobFromPCMChunks([bytes], parsedRate);
    const url = URL.createObjectURL(blob);
    activeBlobUrlRef.current = url;
    return url;
  };

  // Ensure all chapters/dialogue turns have generated speech tracks before recording or playing.
  // Returns the freshly updated story/chapters directly so callers never read stale React closures.
  const ensureAllVoicesGenerated = async (
    overrideVoice?: string,
    shouldCancel?: () => boolean
  ): Promise<VoicePreparationResult> => {
    const baseStory = latestStoryRef.current;
    const voiceToUse = overrideVoice || selectedVoice;
    setVoicesLoading(true);
    setVoicePrepProgress(5);
    setVoiceLoadingText('Preparando dublagens mágicas...');

    const updatedChapters: StoryChapter[] = (baseStory.chapters || []).map((c) => ({
      ...c,
      dialogueTurns: c.dialogueTurns ? c.dialogueTurns.map((t) => ({ ...t })) : undefined,
    }));
    let hasUpdates = false;
    let usage = baseStory.usageMetrics;
    const failedTurns: VoiceFailureItem[] = [];

    const storyHasDialogues = updatedChapters.some(
      (c) => Array.isArray(c.dialogueTurns) && c.dialogueTurns.length > 0
    );

    const persistSnapshot = async (snapshot: Story) => {
      latestStoryRef.current = snapshot;
      if (onUpdateStory) onUpdateStory(snapshot);
      if (user) {
        try {
          await dbService.updateStory(user.id, snapshot);
        } catch (e) {
          console.error('Erro ao salvar no banco:', e);
        }
      }
    };

    const makeSnapshot = (): Story => ({
      ...baseStory,
      chapters: updatedChapters.map((c) => ({
        ...c,
        dialogueTurns: c.dialogueTurns ? c.dialogueTurns.map((t) => ({ ...t })) : undefined,
      })),
      voiceName: voiceToUse,
      usageMetrics: usage,
    });

    type VoiceTask =
      | { kind: 'turn'; sceneIndex: number; turnIndex: number }
      | { kind: 'chapter'; sceneIndex: number };

    const tasks: VoiceTask[] = [];
    if (storyHasDialogues) {
      for (let i = 0; i < updatedChapters.length; i++) {
        const chap = updatedChapters[i];
        if (!chap.dialogueTurns || chap.dialogueTurns.length === 0) continue;
        for (let j = 0; j < chap.dialogueTurns.length; j++) {
          if (!chap.dialogueTurns[j].generatedAudio) {
            tasks.push({ kind: 'turn', sceneIndex: i, turnIndex: j });
          }
        }
      }
    } else {
      for (let i = 0; i < updatedChapters.length; i++) {
        if (!updatedChapters[i].generatedAudio) {
          tasks.push({ kind: 'chapter', sceneIndex: i });
        }
      }
    }

    const totalTasks = tasks.length;
    if (totalTasks === 0) {
      setVoicePrepProgress(100);
      setVoiceLoadingText('Todas as vozes já estão prontas!');
      setRecordStatusText('Todas as vozes já estão prontas!');
      setVoicesLoading(false);
      return {
        ok: true,
        story: makeSnapshot(),
        chapters: updatedChapters,
        failedTurns: [],
      };
    }

    // Controlled concurrency (2 parallel requests max) makes 16-turn stories ~2x faster
    // while staying comfortably within Gemini TTS rate limits (backed by server failover).
    const CONCURRENCY = Math.min(2, totalTasks);
    let nextTaskIndex = 0;
    let completedCount = 0;
    let lastSavedAtCount = 0;

    const runWorker = async () => {
      while (true) {
        if (shouldCancel?.()) return;
        const myIndex = nextTaskIndex++;
        if (myIndex >= totalTasks) return;

        const task = tasks[myIndex];
        if (task.kind === 'turn') {
          const chap = updatedChapters[task.sceneIndex];
          const turn = chap.dialogueTurns![task.turnIndex];
          const startLabel = `Dublando falas (${completedCount}/${totalTasks} prontas) — Cena ${task.sceneIndex + 1} (${turn.speakerName})...`;
          setVoiceLoadingText(startLabel);
          setRecordStatusText(startLabel);

          const fallbackVoice =
            turn.speakerType === 'narrator'
              ? baseStory.narratorVoiceName || voiceToUse || 'Orus'
              : baseStory.direction?.characterDirections.find((d) => d.avatarId === turn.avatarId)?.voiceName ||
                voiceToUse ||
                'Kore';

          try {
            const res = await generateDialogueTurnAudio(
              { ...turn, voiceName: turn.voiceName || fallbackVoice },
              fallbackVoice
            );

            if (res.audioBase64) {
              chap.dialogueTurns![task.turnIndex] = {
                ...turn,
                voiceName: turn.voiceName || fallbackVoice,
                generatedAudio: res.audioBase64,
              };
              usage = accumulateUsage(usage, 'cinematic', {
                ttsModel: res.model,
                ttsCalls: 1,
                ttsChars: res.chars,
                ttsInputTokens: res.inputTokens,
                ttsOutputTokens: res.outputTokens,
              });
              hasUpdates = true;
            } else {
              failedTurns.push({
                sceneIndex: task.sceneIndex,
                turnIndex: task.turnIndex,
                speakerName: turn.speakerName,
                reason: 'Áudio vazio retornado pela IA.',
              });
            }
          } catch (err: any) {
            console.warn(`Erro ao dublar fala ${turn.id} (${turn.speakerName}):`, err);
            failedTurns.push({
              sceneIndex: task.sceneIndex,
              turnIndex: task.turnIndex,
              speakerName: turn.speakerName,
              reason: err?.message || 'Falha na síntese de voz.',
            });
          }
        } else {
          const chap = updatedChapters[task.sceneIndex];
          const startLabel = `Dublando Cena ${task.sceneIndex + 1} de ${updatedChapters.length} (${completedCount}/${totalTasks})...`;
          setVoiceLoadingText(startLabel);
          setRecordStatusText(startLabel);

          try {
            const audio = await generateSpeech(chap.text, voiceToUse);
            if (audio) {
              updatedChapters[task.sceneIndex] = { ...chap, generatedAudio: audio };
              usage = accumulateUsage(usage, 'legacy', {
                ttsCalls: 1,
                ttsChars: chap.text.length,
              });
              hasUpdates = true;
            } else {
              failedTurns.push({
                sceneIndex: task.sceneIndex,
                turnIndex: 0,
                speakerName: `Cena ${task.sceneIndex + 1}`,
                reason: 'Áudio vazio retornado pela IA.',
              });
            }
          } catch (err: any) {
            console.warn(`Erro ao narrar cena ${task.sceneIndex + 1}:`, err);
            failedTurns.push({
              sceneIndex: task.sceneIndex,
              turnIndex: 0,
              speakerName: `Cena ${task.sceneIndex + 1}`,
              reason: err?.message || 'Falha na narração.',
            });
          }
        }

        completedCount++;
        const pct = Math.min(98, Math.max(5, Math.round((completedCount / totalTasks) * 95)));
        setVoicePrepProgress(pct);
        const progressLabel = `Dublando falas: ${completedCount}/${totalTasks} concluídas...`;
        setVoiceLoadingText(progressLabel);
        setRecordStatusText(progressLabel);

        // Save incrementally every 2 completed tracks so billed audio is never lost
        if (hasUpdates && completedCount - lastSavedAtCount >= 2) {
          lastSavedAtCount = completedCount;
          await persistSnapshot(makeSnapshot());
        }
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, () => runWorker()));

    const updatedStory = makeSnapshot();

    // Always persist partial successes so generated (and billed) voice tracks are never lost
    if (hasUpdates) {
      await persistSnapshot(updatedStory);
    } else {
      latestStoryRef.current = updatedStory;
    }

    if (!shouldCancel?.() && failedTurns.length === 0) {
      setVoicePrepProgress(100);
    }
    setVoicesLoading(false);
    return {
      ok: !shouldCancel?.() && failedTurns.length === 0,
      story: updatedStory,
      chapters: updatedChapters,
      failedTurns,
    };
  };

  // Generate Layered Living Scenes with Semantic Coherence (Atores em Movimento Real)
  const ensureLivingScenesGenerated = async (): Promise<boolean> => {
    setLivingScenesLoading(true);
    setLivingLoadingText('Criando Atores Vivos com Ciclo de Caminhada e Cenário...');
    const updatedChapters = [...story.chapters];
    let hasUpdates = false;

    const castNames = (story.characters || []).map((c) => c.name).filter(Boolean);
    const charsDesc = (story.characters || []).map((c) => `${c.name} (${c.description || ''})`).join(', ');

    for (let i = 0; i < updatedChapters.length; i++) {
      const chap = updatedChapters[i];
      if (!chap.livingScene || !chap.livingScene.backgroundImageUrl) {
        setLivingLoadingText(`Preparando cenário vazio e ambiente da Cena ${i + 1} de ${updatedChapters.length}...`);
        try {
          const pkg = await generateLivingScenePackage(chap.text, story.theme, charsDesc);

          // 1. Generate 100% Empty Background Art for animation stage
          setLivingLoadingText(`Pintando Cenário Vazio da Cena ${i + 1}...`);
          const bgUrl = await generateLayerBackgroundImage(pkg.background_prompt, aspectRatio);

          // 2. Keep ONLY non-cast ambient layers BEFORE paying for any sticker API call!
          const ambientCandidates = (pkg.layers || [])
            .filter((l) => !isDuplicateCastLayer(l, castNames))
            .slice(0, 2);

          const layersWithImages: LivingSceneLayer[] = [];
          const preloadedNewLayers: { layer: LivingSceneLayer; img: HTMLImageElement | HTMLCanvasElement }[] = [];
          for (let j = 0; j < ambientCandidates.length; j++) {
            const l = ambientCandidates[j];
            setLivingLoadingText(`Animando elemento ambiente ${j + 1}/${ambientCandidates.length}: ${l.id}...`);
            const rawStickerUrl = await generateLayerStickerImage(l.asset_prompt);
            setLivingLoadingText(`Extraindo fundo transparente (PNG) ${j + 1}...`);
            const transparentPngUrl = await convertAssetToTransparentPng(rawStickerUrl);
            const builtLayer: LivingSceneLayer = {
              id: l.id,
              assetPrompt: l.asset_prompt,
              justificativaCoerencia: l.justificativa_coerencia,
              movementType: l.movement_type,
              direction: l.direction,
              altitude: l.altitude,
              animation: l.animation,
              enterAtSeconds: l.enter_at_seconds,
              durationSeconds: l.duration_seconds,
              position: l.position,
              imageUrl: transparentPngUrl,
            };
            layersWithImages.push(builtLayer);
            const lImg = await preloadImageSafe(transparentPngUrl);
            const lCut = processAvatarCutout(lImg);
            preloadedNewLayers.push({
              layer: builtLayer,
              img: lCut.mode === 'transparent_sprite' ? lCut.canvas : processStickerChromaKey(lImg),
            });
          }

          // Immediately refresh cached background image & ambient layers so old painted-character art is replaced
          if (bgUrl) {
            const freshBgImg = await preloadImageSafe(bgUrl);
            preloadedChapterImages.current.set(i, freshBgImg);
          }
          preloadedLivingLayers.current.set(i, preloadedNewLayers);

          const livingSceneConfig: LivingSceneConfig = {
            storyAnalysis: pkg.story_analysis,
            backgroundPrompt: pkg.background_prompt,
            backgroundImageUrl: bgUrl,
            layers: layersWithImages,
            titleAnimation: (pkg.title_animation as any) || 'cineasta_kids_gold_pop',
          };

          updatedChapters[i] = {
            ...chap,
            generatedImage: bgUrl || chap.generatedImage,
            livingScene: livingSceneConfig,
          };
          hasUpdates = true;
        } catch (err) {
          console.warn(`Erro ao gerar Cena Viva para cena ${i + 1}:`, err);
        }
      }
    }

    if (hasUpdates) {
      const updatedStory = { ...latestStoryRef.current, chapters: updatedChapters };
      latestStoryRef.current = updatedStory;
      if (onUpdateStory) onUpdateStory(updatedStory);
      if (user) {
        try {
          await dbService.updateStory(user.id, updatedStory);
        } catch (e) {
          console.error('Erro ao salvar cenas vivas no banco:', e);
        }
      }
    }

    setLivingScenesLoading(false);
    return true;
  };

  // Change Narrator Voice
  const handleVoiceChange = async (voice: string) => {
    setSelectedVoice(voice);
    setIsPlaying(false);
    const base = latestStoryRef.current;
    const updatedChapters = (base.chapters || []).map((chap) => ({
      ...chap,
      generatedAudio: undefined,
    }));
    const updatedStory = {
      ...base,
      voiceName: voice,
      chapters: updatedChapters,
    };
    latestStoryRef.current = updatedStory;
    if (onUpdateStory) onUpdateStory(updatedStory);
    if (user) {
      try {
        await dbService.updateStory(user.id, updatedStory);
      } catch (e) {
        console.error('Erro ao salvar nova voz:', e);
      }
    }
    await ensureAllVoicesGenerated(voice);
  };

  // Change Aspect Ratio
  const handleAspectRatioChange = async (ratio: '16:9' | '9:16') => {
    setAspectRatio(ratio);
    const updatedStory = { ...latestStoryRef.current, videoAspectRatio: ratio };
    latestStoryRef.current = updatedStory;
    if (onUpdateStory) onUpdateStory(updatedStory);
    if (user) {
      try {
        await dbService.updateStory(user.id, updatedStory);
      } catch (e) {
        console.error('Erro ao salvar formato:', e);
      }
    }
  };

  // Start Interactive Live Playback Mode
  const startPlaybackMode = async () => {
    const prep = await ensureAllVoicesGenerated();
    if (!prep.ok) {
      setExportErrorMessage(
        `${prep.failedTurns.length} fala(s) não puderam ser dubladas agora (${prep.failedTurns
          .slice(0, 3)
          .map((f) => f.speakerName)
          .join(', ')}). Tente novamente em alguns instantes.`
      );
      setRecordStatus('error');
      setMode('record');
      return;
    }
    setMode('playback');
    setCurrentChapterIndex(0);
    setCurrentTurnIndex(0);
    setIsPlaying(true);
  };

  // Start/resume lightweight local Web Audio ambient music bed during live playback
  const ensureLiveMusicBed = async () => {
    if (!liveMusicCtxRef.current || liveMusicCtxRef.current.state === 'closed') {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      liveMusicCtxRef.current = new AudioContextClass();
    }
    const ctx = liveMusicCtxRef.current;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // autoplay policy
      }
    }
    if (!liveMusicBedRef.current) {
      liveMusicBedRef.current = startGentleAmbientMusicBed(ctx, ctx.destination, isMuted ? 0 : 0.04);
    } else {
      liveMusicBedRef.current.setGain(isMuted ? 0 : 0.04, 0.2);
    }
  };

  // Live Canvas Interactive Loop in Playback Mode (supports both legacy chapters and multi-character dialogueTurns)
  useEffect(() => {
    if (mode !== 'playback') {
      if (liveMusicBedRef.current) {
        liveMusicBedRef.current.setGain(0, 0.15);
      }
      return;
    }

    const canvas = liveCanvasRef.current;
    if (!canvas) return;

    const isPortrait = aspectRatio === '9:16';
    canvas.width = isPortrait ? 720 : 1280;
    canvas.height = isPortrait ? 1280 : 720;
    particleSystemRef.current.setDimensions(canvas.width, canvas.height);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const liveChapters = latestStoryRef.current.chapters || [];
    const activeChapter = liveChapters[currentChapterIndex];
    const activeHasTurns = liveChapters.some((c) => Array.isArray(c.dialogueTurns) && c.dialogueTurns.length > 0);

    let itemStartTime = Date.now();
    let itemDuration = 5500;
    let cancelled = false;
    let advanceTimer: number | null = null;

    // Load Image for current chapter
    let currentImg = preloadedChapterImages.current.get(currentChapterIndex);
    if (!currentImg && activeChapter?.generatedImage) {
      preloadImageSafe(activeChapter.generatedImage).then((img) => {
        preloadedChapterImages.current.set(currentChapterIndex, img);
      });
    }

    // Stop previous audio cleanly (zero overlap)
    if (narratorAudioRef.current) {
      narratorAudioRef.current.pause();
      narratorAudioRef.current.onended = null;
      narratorAudioRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    const chapterTurns = activeChapter?.dialogueTurns || [];
    const usingTurns = activeHasTurns && chapterTurns.length > 0;
    const safeTurnIdx = Math.min(currentTurnIndex, Math.max(0, chapterTurns.length - 1));
    const currentTurn = usingTurns ? chapterTurns[safeTurnIdx] : undefined;

    const activeText = currentTurn ? currentTurn.text : activeChapter?.text || '';
    const activeAudioBase64 = currentTurn ? currentTurn.generatedAudio : activeChapter?.generatedAudio;

    const advanceNext = () => {
      if (cancelled) return;
      if (usingTurns && safeTurnIdx < chapterTurns.length - 1) {
        advanceTimer = window.setTimeout(() => {
          if (!cancelled) setCurrentTurnIndex((t) => t + 1);
        }, 320);
      } else if (currentChapterIndex < liveChapters.length - 1) {
        advanceTimer = window.setTimeout(() => {
          if (!cancelled) {
            setCurrentTurnIndex(0);
            setCurrentChapterIndex((prev) => prev + 1);
          }
        }, 700);
      } else {
        setIsPlaying(false);
        if (liveMusicBedRef.current) liveMusicBedRef.current.setGain(0, 0.3);
      }
    };

    if (isPlaying && activeChapter) {
      ensureLiveMusicBed();

      if (activeAudioBase64) {
        try {
          const audioUrl = pcmToWavUrl(activeAudioBase64);
          const audio = new Audio(audioUrl);
          audio.volume = isMuted ? 0 : 1.0;
          narratorAudioRef.current = audio;

          audio.onloadedmetadata = () => {
            itemDuration = Math.max(1200, (audio.duration || 4) * 1000 + 250);
          };

          audio.onended = advanceNext;
          audio.onerror = () => {
            console.warn('Erro ao reproduzir áudio da fala, avançando...');
            advanceTimer = window.setTimeout(advanceNext, 1000);
          };

          audio.play().catch((err) => {
            console.warn('Audio play was interrupted:', err);
          });
        } catch (err) {
          console.warn('Falha ao preparar áudio WAV:', err);
          advanceTimer = window.setTimeout(advanceNext, 2000);
        }
      } else if (activeText) {
        itemDuration = Math.max(3200, activeText.split(' ').length * 360);
        if ('speechSynthesis' in window) {
          const utterance = new SpeechSynthesisUtterance(activeText);
          utterance.lang = 'pt-BR';
          utterance.onend = advanceNext;
          window.speechSynthesis.speak(utterance);
        } else {
          advanceTimer = window.setTimeout(advanceNext, itemDuration);
        }
      }
    }

    const activeSpeakerInfo: ActiveSpeakerInfo | undefined = currentTurn
      ? {
          speakerType: currentTurn.speakerType,
          avatarId: currentTurn.avatarId,
          speakerName: currentTurn.speakerName,
          emotion: currentTurn.emotion,
        }
      : undefined;

    // Filter cast visible in this scene so only relevant avatars appear
    const scenePresentIds = activeChapter?.presentAvatarIds;
    const visibleCast =
      usingTurns && preloadedCastAvatars.current.length > 0
        ? scenePresentIds && scenePresentIds.length > 0
          ? preloadedCastAvatars.current.filter((m) => scenePresentIds.includes(m.id))
          : preloadedCastAvatars.current
        : undefined;

    const liveParadePlans = buildStoryParadePlans(liveChapters, latestStoryRef.current.theme || '');
    const liveNarrativePlan = buildStoryNarrativePlan(liveChapters, latestStoryRef.current.theme || '', aspectRatio);
    const liveParadeKey = usingTurns
      ? `${currentChapterIndex}:${safeTurnIdx}`
      : `${currentChapterIndex}:legacy`;
    const liveParadePlan = liveParadePlans.get(liveParadeKey);
    const liveNarrativeEvent = liveNarrativePlan.get(liveParadeKey);

    const liveEffectCues = resolveTurnEffectCues(currentTurn || activeText, effectsEnabled);
    const liveSfxTimers: number[] = [];
    if (isPlaying && !isMuted && liveEffectCues.length > 0 && liveMusicCtxRef.current) {
      const ctx = liveMusicCtxRef.current;
      const estimatedSec = Math.max(1.5, itemDuration / 1000);
      for (const cue of liveEffectCues) {
        if (!cue.sfx || cue.sfx === 'none') continue;
        const delayMs = Math.max(0, Math.round(cue.startRatio * estimatedSec * 1000));
        const timerId = window.setTimeout(() => {
          if (!cancelled && liveMusicCtxRef.current && liveMusicCtxRef.current.state === 'running') {
            scheduleEffectSfx(liveMusicCtxRef.current, liveMusicCtxRef.current.destination, cue.sfx, liveMusicCtxRef.current.currentTime, 0.9);
          }
        }, delayMs);
        liveSfxTimers.push(timerId);
      }
    }

    const renderLoop = () => {
      if (cancelled) return;
      const elapsed = Date.now() - itemStartTime;
      const turnProg = Math.min(1.0, elapsed / itemDuration);
      const sceneProg = usingTurns
        ? Math.min(1.0, (safeTurnIdx + turnProg) / Math.max(1, chapterTurns.length))
        : turnProg;

      const imgToDraw =
        preloadedChapterImages.current.get(currentChapterIndex) ||
        preloadedChapterImages.current.values().next().value;

      const currentLivingLayers = preloadedLivingLayers.current.get(currentChapterIndex) || [];
      const titleAnim = resolveTitleAnimation(activeChapter);

      if (imgToDraw && ctx) {
        renderMotionSceneFrame({
          ctx,
          canvas,
          img: imgToDraw,
          progress: isPlaying ? sceneProg : 0.5,
          turnProgress: isPlaying ? turnProg : 0.5,
          elapsedMs: elapsed,
          preset: motionPreset,
          mode: motionMode,
          sceneIndex: currentChapterIndex,
          chapterTitle: activeChapter ? activeChapter.title : 'Capítulo',
          chapterText: activeText,
          avatarImages: preloadedAvatarImages.current,
          castAvatars: visibleCast && visibleCast.length > 0 ? visibleCast : preloadedCastAvatars.current,
          activeSpeaker: activeSpeakerInfo,
          livingLayers: currentLivingLayers,
          titleAnimation: titleAnim,
          particleSystem: particleSystemRef.current,
          aspectRatio,
          subtitleStyle,
          paradeEnabled,
          paradeTurnPlan: liveParadePlan,
          effectCues: liveEffectCues,
          narrativeEvent: liveNarrativeEvent,
          hasCleanBackground: Boolean(activeChapter?.livingScene?.backgroundImageUrl),
        });
      }

      liveAnimRef.current = requestAnimationFrame(renderLoop);
    };

    liveAnimRef.current = requestAnimationFrame(renderLoop);

    return () => {
      cancelled = true;
      liveSfxTimers.forEach((tid) => clearTimeout(tid));
      if (advanceTimer) clearTimeout(advanceTimer);
      if (liveAnimRef.current) cancelAnimationFrame(liveAnimRef.current);
    };
  }, [mode, currentChapterIndex, currentTurnIndex, isPlaying, isMuted, motionPreset, motionMode, aspectRatio, subtitleStyle, paradeEnabled, effectsEnabled, isPaidPlan, removeAppBrand, hasDialogueTurns]);

  // Production-grade Client-Side Video Exporter with locked audio/video clock sync.
  // Guarantees: zero silent-gap collapse, zero stale closures, zero clipped start/end syllables,
  // pre-decoded buffers before recording starts, and matched container/extension.
  const exportMotionVideo = async () => {
    cancelExportRef.current = false;
    setExportErrorMessage(null);
    setRecordStatus('preparing');
    setRecordStatusText('Verificando e gerando todas as vozes dos personagens...');
    setRecordProgress(0);
    setVoicePrepProgress(5);

    if (recordedVideoUrlRef.current) {
      URL.revokeObjectURL(recordedVideoUrlRef.current);
      setRecordedVideoUrl(null);
    }
    setMode('record');

    // Helper so no async browser/network call can freeze the export screen forever
    const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error(`Timeout em: ${label}`)), ms);
        promise.then(
          (v) => {
            window.clearTimeout(timer);
            resolve(v);
          },
          (e) => {
            window.clearTimeout(timer);
            reject(e);
          }
        );
      });

    // Unlock AudioContext IMMEDIATELY inside the user click gesture (before async TTS waits!)
    let audioCtx: AudioContext | null = null;
    let stopKeepAlive: (() => void) | null = null;
    let musicBed: AmbientMusicBed | null = null;

    const cleanupAudioResources = () => {
      if (musicBed) {
        musicBed.stop();
        musicBed = null;
      }
      if (stopKeepAlive) {
        stopKeepAlive();
        stopKeepAlive = null;
      }
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
    };

    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      audioCtx = new AudioContextClass();
      if (audioCtx.state === 'suspended') {
        // Never block forever if autoplay policy pauses resume
        audioCtx.resume().catch(() => {});
      }
    } catch {
      audioCtx = null;
    }

    // 1. Ensure ALL voices are ready and read the returned fresh chapters (never stale closure)
    const prep = await ensureAllVoicesGenerated(undefined, () => cancelExportRef.current);
    if (cancelExportRef.current) {
      cleanupAudioResources();
      setRecordStatus('idle');
      setMode('selection');
      return;
    }
    if (!prep.ok) {
      cleanupAudioResources();
      const sampleNames = prep.failedTurns
        .slice(0, 4)
        .map((f) => `Cena ${f.sceneIndex + 1} (${f.speakerName})`)
        .join(', ');
      const firstReason = prep.failedTurns[0]?.reason ? ` Motivo: ${prep.failedTurns[0].reason}` : '';
      setExportErrorMessage(
        `Não foi possível gerar ${prep.failedTurns.length} fala(s) antes de exportar: ${sampleNames}.${firstReason} ` +
          `As vozes já concluídas foram salvas — clique em "Tentar novamente" para completar e exportar.`
      );
      setRecordStatus('error');
      return;
    }

    const exportChapters = prep.chapters;
    if (!exportChapters.length) {
      cleanupAudioResources();
      setExportErrorMessage('Esta história não possui cenas para exportar.');
      setRecordStatus('error');
      return;
    }

    try {
      if (!audioCtx || audioCtx.state === 'closed') {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        audioCtx = new AudioContextClass();
      }
      if (audioCtx.state === 'suspended') {
        await withTimeout(audioCtx.resume(), 2500, 'AudioContext.resume').catch(() => {
          console.warn('AudioContext resume timed out; continuing safely.');
        });
      }

      const canvas = exportCanvasRef.current;
      if (!canvas) {
        throw new Error('Área de renderização do vídeo não encontrada.');
      }

      const isPortrait = aspectRatio === '9:16';
      canvas.width = isPortrait ? 720 : 1280;
      canvas.height = isPortrait ? 1280 : 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Não foi possível inicializar o renderizador 2D.');
      }

      // 3. Preload ALL scene images, 3D parade sprites, 3D effect sprites & pre-decode ALL AudioBuffers BEFORE recording starts
      setRecordStatusText('Preparando imagens e decodificando áudios em alta qualidade...');
      try {
        await withTimeout(
          (async () => {
            await loadParadeLibraryCatalog();
            const exportParadePlans = buildStoryParadePlans(exportChapters, prep.story.theme || '');
            const neededExportVehicles = Array.from(
              new Set(Array.from(exportParadePlans.values()).map((p) => p.vehicle))
            );
            await preloadParadeVehicleSprites(neededExportVehicles);
          })(),
          8000,
          'Parade sprites'
        );
      } catch (libErr) {
        console.warn('Export parade sprite preload fallback:', libErr);
      }
      if (effectsEnabled) {
        try {
          await withTimeout(
            (async () => {
              await loadStoryEffectsCatalog();
              const exportFxIds = new Set<string>();
              for (const ch of exportChapters) {
                const turns = ch.dialogueTurns || [];
                if (turns.length > 0) {
                  for (const t of turns) {
                    for (const cue of resolveTurnEffectCues(t, true)) exportFxIds.add(cue.id);
                  }
                } else {
                  for (const cue of resolveTurnEffectCues(ch.text, true)) exportFxIds.add(cue.id);
                }
              }
              if (exportFxIds.size > 0) {
                await preloadStoryEffectSprites(Array.from(exportFxIds));
              }
            })(),
            8000,
            'Story effect sprites'
          );
        } catch (fxErr) {
          console.warn('Export effects sprite preload fallback:', fxErr);
        }
      }
      const sceneImages: HTMLImageElement[] = [];
      const decodedTurnBuffers: Map<string, AudioBuffer> = new Map();
      const decodedChapterBuffers: Map<number, AudioBuffer> = new Map();

      for (let i = 0; i < exportChapters.length; i++) {
        if (cancelExportRef.current) {
          cleanupAudioResources();
          setRecordStatus('idle');
          setMode('selection');
          return;
        }
        const chap = exportChapters[i];

        let sceneImg = preloadedChapterImages.current.get(i);
        if (!sceneImg) {
          sceneImg = await preloadImageSafe(chap.livingScene?.backgroundImageUrl || chap.generatedImage);
          preloadedChapterImages.current.set(i, sceneImg);
        }
        sceneImages.push(sceneImg);

        const turns = chap.dialogueTurns || [];
        if (turns.length > 0) {
          for (let tIdx = 0; tIdx < turns.length; tIdx++) {
            const turn = turns[tIdx];
            if (!turn.generatedAudio) {
              throw new Error(`Fala sem áudio na Cena ${i + 1} (${turn.speakerName}). Tente exportar novamente.`);
            }
            try {
              const audioBuffer = decodeBase64PCMToAudioBuffer(audioCtx, turn.generatedAudio);
              decodedTurnBuffers.set(`${i}:${tIdx}`, audioBuffer);
            } catch {
              throw new Error(`Áudio corrompido na Cena ${i + 1} (${turn.speakerName}). Tente exportar novamente.`);
            }
          }
        } else if (chap.generatedAudio) {
          try {
            const audioBuffer = decodeBase64PCMToAudioBuffer(audioCtx, chap.generatedAudio);
            decodedChapterBuffers.set(i, audioBuffer);
          } catch {
            throw new Error(`Áudio corrompido na Cena ${i + 1}. Tente exportar novamente.`);
          }
        }
      }

      // Count total segments for smooth progress calculation
      const totalSegments = exportChapters.reduce((sum, ch) => {
        const count = ch.dialogueTurns?.length || 0;
        return sum + (count > 0 ? count : 1);
      }, 0);
      let completedSegments = 0;

      // 4. Setup Audio Graph (recordingDest ALWAYS unmuted & continuous!)
      const recordingDest = audioCtx.createMediaStreamDestination();
      const monitorGain = audioCtx.createGain();
      monitorGain.gain.value = isMuted ? 0 : 1;
      monitorGain.connect(audioCtx.destination);

      // Keepalive digital silence ensures MediaRecorder NEVER collapses pauses or shifts audio!
      stopKeepAlive = attachSilentKeepAlive(audioCtx, recordingDest);

      // Gentle local synthesized ambient music bed (zero 404, zero copyright risk)
      const bgMix = audioCtx.createGain();
      bgMix.gain.value = 1;
      bgMix.connect(recordingDest);
      bgMix.connect(monitorGain);
      musicBed = startGentleAmbientMusicBed(audioCtx, bgMix, 0.032);

      // 5. Capture Canvas Stream & Configure MediaRecorder
      const canvasStream = (canvas as any).captureStream ? (canvas as any).captureStream(30) : null;
      if (!canvasStream) {
        throw new Error('Seu navegador não suporta exportação direta de vídeo via Canvas.');
      }

      const combinedTracks = [...canvasStream.getVideoTracks(), ...recordingDest.stream.getAudioTracks()];
      const combinedStream = new MediaStream(combinedTracks);
      const mimeType = getPreferredVideoMimeType();
      setRecordedMimeType(mimeType);

      const recordedChunks: Blob[] = [];
      let recorderOptions: MediaRecorderOptions = {
        mimeType: mimeType || undefined,
        videoBitsPerSecond: 3500000,
        audioBitsPerSecond: 128000,
      };
      let mediaRecorder: MediaRecorder;
      try {
        mediaRecorder = new MediaRecorder(combinedStream, recorderOptions);
      } catch {
        mediaRecorder = new MediaRecorder(combinedStream, mimeType ? { mimeType } : undefined);
      }

      const stopPromise = new Promise<void>((resolve, reject) => {
        mediaRecorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            recordedChunks.push(event.data);
          }
        };
        mediaRecorder.onerror = (ev: any) => {
          reject(ev?.error || new Error('Erro interno no gravador de vídeo do navegador.'));
        };
        mediaRecorder.onstop = () => resolve();
      });

      const exportParticles = new MotionParticleSystem(motionPreset, canvas.width, canvas.height);
      const exportParadePlans = buildStoryParadePlans(exportChapters, prep.story.theme || '');
      const exportNarrativePlan = buildStoryNarrativePlan(exportChapters, prep.story.theme || '', aspectRatio);

      // Draw very first frame before starting recorder so frame 0 is never black
      const firstChap = exportChapters[0];
      const firstTurn = firstChap.dialogueTurns?.[0];
      const firstKey = firstTurn ? '0:0' : '0:legacy';
      const firstParadePlan = exportParadePlans.get(firstKey);
      const firstNarrativeEvent = exportNarrativePlan.get(firstKey);
      const firstCast =
        firstTurn && preloadedCastAvatars.current.length > 0
          ? firstChap.presentAvatarIds && firstChap.presentAvatarIds.length > 0
            ? preloadedCastAvatars.current.filter((m) => firstChap.presentAvatarIds!.includes(m.id))
            : preloadedCastAvatars.current
          : undefined;
      renderMotionSceneFrame({
        ctx,
        canvas,
        img: sceneImages[0],
        progress: 0,
        turnProgress: 0,
        elapsedMs: 0,
        preset: motionPreset,
        mode: motionMode,
        sceneIndex: 0,
        chapterTitle: firstChap.title,
        chapterText: firstTurn ? firstTurn.text : firstChap.text,
        avatarImages: preloadedAvatarImages.current,
        castAvatars: firstCast && firstCast.length > 0 ? firstCast : preloadedCastAvatars.current,
        activeSpeaker: firstTurn
          ? {
              speakerType: firstTurn.speakerType,
              avatarId: firstTurn.avatarId,
              speakerName: firstTurn.speakerName,
              emotion: firstTurn.emotion,
            }
          : undefined,
        livingLayers: preloadedLivingLayers.current.get(0) || [],
        titleAnimation: resolveTitleAnimation(firstChap),
        particleSystem: exportParticles,
        aspectRatio,
        subtitleStyle,
        paradeEnabled,
        paradeTurnPlan: firstParadePlan,
        narrativeEvent: firstNarrativeEvent,
        hasCleanBackground: Boolean(firstChap.livingScene?.backgroundImageUrl),
      });

      setRecordStatus('recording');
      setRecordStatusText('Gravando cenas com áudio perfeitamente sincronizado...');

      // Start chunked recording (flushes every 1s so long 5-avatar videos never drop tail chunks)
      mediaRecorder.start(1000);

      // Warmup (~220ms) so both video and Opus encoders initialize cleanly BEFORE syllable #1
      const waitFrames = (durationSec: number, drawFrame: (elapsedSec: number) => void) =>
        new Promise<void>((resolve) => {
          const startCtxTime = audioCtx!.currentTime;
          const step = () => {
            const elapsedSec = Math.max(0, audioCtx!.currentTime - startCtxTime);
            drawFrame(elapsedSec);
            if (elapsedSec >= durationSec) {
              resolve();
              return;
            }
            window.setTimeout(step, 33);
          };
          step();
        });

      await waitFrames(0.22, (elapsedSec) => {
        renderMotionSceneFrame({
          ctx,
          canvas,
          img: sceneImages[0],
          progress: 0,
          turnProgress: 0,
          elapsedMs: elapsedSec * 1000,
          preset: motionPreset,
          mode: motionMode,
          sceneIndex: 0,
          chapterTitle: firstChap.title,
          chapterText: firstTurn ? firstTurn.text : firstChap.text,
          avatarImages: preloadedAvatarImages.current,
          castAvatars: firstCast && firstCast.length > 0 ? firstCast : preloadedCastAvatars.current,
          activeSpeaker: firstTurn
            ? {
                speakerType: firstTurn.speakerType,
                avatarId: firstTurn.avatarId,
                speakerName: firstTurn.speakerName,
                emotion: firstTurn.emotion,
              }
            : undefined,
          livingLayers: preloadedLivingLayers.current.get(0) || [],
          titleAnimation: resolveTitleAnimation(firstChap),
          particleSystem: exportParticles,
          aspectRatio,
          subtitleStyle,
          paradeEnabled,
          paradeTurnPlan: firstParadePlan,
          narrativeEvent: firstNarrativeEvent,
          hasCleanBackground: Boolean(firstChap.livingScene?.backgroundImageUrl),
        });
      });

      // Helper to play a pre-decoded AudioBuffer synchronized strictly to audioCtx.currentTime
      const playSegmentAndRender = async (
        audioBuffer: AudioBuffer | undefined,
        fallbackDurationSec: number,
        drawAtElapsed: (elapsedSec: number, totalSec: number) => void,
        onScheduledStart?: (turnStartCtxTime: number, totalSec: number) => void
      ) => {
        const startOffsetSec = 0.03; // tiny lookahead prevents clipped initial consonant
        const tailPadSec = 0.34; // natural breathing room after speech finishes
        const totalSec = audioBuffer
          ? Math.max(1.2, startOffsetSec + audioBuffer.duration + tailPadSec)
          : fallbackDurationSec;

        let speechEnded = !audioBuffer;
        let speechSource: AudioBufferSourceNode | null = null;
        const turnStartCtxTime = audioCtx!.currentTime;
        if (onScheduledStart) {
          onScheduledStart(turnStartCtxTime, totalSec);
        }

        if (audioBuffer) {
          speechSource = audioCtx!.createBufferSource();
          speechSource.buffer = audioBuffer;
          speechSource.connect(recordingDest);
          speechSource.connect(monitorGain);
          speechSource.onended = () => {
            speechEnded = true;
          };
          speechSource.start(turnStartCtxTime + startOffsetSec);
        }

        await new Promise<void>((resolve) => {
          const tick = () => {
            const elapsedSec = Math.max(0, audioCtx!.currentTime - turnStartCtxTime);
            drawAtElapsed(Math.min(elapsedSec, totalSec), totalSec);

            // Wait until BOTH scheduled time has passed AND the audio node actually finished
            if (elapsedSec >= totalSec && (speechEnded || elapsedSec >= totalSec + 0.5)) {
              resolve();
              return;
            }
            window.setTimeout(tick, 33);
          };
          tick();
        });

        // Only disconnect after playback has genuinely completed (never cut words off!)
        if (speechSource) {
          try {
            speechSource.disconnect();
          } catch {
            // ignore
          }
        }
      };

      // 6. Render Scene by Scene & Turn by Turn (locked to audioCtx.currentTime)
      for (let i = 0; i < exportChapters.length; i++) {
        const chap = exportChapters[i];
        const sceneImg = sceneImages[i];
        const chapLivingLayers = preloadedLivingLayers.current.get(i) || [];
        const chapTitleAnim = resolveTitleAnimation(chap);

        const chapterTurns = chap.dialogueTurns || [];
        const usingTurns = chapterTurns.length > 0;
        const visibleCast =
          usingTurns && preloadedCastAvatars.current.length > 0
            ? chap.presentAvatarIds && chap.presentAvatarIds.length > 0
              ? preloadedCastAvatars.current.filter((m) => chap.presentAvatarIds!.includes(m.id))
              : preloadedCastAvatars.current
            : undefined;

        if (usingTurns) {
          let chapterElapsedMs = 0;
          for (let tIdx = 0; tIdx < chapterTurns.length; tIdx++) {
            const turn = chapterTurns[tIdx];
            const audioBuffer = decodedTurnBuffers.get(`${i}:${tIdx}`);
            const fallbackSec = Math.max(2.5, turn.text.split(' ').length * 0.34);
            const activeSpeakerInfo: ActiveSpeakerInfo = {
              speakerType: turn.speakerType,
              avatarId: turn.avatarId,
              speakerName: turn.speakerName,
              emotion: turn.emotion,
            };

            const turnParadePlan = exportParadePlans.get(`${i}:${tIdx}`);
            const turnNarrativeEvent = exportNarrativePlan.get(`${i}:${tIdx}`);
            const turnEffectCues = resolveTurnEffectCues(turn, effectsEnabled);
            setRecordStatusText(`Gravando Cena ${i + 1}/${exportChapters.length} — ${turn.speakerName}...`);

            let lastElapsedSec = 0;
            await playSegmentAndRender(
              audioBuffer,
              fallbackSec,
              (elapsedSec, totalSec) => {
                lastElapsedSec = elapsedSec;
                const turnProg = Math.min(1.0, elapsedSec / Math.max(0.01, totalSec));
                const sceneProg = Math.min(1.0, (tIdx + turnProg) / Math.max(1, chapterTurns.length));

                renderMotionSceneFrame({
                  ctx,
                  canvas,
                  img: sceneImg,
                  progress: sceneProg,
                  turnProgress: turnProg,
                  elapsedMs: chapterElapsedMs + elapsedSec * 1000,
                  preset: motionPreset,
                  mode: motionMode,
                  sceneIndex: i,
                  chapterTitle: chap.title,
                  chapterText: turn.text,
                  avatarImages: preloadedAvatarImages.current,
                  castAvatars: visibleCast && visibleCast.length > 0 ? visibleCast : preloadedCastAvatars.current,
                  activeSpeaker: activeSpeakerInfo,
                  livingLayers: chapLivingLayers,
                  titleAnimation: chapTitleAnim,
                  particleSystem: exportParticles,
                  aspectRatio,
                  subtitleStyle,
                  paradeEnabled,
                  paradeTurnPlan: turnParadePlan,
                  effectCues: turnEffectCues,
                  narrativeEvent: turnNarrativeEvent,
                  hasCleanBackground: Boolean(chap.livingScene?.backgroundImageUrl),
                });
              },
              (turnStartCtxTime, totalSec) => {
                for (const cue of turnEffectCues) {
                  if (!cue.sfx || cue.sfx === 'none') continue;
                  const sfxAt = turnStartCtxTime + Math.max(0.04, cue.startRatio * totalSec);
                  scheduleEffectSfx(audioCtx, recordingDest, cue.sfx, sfxAt, 0.9);
                  scheduleEffectSfx(audioCtx, monitorGain, cue.sfx, sfxAt, 0.9);
                }
              }
            );

            chapterElapsedMs += lastElapsedSec * 1000;
            completedSegments++;
            setRecordProgress(Math.min(99, Math.round((completedSegments / Math.max(1, totalSegments)) * 100)));
          }
        } else {
          // Legacy single-narration chapter
          const audioBuffer = decodedChapterBuffers.get(i);
          const fallbackSec = Math.max(5.0, chap.text.split(' ').length * 0.32);
          const legacyParadePlan = exportParadePlans.get(`${i}:legacy`);
          const legacyNarrativeEvent = exportNarrativePlan.get(`${i}:legacy`);
          const legacyEffectCues = resolveTurnEffectCues(chap.text, effectsEnabled);
          setRecordStatusText(`Gravando Cena ${i + 1}/${exportChapters.length}...`);

          await playSegmentAndRender(
            audioBuffer,
            fallbackSec,
            (elapsedSec, totalSec) => {
              const progress = Math.min(1.0, elapsedSec / Math.max(0.01, totalSec));
              renderMotionSceneFrame({
                ctx,
                canvas,
                img: sceneImg,
                progress,
                elapsedMs: elapsedSec * 1000,
                preset: motionPreset,
                mode: motionMode,
                sceneIndex: i,
                chapterTitle: chap.title,
                chapterText: chap.text,
                avatarImages: preloadedAvatarImages.current,
                livingLayers: chapLivingLayers,
                titleAnimation: chapTitleAnim,
                particleSystem: exportParticles,
                aspectRatio,
                subtitleStyle,
                paradeEnabled,
                paradeTurnPlan: legacyParadePlan,
                effectCues: legacyEffectCues,
                narrativeEvent: legacyNarrativeEvent,
                hasCleanBackground: Boolean(chap.livingScene?.backgroundImageUrl),
              });
            },
            (turnStartCtxTime, totalSec) => {
              for (const cue of legacyEffectCues) {
                if (!cue.sfx || cue.sfx === 'none') continue;
                const sfxAt = turnStartCtxTime + Math.max(0.04, cue.startRatio * totalSec);
                scheduleEffectSfx(audioCtx, recordingDest, cue.sfx, sfxAt, 0.9);
                scheduleEffectSfx(audioCtx, monitorGain, cue.sfx, sfxAt, 0.9);
              }
            }
          );

          completedSegments++;
          setRecordProgress(Math.min(99, Math.round((completedSegments / Math.max(1, totalSegments)) * 100)));
        }
      }

      // 7. Smooth tail fade-out (~450ms) so the very last syllable & frame never truncate
      musicBed.setGain(0, 0.4);
      const lastChap = exportChapters[exportChapters.length - 1];
      const lastImg = sceneImages[sceneImages.length - 1];
      const lastTurnIdx = lastChap.dialogueTurns ? lastChap.dialogueTurns.length - 1 : -1;
      const lastTurn = lastTurnIdx >= 0 ? lastChap.dialogueTurns![lastTurnIdx] : undefined;
      const lastKey =
        lastTurnIdx >= 0 ? `${exportChapters.length - 1}:${lastTurnIdx}` : `${exportChapters.length - 1}:legacy`;
      const lastParadePlan = exportParadePlans.get(lastKey);
      const lastNarrativeEvent = exportNarrativePlan.get(lastKey);
      await waitFrames(0.45, () => {
        renderMotionSceneFrame({
          ctx,
          canvas,
          img: lastImg,
          progress: 1.0,
          turnProgress: 1.0,
          elapsedMs: 0,
          preset: motionPreset,
          mode: motionMode,
          sceneIndex: exportChapters.length - 1,
          chapterTitle: lastChap.title,
          chapterText: lastTurn ? lastTurn.text : lastChap.text,
          avatarImages: preloadedAvatarImages.current,
          castAvatars: preloadedCastAvatars.current,
          activeSpeaker: lastTurn
            ? {
                speakerType: lastTurn.speakerType,
                avatarId: lastTurn.avatarId,
                speakerName: lastTurn.speakerName,
                emotion: lastTurn.emotion,
              }
            : undefined,
          livingLayers: preloadedLivingLayers.current.get(exportChapters.length - 1) || [],
          titleAnimation: resolveTitleAnimation(lastChap),
          particleSystem: exportParticles,
          aspectRatio,
          subtitleStyle,
          paradeEnabled,
          paradeTurnPlan: lastParadePlan,
          narrativeEvent: lastNarrativeEvent,
          hasCleanBackground: Boolean(lastChap.livingScene?.backgroundImageUrl),
        });
      });

      if (mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
      }
      await stopPromise;

      const finalMime = mediaRecorder.mimeType || mimeType || 'video/webm';
      setRecordedMimeType(finalMime);
      const finalBlob = new Blob(recordedChunks, { type: finalMime });
      if (finalBlob.size === 0) {
        throw new Error('O arquivo de vídeo gerado ficou vazio. Tente novamente em uma aba visível.');
      }

      const url = URL.createObjectURL(finalBlob);
      setRecordedVideoUrl(url);
      setRecordProgress(100);
      setRecordStatus('finished');
      setRecordStatusText('Vídeo pronto com áudio sincronizado!');
    } catch (err: any) {
      console.error('Erro ao exportar vídeo:', err);
      setExportErrorMessage(
        err?.message || 'Não foi possível concluir a exportação do vídeo. Tente novamente com a janela visível.'
      );
      setRecordStatus('error');
    } finally {
      cleanupAudioResources();
    }
  };

  const handleDownloadVideo = () => {
    if (!recordedVideoUrl) return;
    const ext = getFileExtensionForMimeType(recordedMimeType);
    const a = document.createElement('a');
    a.href = recordedVideoUrl;
    const cleanTitle = story.title.replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `HistoriaViva_${cleanTitle}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div id="cinema-player-overlay" className="fixed inset-0 z-50 overflow-y-auto bg-black/95 flex items-center justify-center p-3 md:p-6 backdrop-blur-md">
      
      {/* Hidden Offscreen Export Canvas */}
      <canvas
        ref={exportCanvasRef}
        style={{ position: 'absolute', left: '-9999px', top: '0', pointerEvents: 'none' }}
      />

      {/* Main Studio Cabinet Chassis */}
      <div id="cinema-cabinet" className="relative w-full max-w-5xl bg-gradient-to-b from-slate-900 via-gray-900 to-black rounded-3xl border-8 border-cartoon-yellow shadow-2xl overflow-hidden text-white flex flex-col p-4 md:p-6">
        
        {/* Floating Close Button */}
        <button
          id="close-cinema"
          onClick={onClose}
          disabled={recordStatus === 'recording'}
          className="absolute top-4 right-4 bg-cartoon-orange border-4 border-black text-white hover:bg-red-500 rounded-full w-11 h-11 flex items-center justify-center font-heading text-xl cursor-pointer shadow-doodle active:translate-y-1 transition-transform z-50 disabled:opacity-50"
        >
          X
        </button>

        {/* Header with Title & Engine Badge */}
        <div id="cinema-header" className="text-center mb-5 pt-1">
          <div className="inline-flex items-center gap-2 bg-cartoon-yellow/20 border-2 border-cartoon-yellow px-3 py-0.5 rounded-full mb-1">
            <span className="text-xs font-bold text-cartoon-yellow uppercase tracking-widest">
              ⚡ Cineasta Motion Engine (100% Grátis &amp; Local)
            </span>
          </div>
          <h2 className="font-comic text-4xl md:text-5xl text-cartoon-yellow tracking-widest text-stroke-black">
            ESTÚDIO HISTÓRIA VIVA
          </h2>
          <p className="text-cartoon-pink font-heading text-sm md:text-base">
            🎬 Câmera 3D Ken Burns, Partículas Mágicas e Narração Sincronizada!
          </p>
        </div>

        {/* --- 1. SELECTION SPLASH SCREEN --- */}
        {mode === 'selection' && (
          <div id="selection-screen" className="flex flex-col items-center justify-center min-h-[380px] gap-5 py-2">
            
            {/* 1. SELETOR DE PRESET DE ANIMAÇÃO */}
            <div className="w-full max-w-2xl px-4 bg-gray-800/50 border-4 border-black rounded-3xl p-4 shadow-inner">
              <h4 className="font-heading text-base text-cartoon-yellow flex items-center justify-center gap-2 mb-1">
                🎨 Presets de Animação da História
              </h4>
              <p className="text-[11px] text-gray-300 text-center mb-3">
                Escolha a dinâmica visual da câmera e os efeitos de partículas do seu filme:
              </p>

              <div className="grid grid-cols-3 gap-2.5">
                {[
                  {
                    id: 'aventura' as MotionPreset,
                    emoji: '🚀',
                    title: 'Aventura',
                    desc: 'Zoom rápido e dinâmico com faíscas de energia.',
                  },
                  {
                    id: 'calmo' as MotionPreset,
                    emoji: '🌙',
                    title: 'Calmo',
                    desc: 'Zoom suave e sereno com estrelinhas e pó mágico.',
                  },
                  {
                    id: 'divertido' as MotionPreset,
                    emoji: '🎈',
                    title: 'Divertido',
                    desc: 'Movimento alegre e saltitante com chuva de confetes.',
                  },
                ].map((preset) => {
                  const isSel = motionPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      onClick={() => setMotionPreset(preset.id)}
                      className={`relative flex flex-col items-center p-2.5 rounded-2xl border-4 text-center transition-all duration-200 cursor-pointer ${
                        isSel
                          ? 'bg-cartoon-yellow text-black border-black scale-105 shadow-doodle'
                          : 'bg-gray-700/40 text-white border-transparent hover:border-gray-500 hover:bg-gray-700'
                      }`}
                    >
                      <span className="text-3xl mb-0.5">{preset.emoji}</span>
                      <span className="font-heading text-sm font-bold block">{preset.title}</span>
                      <span className={`text-[9px] leading-tight mt-0.5 ${isSel ? 'text-gray-800 font-semibold' : 'text-gray-400'}`}>
                        {preset.desc}
                      </span>
                      {isSel && (
                        <span className="absolute -top-1.5 -right-1.5 bg-cartoon-pink text-white text-[9px] font-heading px-1.5 py-0.5 rounded-full border-2 border-black">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. MODO GRÁTIS VS MODO PREMIUM (HISTÓRIAS VIVAS) */}
            <div className="w-full max-w-2xl px-4 bg-gray-800/50 border-4 border-black rounded-3xl p-4 shadow-inner">
              <h4 className="font-heading text-base text-cartoon-pink flex items-center justify-center gap-2 mb-1">
                ✨ Nível de Produção Visual
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                <button
                  onClick={() => setMotionMode('free')}
                  className={`p-3 rounded-2xl border-3 text-left transition-all cursor-pointer ${
                    motionMode === 'free'
                      ? 'bg-cartoon-blue text-black border-black scale-[1.02] shadow-doodle'
                      : 'bg-gray-700/30 text-white border-transparent hover:border-gray-600'
                  }`}
                >
                  <span className="font-heading text-xs font-bold uppercase tracking-wider block text-cartoon-yellow">
                    🌱 Modo Básico (Grátis)
                  </span>
                  <span className="font-sans text-xs font-bold block mt-1">Efeito Ken Burns Suave</span>
                  <span className="text-[10px] text-gray-300 block mt-0.5">
                    Movimento de zoom na imagem + narração sincronizada + legendas.
                  </span>
                </button>

                <button
                  onClick={() => setMotionMode('premium')}
                  className={`p-3 rounded-2xl border-3 text-left transition-all cursor-pointer ${
                    motionMode === 'premium'
                      ? 'bg-cartoon-pink text-white border-black scale-[1.02] shadow-doodle'
                      : 'bg-gray-700/30 text-white border-transparent hover:border-gray-600'
                  }`}
                >
                  <span className="font-heading text-xs font-bold uppercase tracking-wider block text-cartoon-yellow">
                    ⭐ Modo Premium (História Viva)
                  </span>
                  <span className="font-sans text-xs font-bold block mt-1">
                    Atores em Caminhada Real + Parallax 3D + Partículas
                  </span>
                  <span className="text-[10px] text-gray-200 block mt-0.5">
                    Animais e personagens atravessam a cena caminhando em sincronia com a narração!
                  </span>
                </button>
              </div>
            </div>

            {/* 3. ESTILO DE LEGENDA (ALTA RETENÇÃO OU TELA LIMPA) */}
            <div className="w-full max-w-2xl px-4 bg-gray-800/50 border-4 border-black rounded-3xl p-4 shadow-inner">
              <h4 className="font-heading text-base text-cartoon-yellow flex items-center justify-center gap-2 mb-1">
                💬 Exibição de Legendas &amp; Retenção
              </h4>
              <p className="text-[11px] text-gray-300 text-center mb-3">
                Escolha como a narrativa será apresentada visualmente na tela:
              </p>

              <div className="grid grid-cols-3 gap-2.5">
                {[
                  {
                    id: 'karaoke' as SubtitleStyle,
                    emoji: '🎤',
                    title: 'Dinâmica (Shorts)',
                    desc: 'Karaokê dinâmico palavra a palavra com destaque amarelo.',
                  },
                  {
                    id: 'clean' as SubtitleStyle,
                    emoji: '🖼️',
                    title: 'Tela Limpa',
                    desc: 'Zero texto na tela para máxima imersão visual e cinema.',
                  },
                  {
                    id: 'classic' as SubtitleStyle,
                    emoji: '📝',
                    title: 'Clássica',
                    desc: 'Legenda padrão na base do vídeo.',
                  },
                ].map((st) => {
                  const isSel = subtitleStyle === st.id;
                  return (
                    <button
                      key={st.id}
                      onClick={() => setSubtitleStyle(st.id)}
                      className={`relative flex flex-col items-center p-2.5 rounded-2xl border-4 text-center transition-all duration-200 cursor-pointer ${
                        isSel
                          ? 'bg-cartoon-yellow text-black border-black scale-105 shadow-doodle'
                          : 'bg-gray-700/40 text-white border-transparent hover:border-gray-500 hover:bg-gray-700'
                      }`}
                    >
                      <span className="text-2xl mb-0.5">{st.emoji}</span>
                      <span className="font-heading text-xs font-bold block">{st.title}</span>
                      <span className={`text-[9px] leading-tight mt-0.5 ${isSel ? 'text-gray-800 font-semibold' : 'text-gray-400'}`}>
                        {st.desc}
                      </span>
                      {isSel && (
                        <span className="absolute -top-1.5 -right-1.5 bg-cartoon-pink text-white text-[9px] font-heading px-1.5 py-0.5 rounded-full border-2 border-black">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3B. DESFILE SURPRESA DOS PERSONAGENS FALANTES */}
            <div className="w-full max-w-2xl px-4 bg-gray-800/50 border-4 border-black rounded-3xl p-4 shadow-inner">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-left">
                  <h4 className="font-heading text-base text-cartoon-yellow flex items-center gap-2">
                    🎬 Direção de Cena dos Personagens
                  </h4>
                  <p className="text-[11px] text-gray-300 mt-0.5 leading-snug">
                    Personagens entram proporcionais ao quadro, param para falar/pensar com sombra de contato e só atravessam obstáculos ou usam veículos quando a fala justifica (sem microfones ou foguetes fora de contexto).
                  </p>
                  {(() => {
                    const auditPlan = buildStoryNarrativePlan(chapters, story.theme || '', aspectRatio);
                    const audit = auditStoryDirection(auditPlan, chapters, story.theme || '', story.characters || []);
                    return (
                      <div className="mt-2 text-[10px] font-sans rounded-lg px-2.5 py-1.5 bg-gray-900/70 border border-gray-700 text-gray-200">
                        {audit.ok && audit.issues.length === 0 ? (
                          <span className="text-cartoon-green font-bold">
                            ✓ Revisão pré-exportação OK ({audit.summary.totalEvents} eventos, {audit.summary.vehicleEvents} veículo(s), {audit.summary.guardedQuestions} pausa(s) de pergunta)
                          </span>
                        ) : (
                          <span className="text-cartoon-yellow font-bold">
                            ⚠ {audit.issues.length} alerta(s) de direção: {audit.issues[0]?.message}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    onClick={() => setParadeEnabled(true)}
                    className={`px-3.5 py-2 rounded-xl border-3 font-heading text-xs transition-all cursor-pointer ${
                      paradeEnabled
                        ? 'bg-cartoon-green text-black border-black scale-105 shadow-doodle'
                        : 'bg-gray-700/50 text-gray-200 border-transparent hover:border-gray-500'
                    }`}
                  >
                    ✓ Ativado
                  </button>
                  <button
                    onClick={() => setParadeEnabled(false)}
                    className={`px-3.5 py-2 rounded-xl border-3 font-heading text-xs transition-all cursor-pointer ${
                      !paradeEnabled
                        ? 'bg-cartoon-orange text-white border-black scale-105 shadow-doodle'
                        : 'bg-gray-700/50 text-gray-200 border-transparent hover:border-gray-500'
                    }`}
                  >
                    Clássico
                  </button>
                </div>
              </div>
            </div>

            {/* 3B2. EFEITOS 3D SINCRONIZADOS COM A FALA */}
            <div className="w-full max-w-2xl px-4 bg-gray-800/50 border-4 border-black rounded-3xl p-4 shadow-inner">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-left">
                  <h4 className="font-heading text-base text-cartoon-yellow flex items-center gap-2">
                    🌸 Efeitos 3D Sincronizados
                  </h4>
                  <p className="text-[11px] text-gray-300 mt-0.5 leading-snug">
                    Flores brotam atrás do personagem, estrelas cadentes, chuva suave, bolhas e peças 3D da biblioteca surgem junto com a narração — sem cobrir o rosto nem as legendas.
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    onClick={() => setEffectsEnabled(true)}
                    className={`px-3.5 py-2 rounded-xl border-3 font-heading text-xs transition-all cursor-pointer ${
                      effectsEnabled
                        ? 'bg-cartoon-green text-black border-black scale-105 shadow-doodle'
                        : 'bg-gray-700/50 text-gray-200 border-transparent hover:border-gray-500'
                    }`}
                  >
                    ✓ Ativado
                  </button>
                  <button
                    onClick={() => setEffectsEnabled(false)}
                    className={`px-3.5 py-2 rounded-xl border-3 font-heading text-xs transition-all cursor-pointer ${
                      !effectsEnabled
                        ? 'bg-gray-700 text-white border-black scale-105 shadow-doodle'
                        : 'bg-gray-700/50 text-gray-200 border-transparent hover:border-gray-500'
                    }`}
                  >
                    Desligado
                  </button>
                </div>
              </div>
            </div>

            {/* 3C. MARCA CINEASTA KIDS (EXCLUSIVO PLANO PAGO) */}
            <div className="w-full max-w-2xl px-4 bg-gray-800/50 border-4 border-black rounded-3xl p-4 shadow-inner">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-left">
                  <h4 className="font-heading text-base text-cartoon-yellow flex items-center gap-2">
                    ✨ Nome "Cineasta Kids" na Tela
                    {!isPaidPlan && (
                      <span className="text-[10px] bg-cartoon-pink text-white px-2 py-0.5 rounded-full border-2 border-black">
                        Plano Pro
                      </span>
                    )}
                  </h4>
                  <p className="text-[11px] text-gray-300 mt-0.5 leading-snug">
                    {isPaidPlan
                      ? 'Como assinante, você pode remover a marca Cineasta Kids da reprodução e do vídeo exportado.'
                      : 'Disponível para remover a marca da tela e do vídeo exportado nos planos pagos.'}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!isPaidPlan}
                    onClick={() => isPaidPlan && setRemoveAppBrand(true)}
                    className={`px-3.5 py-2 rounded-xl border-3 font-heading text-xs transition-all ${
                      !isPaidPlan
                        ? 'bg-gray-700/40 text-gray-400 border-gray-600 cursor-not-allowed opacity-75'
                        : removeAppBrand
                        ? 'bg-cartoon-green text-black border-black scale-105 shadow-doodle cursor-pointer'
                        : 'bg-gray-700/50 text-gray-200 border-transparent hover:border-gray-500 cursor-pointer'
                    }`}
                  >
                    {isPaidPlan ? '✓ Sem Marca' : '🔒 Sem Marca'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRemoveAppBrand(false)}
                    className={`px-3.5 py-2 rounded-xl border-3 font-heading text-xs transition-all cursor-pointer ${
                      !isPaidPlan || !removeAppBrand
                        ? 'bg-cartoon-yellow text-black border-black scale-105 shadow-doodle'
                        : 'bg-gray-700/50 text-gray-200 border-transparent hover:border-gray-500'
                    }`}
                  >
                    Mostrar Logo
                  </button>
                </div>
              </div>
            </div>

            {/* 4. VOZ DO DUBLADOR & FORMATO DA TELA */}
            <div className="w-full max-w-2xl px-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Voz do Dublador */}
              <div className="bg-gray-800/40 border-4 border-black rounded-3xl p-3 shadow-inner">
                <h5 className="font-heading text-xs text-cartoon-yellow text-center mb-1.5">
                  🗣️ Voz do Narrador
                </h5>
                <select
                  value={selectedVoice}
                  onChange={(e) => handleVoiceChange(e.target.value)}
                  className="w-full p-2 bg-slate-900 border-2 border-black rounded-xl text-white font-bold font-sans text-xs cursor-pointer outline-none"
                >
                  {[
                    { id: 'Puck', label: '👦 Tio Cine (Alegre)' },
                    { id: 'Kore', label: '👧 Tia Cine (Moderna)' },
                    { id: 'Aoede', label: '👩 Mamãe (Doce)' },
                    { id: 'Charon', label: '👨 Papai / Tio (Sério)' },
                    { id: 'Fenrir', label: '🦁 Monstro (Forte)' },
                  ].map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Formato da Tela */}
              <div className="bg-gray-800/40 border-4 border-black rounded-3xl p-3 shadow-inner flex items-center justify-around">
                <button
                  onClick={() => handleAspectRatioChange('16:9')}
                  className={`px-3 py-1.5 rounded-xl font-heading text-xs font-bold border-2 transition-all ${
                    aspectRatio === '16:9'
                      ? 'bg-cartoon-yellow text-black border-black shadow-sm scale-105'
                      : 'text-gray-300 border-transparent hover:bg-gray-700'
                  }`}
                >
                  📺 16:9 Paisagem
                </button>
                <button
                  onClick={() => handleAspectRatioChange('9:16')}
                  className={`px-3 py-1.5 rounded-xl font-heading text-xs font-bold border-2 transition-all ${
                    aspectRatio === '9:16'
                      ? 'bg-cartoon-yellow text-black border-black shadow-sm scale-105'
                      : 'text-gray-300 border-transparent hover:bg-gray-700'
                  }`}
                >
                  📱 9:16 Celular
                </button>
              </div>
            </div>

            {/* BOTÕES DE AÇÃO: ASSISTIR OU EXPORTAR */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full max-w-2xl px-4 mt-1">
              <button
                onClick={startPlaybackMode}
                disabled={voicesLoading || livingScenesLoading}
                className="bg-cartoon-blue hover:bg-blue-400 text-black border-4 border-black font-heading rounded-2xl p-5 shadow-doodle hover:translate-x-0.5 hover:translate-y-0.5 active:translate-y-1 transition-all text-center flex flex-col items-center gap-2 cursor-pointer"
              >
                <span className="text-4xl">🍿</span>
                <span className="text-xl font-black">1. Assistir História Viva</span>
                <span className="text-xs text-gray-800">
                  Player animado interativo na tela em tempo real!
                </span>
              </button>

              <button
                onClick={exportMotionVideo}
                disabled={voicesLoading || livingScenesLoading}
                className="bg-cartoon-yellow hover:bg-yellow-400 text-black border-4 border-black font-heading rounded-2xl p-5 shadow-doodle hover:translate-x-0.5 hover:translate-y-0.5 active:translate-y-1 transition-all text-center flex flex-col items-center gap-2 cursor-pointer"
              >
                <span className="text-4xl">📥</span>
                <span className="text-xl font-black">2. Exportar Vídeo (.WEBM)</span>
                <span className="text-xs text-gray-800">
                  Gera arquivo de vídeo em 1080p 100% no seu navegador!
                </span>
              </button>
            </div>

            {/* BOTÃO CENA VIVA EM CAMADAS (ANTI-ANACRONISMO) */}
            <div className="w-full max-w-2xl px-4 mt-1">
              <button
                onClick={ensureLivingScenesGenerated}
                disabled={voicesLoading || livingScenesLoading}
                className="w-full bg-gradient-to-r from-amber-400 via-pink-400 to-purple-500 hover:opacity-95 text-black border-4 border-black font-heading rounded-2xl p-3.5 shadow-doodle hover:translate-x-0.5 hover:translate-y-0.5 transition-all text-center flex items-center justify-center gap-3 cursor-pointer"
              >
                <span className="text-3xl animate-bounce">✨</span>
                <div className="text-left">
                  <span className="font-comic font-black text-sm uppercase block tracking-wider text-black">
                    Gerar Camadas Vivas (Zero Anacronismo + Pop Bounce + Título 3D)
                  </span>
                  <span className="text-[11px] font-sans font-bold text-gray-900 block">
                    {chapters.filter((c) => c.livingScene?.layers && c.livingScene.layers.length > 0).length} de {chapters.length} cenas configuradas com camadas semânticas
                  </span>
                </div>
              </button>
            </div>

            {livingScenesLoading && (
              <div className="absolute inset-0 bg-black/95 flex flex-col items-center justify-center font-heading text-xl gap-4 rounded-3xl z-50 animate-fade-in">
                <div className="text-7xl animate-spin mb-2">🎨</div>
                <div className="text-cartoon-yellow text-center px-6 font-comic text-2xl uppercase tracking-wider">
                  MOTOR DE CENAS VIVAS PREMIUM
                </div>
                <div className="text-white text-center text-xs px-6 max-w-md font-sans">
                  {livingLoadingText || 'Analisando semântica e renderizando camadas...'}
                </div>
              </div>
            )}

            {voicesLoading && !livingScenesLoading && (
              <div className="absolute inset-0 bg-black/95 flex flex-col items-center justify-center font-heading text-xl gap-4 rounded-3xl z-50 animate-fade-in">
                <div className="text-7xl animate-bounce mb-2">📽️</div>
                <div className="text-cartoon-yellow text-center px-6 font-comic text-2xl uppercase tracking-wider">
                  ESTÚDIO DE DUBLAGEM MÁGICA
                </div>
                <div className="text-white text-center text-xs px-6 max-w-md font-sans">
                  {voiceLoadingText || 'Sincronizando as vozes dos personagens...'}
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- 2. INTERACTIVE LIVE CANVAS PLAYBACK --- */}
        {mode === 'playback' && (
          <div id="playback-screen" className="flex flex-col gap-4">
            
            {/* The Live Rendered Canvas Screen */}
            <div className="relative w-full max-w-3xl mx-auto aspect-video rounded-2xl border-4 border-gray-700 bg-black shadow-inner overflow-hidden flex items-center justify-center">
              <canvas
                ref={liveCanvasRef}
                className="w-full h-full object-contain"
              />

              {!isPlaying && (
                <div className="absolute inset-0 bg-black/60 flex items-center justify-center backdrop-blur-xs">
                  <button
                    onClick={() => setIsPlaying(true)}
                    className="bg-cartoon-yellow text-black border-4 border-black font-heading text-2xl px-6 py-3 rounded-2xl shadow-doodle hover:scale-105 transition-transform cursor-pointer"
                  >
                    ▶️ Continuar Filme
                  </button>
                </div>
              )}
            </div>

            {/* Playback Controls & Progress Bar */}
            <div className="w-full max-w-3xl mx-auto flex flex-col gap-3 bg-gray-900 border-4 border-black p-4 rounded-2xl shadow-doodle">
              
              {/* Timeline Indicator */}
              <div className="w-full bg-gray-800 rounded-full h-3 border-2 border-black overflow-hidden">
                <div
                  className="bg-cartoon-blue h-full transition-all duration-300"
                  style={{ width: `${((currentChapterIndex + 1) / chapters.length) * 100}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-cartoon-pink font-heading text-sm">
                  Cena {currentChapterIndex + 1} de {chapters.length}: {currentChapter?.title}
                  {activeTurn && (
                    <span className="ml-2 inline-block bg-cartoon-yellow text-black px-2 py-0.5 rounded-full text-[11px] border border-black">
                      🗣️ {activeTurn.speakerName} ({currentTurnIndex + 1}/{currentTurns.length})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setCurrentTurnIndex(0);
                      setCurrentChapterIndex((p) => Math.max(0, p - 1));
                    }}
                    disabled={currentChapterIndex === 0}
                    className="bg-cartoon-green text-black border-2 border-black font-heading rounded-lg px-3 py-1.5 hover:bg-green-400 disabled:opacity-50 text-xs cursor-pointer"
                  >
                    ⬅️ Anterior
                  </button>

                  <button
                    onClick={() => setIsPlaying(!isPlaying)}
                    className={`border-2 border-black font-heading rounded-lg px-4 py-1.5 text-xs text-black cursor-pointer ${
                      isPlaying ? 'bg-cartoon-yellow hover:bg-yellow-400' : 'bg-cartoon-pink hover:bg-pink-400'
                    }`}
                  >
                    {isPlaying ? '⏸️ Pausar' : '▶️ Assistir'}
                  </button>

                  <button
                    onClick={() => {
                      setCurrentTurnIndex(0);
                      setCurrentChapterIndex((p) => Math.min(chapters.length - 1, p + 1));
                    }}
                    disabled={currentChapterIndex === chapters.length - 1}
                    className="bg-cartoon-green text-black border-2 border-black font-heading rounded-lg px-3 py-1.5 hover:bg-green-400 disabled:opacity-50 text-xs cursor-pointer"
                  >
                    Próxima ➡️
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setIsMuted(!isMuted)}
                    className="bg-gray-800 border-2 border-black px-2.5 py-1 rounded-lg text-sm cursor-pointer"
                  >
                    {isMuted ? '🔇 Mudo' : '🔊 Som'}
                  </button>
                  <button
                    onClick={() => {
                      setMode('selection');
                      setIsPlaying(false);
                    }}
                    className="bg-cartoon-orange text-white border-2 border-black font-heading px-3 py-1 rounded-lg text-xs cursor-pointer"
                  >
                    Voltar Menu
                  </button>
                </div>
              </div>
            </div>

          </div>
        )}

        {/* --- 3. EXPORT / RECORDING PROGRESS SCREEN --- */}
        {mode === 'record' && (
          <div id="recording-studio-screen" className="flex flex-col items-center justify-center p-6 gap-5 text-center">

            {recordStatus === 'preparing' && (
              <div className="my-4 w-full max-w-lg bg-gray-900 border-4 border-black p-6 rounded-3xl shadow-cartoon">
                <div className="text-5xl mb-3 animate-bounce">🎙️</div>
                <h3 className="font-heading text-2xl text-cartoon-yellow mb-2">
                  Preparando Vozes e Áudios
                </h3>
                <p className="text-xs text-gray-200 font-sans mb-4">
                  {recordStatusText || voiceLoadingText || 'Verificando todas as falas para garantir sincronia perfeita...'}
                </p>
                <div className="flex mb-1.5 items-center justify-between text-[11px] font-bold text-cartoon-yellow">
                  <span>PROGRESSO DA DUBLAGEM</span>
                  <span>{voicePrepProgress}%</span>
                </div>
                <div className="overflow-hidden h-4 flex rounded-lg bg-gray-800 border-2 border-black mb-4">
                  <div
                    style={{ width: `${Math.max(4, voicePrepProgress)}%` }}
                    className="bg-cartoon-yellow transition-all duration-300"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    cancelExportRef.current = true;
                    setRecordStatusText('Cancelando (as vozes já prontas ficam salvas)...');
                  }}
                  className="bg-gray-800 hover:bg-gray-700 text-white border-2 border-black font-heading text-xs px-4 py-2 rounded-xl cursor-pointer"
                >
                  Cancelar Exportação
                </button>
              </div>
            )}
            
            {recordStatus === 'recording' && (
              <div className="my-4 w-full max-w-lg bg-gray-900 border-4 border-black p-6 rounded-3xl shadow-cartoon relative overflow-hidden">
                <div className="flex items-center justify-center gap-2 mb-2">
                  <div className="w-3 h-3 bg-red-600 rounded-full animate-pulse"></div>
                  <span className="text-xs text-red-500 font-bold tracking-widest font-mono">EXPORTANDO HISTÓRIA VIVA</span>
                </div>

                <div className="text-5xl mb-3 animate-bounce">🎬</div>
                <h3 className="font-heading text-2xl text-cartoon-orange mb-1">
                  Gravando seu Filme!
                </h3>
                <p className="text-xs text-gray-300 mb-5 font-sans">
                  {recordStatusText || 'Sincronizando movimentos de câmera, partículas e vozes...'}
                </p>

                {/* Progress bar */}
                <div className="relative pt-1">
                  <div className="flex mb-2 items-center justify-between">
                    <span className="text-[11px] font-bold text-cartoon-yellow uppercase">
                      Progresso da Gravação
                    </span>
                    <span className="text-sm font-bold text-cartoon-yellow">
                      {recordProgress}%
                    </span>
                  </div>
                  <div className="overflow-hidden h-5 text-xs flex rounded-lg bg-gray-800 border-2 border-black">
                    <div
                      style={{ width: `${recordProgress}%` }}
                      className="shadow-none flex flex-col text-center whitespace-nowrap text-white justify-center bg-cartoon-green transition-all duration-200"
                    />
                  </div>
                </div>

                <p className="text-[10px] text-cartoon-yellow mt-3 font-semibold">
                  Mantenha esta janela aberta e visível enquanto o vídeo é gravado.
                </p>
              </div>
            )}

            {recordStatus === 'finished' && (
              <div className="my-6 flex flex-col items-center gap-5">
                <span className="text-6xl animate-bounce">🎉🎬</span>
                <h3 className="font-heading text-3xl text-cartoon-green">
                  História Viva Pronta para Baixar!
                </h3>
                <p className="text-sm text-gray-300 max-w-md">
                  Seu filme foi gravado com todas as vozes verificadas e áudio sincronizado do início ao fim!
                </p>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={handleDownloadVideo}
                    className="bg-cartoon-yellow hover:bg-yellow-400 text-black border-4 border-black font-heading text-xl px-8 py-3.5 rounded-2xl shadow-doodle hover:translate-x-0.5 hover:translate-y-0.5 active:translate-y-1 transition-all cursor-pointer"
                  >
                    📥 Baixar Vídeo ({getVideoFormatLabel(recordedMimeType)})
                  </button>
                  <button
                    onClick={() => setMode('selection')}
                    className="bg-gray-800 hover:bg-gray-700 text-white border-4 border-black font-heading text-lg px-6 py-3.5 rounded-2xl shadow-doodle transition-all cursor-pointer"
                  >
                    Voltar ao Menu
                  </button>
                </div>
              </div>
            )}

            {recordStatus === 'error' && (
              <div className="my-6 flex flex-col items-center gap-4 bg-black/50 p-6 rounded-2xl border-4 border-cartoon-yellow max-w-md">
                <span className="text-5xl">⚠️</span>
                <h3 className="font-heading text-xl text-cartoon-yellow font-bold">
                  Aviso da Exportação
                </h3>
                <p className="text-xs text-gray-200 leading-relaxed text-left">
                  {exportErrorMessage ||
                    'Houve um problema ao preparar o vídeo. Você pode tentar novamente ou assistir no Modo Cinema Interativo.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    onClick={exportMotionVideo}
                    className="bg-cartoon-green text-black border-2 border-black font-heading px-5 py-2.5 rounded-xl hover:bg-green-400 cursor-pointer"
                  >
                    🔄 Tentar novamente
                  </button>
                  <button
                    onClick={() => setMode('selection')}
                    className="bg-cartoon-orange text-white border-2 border-black font-heading px-5 py-2.5 rounded-xl hover:bg-orange-500 cursor-pointer"
                  >
                    Voltar ao Menu
                  </button>
                </div>
              </div>
            )}

          </div>
        )}

      </div>
    </div>
  );
};

export default CineastaPlayer;

import React, { useEffect, useRef, useState } from 'react';
import { Story, StoryChapter, Avatar, LivingSceneLayer, LivingSceneConfig } from '../types';
import Button from './ui/Button';
import Card from './ui/Card';
import {
  generateSpeech,
  generateLivingScenePackage,
  generateLayerBackgroundImage,
  generateLayerStickerImage,
} from '../services/geminiService';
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
  processStickerChromaKey,
  convertAssetToTransparentPng,
} from '../services/cineastaMotionEngine';

interface CineastaPlayerProps {
  story: Story;
  onClose: () => void;
  onUpdateStory?: (updatedStory: Story) => void;
  initialMode?: 'selection' | 'playback' | 'record';
}

const CINEMA_MUSIC_URL = 'https://cdn.jsdelivr.net/gh/shotstack/test-media@main/audio/happy.mp3';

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
  const [selectedVoice, setSelectedVoice] = useState<string>(story.voiceName || 'Puck');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16'>(story.videoAspectRatio || '16:9');

  // Playback Control States
  const [currentChapterIndex, setCurrentChapterIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [voicesLoading, setVoicesLoading] = useState(false);
  const [voiceLoadingText, setVoiceLoadingText] = useState('');

  // Export / Recording States
  const [recordProgress, setRecordProgress] = useState(0);
  const [recordStatus, setRecordStatus] = useState<'idle' | 'preparing' | 'recording' | 'finished' | 'error'>('idle');
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);

  // Live Canvas and Audio References
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const exportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveAnimRef = useRef<number | null>(null);
  const particleSystemRef = useRef<MotionParticleSystem>(new MotionParticleSystem('calmo', 1280, 720));

  const narratorAudioRef = useRef<HTMLAudioElement | null>(null);
  const bgMusicAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);

  // Cached Preloaded Images
  const preloadedChapterImages = useRef<Map<number, HTMLImageElement>>(new Map());
  const preloadedAvatarImages = useRef<HTMLImageElement[]>([]);
  const preloadedLivingLayers = useRef<Map<number, { layer: LivingSceneLayer; img: HTMLImageElement | HTMLCanvasElement }[]>>(new Map());

  const chapters = story.chapters || [];
  const currentChapter = chapters[currentChapterIndex];

  // Living Scene Generation States
  const [livingScenesLoading, setLivingScenesLoading] = useState(false);
  const [livingLoadingText, setLivingLoadingText] = useState('');

  // Initialize Background Ambient Music
  useEffect(() => {
    const music = new Audio(CINEMA_MUSIC_URL);
    music.loop = true;
    music.volume = 0.15;
    bgMusicAudioRef.current = music;

    return () => {
      music.pause();
      if (narratorAudioRef.current) narratorAudioRef.current.pause();
      if (liveAnimRef.current) cancelAnimationFrame(liveAnimRef.current);
      if (activeBlobUrlRef.current) URL.revokeObjectURL(activeBlobUrlRef.current);
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Update Mute Status
  useEffect(() => {
    if (bgMusicAudioRef.current) {
      bgMusicAudioRef.current.volume = isMuted ? 0 : 0.15;
    }
    if (narratorAudioRef.current) {
      narratorAudioRef.current.volume = isMuted ? 0 : 1.0;
    }
  }, [isMuted]);

  // Update Particle System preset when changed
  useEffect(() => {
    particleSystemRef.current.setPreset(motionPreset);
  }, [motionPreset]);

  // Preload Scene, Avatar and Living Layer Images
  useEffect(() => {
    const preloadAll = async () => {
      // Preload Chapter Images
      for (let i = 0; i < chapters.length; i++) {
        const chap = chapters[i];
        if (chap.generatedImage && !preloadedChapterImages.current.has(i)) {
          const img = await preloadImageSafe(chap.generatedImage);
          preloadedChapterImages.current.set(i, img);
        }

        // Preload Living Scene Layers with Auto Chroma Key
        if (chap.livingScene?.layers && chap.livingScene.layers.length > 0) {
          const loadedLayers: { layer: LivingSceneLayer; img: HTMLImageElement | HTMLCanvasElement }[] = [];
          for (const l of chap.livingScene.layers) {
            if (l.imageUrl) {
              const lImg = await preloadImageSafe(l.imageUrl);
              const cleanCanvas = processStickerChromaKey(lImg);
              loadedLayers.push({ layer: l, img: cleanCanvas });
            }
          }
          preloadedLivingLayers.current.set(i, loadedLayers);
        }
      }
      // Preload Avatar Images
      if (story.characters && story.characters.length > 0) {
        const avImgs: HTMLImageElement[] = [];
        for (const char of story.characters.slice(0, 2)) {
          if (char.imageUrl) {
            const img = await preloadImageSafe(char.imageUrl);
            avImgs.push(img);
          }
        }
        preloadedAvatarImages.current = avImgs;
      }
    };
    preloadAll();
  }, [story]);

  // Convert Base64 PCM to playable WAV Blob URL
  const pcmToWavUrl = (base64PCM: string, sampleRate = 24000): string => {
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
    }
    const cleanBase64 = base64PCM.includes('base64,') ? base64PCM.split('base64,')[1] : base64PCM;
    const binaryString = window.atob(cleanBase64.trim());
    const len = binaryString.length;

    const pcmBuffer = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      pcmBuffer[i] = binaryString.charCodeAt(i);
    }

    const wavHeader = new ArrayBuffer(44);
    const view = new DataView(wavHeader);
    const writeString = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    const numChannels = 1;
    const bitsPerSample = 16;
    const fileSize = 36 + len;

    writeString(0, 'RIFF');
    view.setUint32(4, fileSize, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
    view.setUint16(32, numChannels * (bitsPerSample / 8), true);
    view.setUint16(34, bitsPerSample, true);
    writeString(36, 'data');
    view.setUint32(40, len, true);

    const blob = new Blob([wavHeader, pcmBuffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    activeBlobUrlRef.current = url;
    return url;
  };

  // Ensure all chapters have generated speech tracks before recording or playing
  const ensureAllVoicesGenerated = async (overrideVoice?: string): Promise<boolean> => {
    const voiceToUse = overrideVoice || selectedVoice;
    setVoicesLoading(true);
    setVoiceLoadingText('Preparando dublagens mágicas...');

    const updatedChapters = [...story.chapters];
    let hasUpdates = false;

    for (let i = 0; i < updatedChapters.length; i++) {
      const chap = updatedChapters[i];
      if (!chap.generatedAudio) {
        setVoiceLoadingText(`Dublando Cena ${i + 1} de ${updatedChapters.length}...`);
        try {
          const audio = await generateSpeech(chap.text, voiceToUse);
          if (audio) {
            updatedChapters[i] = { ...chap, generatedAudio: audio };
            hasUpdates = true;
          }
        } catch (err) {
          console.warn(`Erro ao narrar cena ${i + 1}:`, err);
        }
      }
    }

    if (hasUpdates) {
      const updatedStory = { ...story, chapters: updatedChapters, voiceName: voiceToUse };
      if (onUpdateStory) onUpdateStory(updatedStory);
      if (user) {
        try {
          await dbService.updateStory(user.id, updatedStory);
        } catch (e) {
          console.error('Erro ao salvar no banco:', e);
        }
      }
    }

    setVoicesLoading(false);
    return true;
  };

  // Generate Layered Living Scenes with Semantic Coherence (Atores em Movimento Real)
  const ensureLivingScenesGenerated = async (): Promise<boolean> => {
    setLivingScenesLoading(true);
    setLivingLoadingText('Criando Atores Vivos com Ciclo de Caminhada e Cenário...');
    const updatedChapters = [...story.chapters];
    let hasUpdates = false;

    const charsDesc = (story.characters || []).map((c) => `${c.name} (${c.description || ''})`).join(', ');

    for (let i = 0; i < updatedChapters.length; i++) {
      const chap = updatedChapters[i];
      if (!chap.livingScene || !chap.livingScene.layers || chap.livingScene.layers.length === 0) {
        setLivingLoadingText(`Identificando Personagens e Atores da Cena ${i + 1} de ${updatedChapters.length}...`);
        try {
          const pkg = await generateLivingScenePackage(chap.text, story.theme, charsDesc);

          // 1. Generate Background Art
          setLivingLoadingText(`Pintando Cenário de Fundo da Cena ${i + 1}...`);
          const bgUrl = await generateLayerBackgroundImage(pkg.background_prompt, aspectRatio);

          // 2. Generate Moving Actors with Walk Cycle & Transparent PNG Assets
          const layersWithImages: LivingSceneLayer[] = [];
          for (let j = 0; j < pkg.layers.length; j++) {
            const l = pkg.layers[j];
            setLivingLoadingText(`Animando Ator ${j + 1}/${pkg.layers.length}: ${l.id} em caminhada de perfil...`);
            const rawStickerUrl = await generateLayerStickerImage(l.asset_prompt);
            setLivingLoadingText(`Extraindo fundo transparente (PNG) do Ator ${j + 1}...`);
            const transparentPngUrl = await convertAssetToTransparentPng(rawStickerUrl);
            layersWithImages.push({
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
            });
          }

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
      const updatedStory = { ...story, chapters: updatedChapters };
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
    const updatedChapters = story.chapters.map((chap) => ({
      ...chap,
      generatedAudio: undefined,
    }));
    const updatedStory = {
      ...story,
      voiceName: voice,
      chapters: updatedChapters,
    };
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
    const updatedStory = { ...story, videoAspectRatio: ratio };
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
    await ensureAllVoicesGenerated();
    setMode('playback');
    setCurrentChapterIndex(0);
    setIsPlaying(true);
  };

  // Live Canvas Interactive Loop in Playback Mode
  useEffect(() => {
    if (mode !== 'playback') return;

    const canvas = liveCanvasRef.current;
    if (!canvas) return;

    const isPortrait = aspectRatio === '9:16';
    canvas.width = isPortrait ? 720 : 1280;
    canvas.height = isPortrait ? 1280 : 720;
    particleSystemRef.current.setDimensions(canvas.width, canvas.height);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let sceneStartTime = Date.now();
    let duration = 6500;

    // Load Image for current chapter
    let currentImg = preloadedChapterImages.current.get(currentChapterIndex);
    if (!currentImg && currentChapter?.generatedImage) {
      preloadImageSafe(currentChapter.generatedImage).then((img) => {
        preloadedChapterImages.current.set(currentChapterIndex, img);
      });
    }

    // Audio Playback
    if (narratorAudioRef.current) {
      narratorAudioRef.current.pause();
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    if (isPlaying && currentChapter) {
      if (currentChapter.generatedAudio) {
        const audioUrl = pcmToWavUrl(currentChapter.generatedAudio);
        const audio = new Audio(audioUrl);
        audio.volume = isMuted ? 0 : 1.0;
        narratorAudioRef.current = audio;

        audio.onloadedmetadata = () => {
          duration = (audio.duration || 6) * 1000 + 400;
        };

        audio.onended = () => {
          if (currentChapterIndex < chapters.length - 1) {
            setTimeout(() => setCurrentChapterIndex((prev) => prev + 1), 1000);
          } else {
            setIsPlaying(false);
            if (bgMusicAudioRef.current) bgMusicAudioRef.current.pause();
          }
        };

        audio.play().catch((err) => {
          console.warn('Audio play was interrupted:', err);
        });
      } else {
        // Fallback Web Speech
        if ('speechSynthesis' in window) {
          const utterance = new SpeechSynthesisUtterance(currentChapter.text);
          utterance.lang = 'pt-BR';
          utterance.onend = () => {
            if (currentChapterIndex < chapters.length - 1) {
              setTimeout(() => setCurrentChapterIndex((prev) => prev + 1), 1000);
            } else {
              setIsPlaying(false);
            }
          };
          window.speechSynthesis.speak(utterance);
        }
      }

      if (bgMusicAudioRef.current && bgMusicAudioRef.current.paused) {
        bgMusicAudioRef.current.play().catch(() => {});
      }
    } else {
      if (narratorAudioRef.current) narratorAudioRef.current.pause();
    }

    const renderLoop = () => {
      const elapsed = Date.now() - sceneStartTime;
      const progress = Math.min(1.0, elapsed / duration);
      const imgToDraw =
        preloadedChapterImages.current.get(currentChapterIndex) ||
        preloadedChapterImages.current.values().next().value;

      const currentLivingLayers = preloadedLivingLayers.current.get(currentChapterIndex) || [];
      const titleAnim =
        currentChapter?.livingScene?.titleAnimation ||
        (motionMode === 'premium' ? 'cineasta_kids_gold_pop' : 'none');

      if (imgToDraw && ctx) {
        renderMotionSceneFrame({
          ctx,
          canvas,
          img: imgToDraw,
          progress: isPlaying ? progress : 0.5,
          elapsedMs: elapsed,
          preset: motionPreset,
          mode: motionMode,
          sceneIndex: currentChapterIndex,
          chapterTitle: currentChapter ? currentChapter.title : 'Capítulo',
          chapterText: currentChapter ? currentChapter.text : '',
          avatarImages: preloadedAvatarImages.current,
          livingLayers: currentLivingLayers,
          titleAnimation: titleAnim,
          particleSystem: particleSystemRef.current,
          aspectRatio,
          subtitleStyle,
        });
      }

      liveAnimRef.current = requestAnimationFrame(renderLoop);
    };

    liveAnimRef.current = requestAnimationFrame(renderLoop);

    return () => {
      if (liveAnimRef.current) cancelAnimationFrame(liveAnimRef.current);
    };
  }, [mode, currentChapterIndex, isPlaying, motionPreset, motionMode, aspectRatio, subtitleStyle]);

  // Pure Client-Side Video Exporter using MediaRecorder + Web Audio API
  const exportMotionVideo = async () => {
    setRecordStatus('preparing');
    setRecordProgress(0);
    setRecordedVideoUrl(null);
    setMode('record');

    // 1. Ensure voices ready
    await ensureAllVoicesGenerated();

    setRecordStatus('recording');

    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    const audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') {
      try {
        await audioCtx.resume();
      } catch (e) {}
    }

    const canvas = exportCanvasRef.current;
    if (!canvas) {
      setRecordStatus('error');
      return;
    }

    const isPortrait = aspectRatio === '9:16';
    canvas.width = isPortrait ? 720 : 1280;
    canvas.height = isPortrait ? 1280 : 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setRecordStatus('error');
      return;
    }

    const exportParticles = new MotionParticleSystem(motionPreset, canvas.width, canvas.height);

    // Audio mixing destination
    const recordingDest = audioCtx.createMediaStreamDestination();

    // Background music track
    let bgMusicSource: AudioBufferSourceNode | null = null;
    try {
      const musicRes = await fetch(CINEMA_MUSIC_URL);
      const musicArr = await musicRes.arrayBuffer();
      const musicBuffer = await audioCtx.decodeAudioData(musicArr);
      bgMusicSource = audioCtx.createBufferSource();
      bgMusicSource.buffer = musicBuffer;
      bgMusicSource.loop = true;
      const bgGain = audioCtx.createGain();
      bgGain.gain.value = 0.12;
      bgMusicSource.connect(bgGain);
      bgGain.connect(recordingDest);
      bgGain.connect(audioCtx.destination);
      bgMusicSource.start(0);
    } catch (e) {
      console.warn('Could not load BGM for export, continuing with voice narration only:', e);
    }

    // Capture Canvas stream
    const canvasStream = (canvas as any).captureStream ? (canvas as any).captureStream(30) : null;
    if (!canvasStream) {
      alert('Seu navegador não suporta exportação direta de vídeo via Canvas.captureStream.');
      setRecordStatus('error');
      return;
    }

    const combinedTracks = [...canvasStream.getVideoTracks(), ...recordingDest.stream.getAudioTracks()];
    const combinedStream = new MediaStream(combinedTracks);
    const mimeType = getPreferredVideoMimeType();

    const recordedChunks: Blob[] = [];
    const mediaRecorder = new MediaRecorder(combinedStream, {
      mimeType: mimeType || undefined,
      videoBitsPerSecond: 3500000, // 3.5 Mbps
    });

    mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        recordedChunks.push(event.data);
      }
    };

    mediaRecorder.onstop = () => {
      const finalBlob = new Blob(recordedChunks, { type: mimeType || 'video/webm' });
      const url = URL.createObjectURL(finalBlob);
      setRecordedVideoUrl(url);
      setRecordStatus('finished');
      if (bgMusicSource) {
        try {
          bgMusicSource.stop();
        } catch (e) {}
      }
      audioCtx.close();
    };

    mediaRecorder.start();

    // Render Scene by Scene
    for (let i = 0; i < chapters.length; i++) {
      setRecordProgress(Math.round((i / chapters.length) * 100));
      const chap = chapters[i];

      // Preload scene image
      let sceneImg = preloadedChapterImages.current.get(i);
      if (!sceneImg) {
        sceneImg = await preloadImageSafe(chap.generatedImage);
        preloadedChapterImages.current.set(i, sceneImg);
      }

      // Voice Audio Node
      let sceneDuration = 6500;
      let speechSource: AudioBufferSourceNode | null = null;

      if (chap.generatedAudio) {
        try {
          const audioBuffer = decodeBase64PCMToAudioBuffer(audioCtx, chap.generatedAudio);
          sceneDuration = audioBuffer.duration * 1000 + 600;
          speechSource = audioCtx.createBufferSource();
          speechSource.buffer = audioBuffer;
          speechSource.connect(recordingDest);
          speechSource.connect(audioCtx.destination);
          speechSource.start(0);
        } catch (e) {
          console.warn('Erro ao decodificar áudio da cena:', e);
          sceneDuration = Math.max(5000, chap.text.split(' ').length * 300);
        }
      } else {
        sceneDuration = Math.max(5000, chap.text.split(' ').length * 300);
      }

      const chapLivingLayers = preloadedLivingLayers.current.get(i) || [];
      const chapTitleAnim =
        chap.livingScene?.titleAnimation ||
        (motionMode === 'premium' ? 'cineasta_kids_gold_pop' : 'none');

      // Render frames for this scene duration
      await new Promise<void>((resolve) => {
        const startTime = Date.now();
        const frameInterval = 1000 / 30; // 30fps

        const intervalId = setInterval(() => {
          const elapsed = Date.now() - startTime;
          const progress = Math.min(1.0, elapsed / sceneDuration);

          renderMotionSceneFrame({
            ctx,
            canvas,
            img: sceneImg!,
            progress,
            elapsedMs: elapsed,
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
          });

          if (progress >= 1.0) {
            clearInterval(intervalId);
            if (speechSource) {
              try {
                speechSource.stop();
              } catch (e) {}
            }
            resolve();
          }
        }, frameInterval);
      });
    }

    setRecordProgress(100);
    mediaRecorder.stop();
  };

  const handleDownloadVideo = () => {
    if (!recordedVideoUrl) return;
    const a = document.createElement('a');
    a.href = recordedVideoUrl;
    const cleanTitle = story.title.replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `HistoriaViva_${cleanTitle}.webm`;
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
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentChapterIndex((p) => Math.max(0, p - 1))}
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
                    onClick={() => setCurrentChapterIndex((p) => Math.min(chapters.length - 1, p + 1))}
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
            
            {recordStatus === 'recording' && (
              <div className="my-4 w-full max-w-lg bg-gray-900 border-4 border-black p-6 rounded-3xl shadow-cartoon relative overflow-hidden">
                <div className="flex items-center justify-center gap-2 mb-2">
                  <div className="w-3 h-3 bg-red-600 rounded-full animate-pulse"></div>
                  <span className="text-xs text-red-500 font-bold tracking-widest font-mono">EXPORTANDO HISTÓRIA VIVA</span>
                </div>

                <div className="text-5xl mb-3 animate-bounce">🎬</div>
                <h3 className="font-heading text-2xl text-cartoon-orange mb-1">
                  Gravando o Filme em 1080p!
                </h3>
                <p className="text-xs text-gray-300 mb-5 font-sans">
                  Sincronizando movimentos de câmera, partículas mágicas e áudios com custo R$ 0,00!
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
                  Seu filme foi gravado com animações, efeitos de câmera 3D, partículas e narração sincronizada!
                </p>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={handleDownloadVideo}
                    className="bg-cartoon-yellow hover:bg-yellow-400 text-black border-4 border-black font-heading text-xl px-8 py-3.5 rounded-2xl shadow-doodle hover:translate-x-0.5 hover:translate-y-0.5 active:translate-y-1 transition-all cursor-pointer"
                  >
                    📥 Baixar Vídeo (.WEBM)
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
                  Houve um bloqueio na captura do navegador. Você pode assistir o filme diretamente na tela usando o <strong>"Modo Cinema Interativo"</strong>!
                </p>
                <button
                  onClick={() => setMode('selection')}
                  className="bg-cartoon-orange text-white border-2 border-black font-heading px-5 py-2.5 rounded-xl hover:bg-orange-500 cursor-pointer"
                >
                  Voltar ao Menu
                </button>
              </div>
            )}

          </div>
        )}

      </div>
    </div>
  );
};

export default CineastaPlayer;

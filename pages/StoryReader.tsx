
import React, { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { jsPDF } from "jspdf";
import { Story } from '../types';
import { useAuth } from '../context/AuthContext';
import Card from '../components/ui/Card';
import Button from '../components/ui/Button';
import {
  generateSpeech,
  generateDialogueTurnAudio,
  generateChapterIllustration,
  generateYoutubePromo,
  generateYoutubeThumbnailImage,
} from '../services/geminiService';
import {
  ROLE_EMOJI_MAP,
  ROLE_LABEL_MAP,
  accumulateUsage,
} from '../services/storyDirectionConfig';
import { videoService } from '../services/videoService';
import AudioPlayer from '../components/AudioPlayer';
import { dbService } from '../services/dbService';
import { CinemaPlayer } from '../components/CinemaPlayer';
import {
  extractRawPCMBytes,
  buildWavBlobFromPCMChunks,
  triggerSafeBlobDownload,
} from '../services/audioUtils';

const StoryReader: React.FC = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  
  const [story, setStory] = useState<Story | null>(null);
  const [activeChapterIndex, setActiveChapterIndex] = useState(0);
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [processingDownload, setProcessingDownload] = useState(false);
  const [isCinemaOpen, setIsCinemaOpen] = useState(false);
  const [cinemaInitialMode, setCinemaInitialMode] = useState<'selection' | 'playback' | 'record'>('selection');

  // VIDEO STATE
  const [videoStatus, setVideoStatus] = useState<'idle' | 'queued' | 'rendering' | 'done' | 'failed'>('idle');
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoProgress, setVideoProgress] = useState<number>(0);
  const pollingRef = useRef<number | null>(null);

  // ADMIN YOUTUBE STATES
  const [generatingPromo, setGeneratingPromo] = useState(false);
  const [generatingThumbnail, setGeneratingThumbnail] = useState(false);
  const [generatedThumbnailUrl, setGeneratedThumbnailUrl] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // CUSTOM THUMBNAIL OVERLAY STATES
  const [thumbnailTitle, setThumbnailTitle] = useState('');
  const [thumbnailCta, setThumbnailCta] = useState('ENSINAR BRINCANDO, DIGA SIM!');
  const [showLogo, setShowLogo] = useState(true);
  const [thumbnailLayout, setThumbnailLayout] = useState<'left' | 'center'>('left');
  const [thumbnailStyle, setThumbnailStyle] = useState<'pure' | 'banner'>('pure');

  // VOICE CONFIGURATION
  const [selectedVoice, setSelectedVoice] = useState<string>('Kore');
  const [generatingTurnId, setGeneratingTurnId] = useState<string | null>(null);
  const [showUsagePanel, setShowUsagePanel] = useState(false);
  const VOICE_OPTIONS = [
    { value: 'Kore', label: '👧 Kore (Feminina Suave)' },
    { value: 'Aoede', label: '👩 Aoede (Feminina Doce)' },
    { value: 'Puck', label: '👦 Puck (Masculina Jovem)' },
    { value: 'Charon', label: '👨 Charon (Masculina Suave)' },
    { value: 'Fenrir', label: '🦁 Fenrir (Masculina Forte)' },
    { value: 'Zephyr', label: '✨ Zephyr (Expressiva)' },
    { value: 'Leda', label: '🌸 Leda (Delicada)' },
    { value: 'Orus', label: '🎙️ Orus (Narrador)' }
  ];

  const isAdmin = user && (
    user.whatsapp === 'olivalexcelso@gmail.com' || 
    user.whatsapp === 'admin' ||
    user.whatsapp?.includes('olivalexcelso') ||
    user.whatsapp === 'cineastakids.acao@gmail.com' ||
    user.name?.toLowerCase().includes('admin') ||
    user.plan === 'enterprise'
  );

  const handleCopyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleGenerateOnDemandPromo = async () => {
    if (!story) return;
    setGeneratingPromo(true);
    try {
      const chaptersText = story.chapters.map(c => `${c.title}: ${c.text}`).join("\n\n");
      const promo = await generateYoutubePromo(story.title, chaptersText);
      const updatedStory = { ...story, youtubePromo: promo };
      setStory(updatedStory);
      if (promo) {
        setThumbnailTitle(extractShortHook({ ...story, youtubePromo: promo }));
      }
      await updateStoryInDB(updatedStory);
    } catch (e) {
      console.error(e);
      alert("Erro ao gerar metadados do YouTube.");
    } finally {
      setGeneratingPromo(false);
    }
  };

  const handleGenerateThumbnailImage = async () => {
    if (!story || !story.youtubePromo) return;
    setGeneratingThumbnail(true);
    try {
      const imageUrl = await generateYoutubeThumbnailImage(
        story.youtubePromo.thumbnailPrompt, 
        story.characters ? story.characters.map(c => `${c.name} (${c.description})`).join(', ') : ''
      );
      setGeneratedThumbnailUrl(imageUrl);
    } catch (e) {
      console.error(e);
      alert("Erro ao gerar imagem de capa.");
    } finally {
      setGeneratingThumbnail(false);
    }
  };

  const extractShortHook = (storyObj: any): string => {
    if (!storyObj) return 'NÃO VAI DORMIR!';
    if (storyObj.youtubePromo?.thumbnailText) {
      return storyObj.youtubePromo.thumbnailText.trim().toUpperCase();
    }
    if (storyObj.youtubePromo?.thumbnailIdea) {
      // Tenta extrair texto entre aspas do thumbnailIdea (ex: "A MAIOR CONFUSÃO!")
      const match = storyObj.youtubePromo.thumbnailIdea.match(/"([^"]+)"/);
      if (match && match[1]) {
        return match[1].trim().toUpperCase();
      }
      // Caso não tenha aspas, limpa caracteres especiais e pega até 4 palavras
      const clean = storyObj.youtubePromo.thumbnailIdea.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"");
      const words = clean.split(/\s+/).filter((w: string) => w.length > 2);
      if (words.length > 0) {
        return words.slice(0, 4).join(' ').toUpperCase();
      }
    }
    // Se falhar, pega uma versão encurtada do título (até 3 palavras)
    const titleWords = (storyObj.title || '').replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"").split(/\s+/).filter((w: string) => w.length > 2);
    if (titleWords.length > 0) {
      return titleWords.slice(0, 3).join(' ').toUpperCase() + '!';
    }
    return 'QUE DÓ!';
  };

  const getHtmlFontSize = (text: string, layout: 'left' | 'center'): string => {
    const len = text.length;
    if (layout === 'left') {
      if (len <= 8) return 'calc(2.5rem + 1vw)';
      if (len <= 14) return 'calc(1.8rem + 0.8vw)';
      if (len <= 20) return 'calc(1.3rem + 0.6vw)';
      return 'calc(1rem + 0.4vw)';
    } else {
      if (len <= 8) return 'calc(3.5rem + 1.2vw)';
      if (len <= 14) return 'calc(2.5rem + 1vw)';
      if (len <= 20) return 'calc(1.8rem + 0.8vw)';
      return 'calc(1.3rem + 0.6vw)';
    }
  };

  const splitTextIntoTwoLines = (text: string): [string, string] => {
    const words = (text || '').toUpperCase().trim().split(/\s+/);
    if (words.length <= 1) return [words.join(' '), ''];
    
    // Encontra o ponto de divisão mais equilibrado
    let bestSplitIndex = 1;
    let minDiff = Infinity;
    const totalChars = text.length;
    
    let currentChars = 0;
    for (let i = 0; i < words.length - 1; i++) {
      currentChars += words[i].length + 1;
      const diff = Math.abs((totalChars / 2) - currentChars);
      if (diff < minDiff) {
        minDiff = diff;
        bestSplitIndex = i + 1;
      }
    }
    
    const line1 = words.slice(0, bestSplitIndex).join(' ');
    const line2 = words.slice(bestSplitIndex).join(' ');
    return [line1, line2];
  };

  const handleDownloadThumbnailWithOverlays = () => {
    if (!generatedThumbnailUrl) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = generatedThumbnailUrl;
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // 1. Desenha a imagem de fundo (16:9)
      ctx.drawImage(img, 0, 0, 1280, 720);

      // 2. Vinheta escura sutil nas bordas superior/inferior para contraste do texto
      const gradient = ctx.createLinearGradient(0, 0, 0, 720);
      gradient.addColorStop(0, 'rgba(0, 0, 0, 0.3)');
      gradient.addColorStop(0.3, 'rgba(0, 0, 0, 0)');
      gradient.addColorStop(0.7, 'rgba(0, 0, 0, 0)');
      gradient.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1280, 720);

      // 3. Marca d'água / Logotipo "Cineasta Kids" no canto superior direito
      if (showLogo) {
        ctx.save();
        ctx.translate(1120, 80);
        ctx.rotate(4 * Math.PI / 180);

        // Balão branco do logotipo
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 8;
        
        ctx.beginPath();
        ctx.roundRect(-150, -45, 300, 90, 25);
        ctx.fill();
        ctx.stroke();

        // Texto "Cineasta"
        ctx.font = '900 30px "Arial Black", "Impact", sans-serif';
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'center';
        ctx.fillText('Cineasta', 0, -8);

        // Texto "KIDS" com contorno e cor rosa vibrante
        ctx.font = '900 36px "Arial Black", "Impact", sans-serif';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 6;
        ctx.lineJoin = 'round';
        ctx.strokeText('KIDS', 0, 26);
        ctx.fillStyle = '#FF1493'; // Rosa Cartoon
        ctx.fillText('KIDS', 0, 26);

        ctx.restore();
      }

      // 4. Desenha o Título Principal em duas linhas seguindo as diretrizes de alto impacto do canal (Regra dos 3 Terços)
      const [line1, line2] = splitTextIntoTwoLines(thumbnailTitle);

      const drawTextLineWithConfig = (
        text: string, 
        y: number, 
        bgColor: string, 
        textColor: string, 
        angle: number,
        layout: 'left' | 'center',
        style: 'pure' | 'banner'
      ) => {
        if (!text) return;
        ctx.save();
        
        // Regra dos 3 Terços: texto grande no lado esquerdo (x=80) ou centralizado (x=640)
        const x = layout === 'left' ? 80 : 640;
        const align = layout === 'left' ? 'left' : 'center';

        ctx.translate(x, y);
        ctx.rotate(angle * Math.PI / 180);

        let fontSize = 78;
        const maxAllowedWidth = layout === 'left' ? 620 : 1120;
        
        ctx.font = `900 ${fontSize}px "Impact", "Arial Black", "Trebuchet MS", sans-serif`;
        let textWidth = ctx.measureText(text).width;
        
        while (textWidth > maxAllowedWidth && fontSize > 24) {
          fontSize -= 3;
          ctx.font = `900 ${fontSize}px "Impact", "Arial Black", "Trebuchet MS", sans-serif`;
          textWidth = ctx.measureText(text).width;
        }

        if (style === 'banner') {
          // Com Tarja/Faixa de fundo
          const bannerWidth = textWidth + 80;
          const bannerHeight = 110;
          const bannerX = layout === 'left' ? bannerWidth / 2 - 40 : 0;

          // Sombra projetada do banner
          ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
          ctx.beginPath();
          ctx.roundRect(bannerX - bannerWidth / 2 + 12, -bannerHeight / 2 + 12, bannerWidth, bannerHeight, 15);
          ctx.fill();

          // Caixa do banner
          ctx.fillStyle = bgColor;
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 10;
          
          ctx.beginPath();
          ctx.roundRect(bannerX - bannerWidth / 2, -bannerHeight / 2, bannerWidth, bannerHeight, 15);
          ctx.fill();
          ctx.stroke();

          // Configuração do texto centralizado dentro do banner correspondente
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          
          // Contorno preto espesso da fonte cartoon
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 16;
          ctx.lineJoin = 'round';
          ctx.strokeText(text, bannerX, 0);

          // Preenchimento de cor principal
          ctx.fillStyle = textColor;
          ctx.fillText(text, bannerX, 0);
        } else {
          // Estilo de Texto Puro Tridimensional (Sugerido pelo Manual do Canal): SEM tarja
          // Utiliza contorno preto ultra espesso e sombras projetadas dramáticas para contraste perfeito
          ctx.textAlign = align;
          ctx.textBaseline = 'middle';
          
          // Sombra tridimensional projetada
          ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
          ctx.shadowBlur = 12;
          ctx.shadowOffsetX = 8;
          ctx.shadowOffsetY = 8;

          // Contorno preto inicial espesso
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 22;
          ctx.lineJoin = 'round';
          ctx.strokeText(text, 0, 0);

          // Remove efeito de sombra do canvas para o preenchimento não embaçar
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;

          // Desenha contorno novamente para nitidez máxima
          ctx.strokeText(text, 0, 0);

          // Preenchimento de cor principal
          ctx.fillStyle = textColor;
          ctx.fillText(text, 0, 0);
        }

        ctx.restore();
      };

      // Linha 1: Texto Amarelo (Inclinado levemente para a esquerda)
      drawTextLineWithConfig(line1, 160, '#FFD700', '#FFD700', -2, thumbnailLayout, thumbnailStyle);
      // Linha 2: Texto Rosa Vibrante ou Branco (Inclinado levemente para a direita)
      drawTextLineWithConfig(line2, 270, '#FF1493', thumbnailStyle === 'pure' ? '#FF1493' : '#FFFFFF', 1.5, thumbnailLayout, thumbnailStyle);

      // 5. Desenha o balão de chamada (CTA) na parte inferior central
      if (thumbnailCta) {
        ctx.save();
        ctx.translate(640, 590);
        ctx.rotate(-1 * Math.PI / 180);

        const ctaText = thumbnailCta.toUpperCase();
        ctx.font = '900 36px "Impact", "Arial Black", sans-serif';
        const textWidth = ctx.measureText(ctaText).width;
        const width = Math.max(450, textWidth + 80);
        const height = 90;

        // Sombra do CTA
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.beginPath();
        ctx.roundRect(-width / 2 + 10, -height / 2 + 10, width, height, 45);
        ctx.fill();

        // Fundo creme macio
        ctx.fillStyle = '#FFFDD0'; 
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 8;
        
        ctx.beginPath();
        ctx.roundRect(-width / 2, -height / 2, width, height, 45);
        ctx.fill();
        ctx.stroke();

        // Contorno do texto do CTA
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 10;
        ctx.lineJoin = 'round';
        ctx.strokeText(ctaText, 0, 0);

        // Preenchimento roxo divertido
        ctx.fillStyle = '#8B008B'; 
        ctx.fillText(ctaText, 0, 0);

        ctx.restore();
      }

      try {
        const resultUrl = canvas.toDataURL('image/jpeg', 0.9);
        const a = document.createElement('a');
        a.href = resultUrl;
        a.download = `Thumbnail_Impacto_${story.title.replace(/\s+/g, '_')}.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch (err) {
        console.error("Falha ao exportar canvas como base64 (restrição de CORS), baixando imagem pura", err);
        const a = document.createElement('a');
        a.href = generatedThumbnailUrl;
        a.download = `Capa_Youtube_Crua_${story.title.replace(/\s+/g, '_')}.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    };
    img.onerror = (e) => {
      console.error("Erro ao carregar imagem no Canvas merge, baixando imagem pura", e);
      const a = document.createElement('a');
      a.href = generatedThumbnailUrl;
      a.download = `Capa_Youtube_Crua_${story.title.replace(/\s+/g, '_')}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };
  };

  const renderAdminPanel = () => {
    return null;
  };


  // Limpeza do intervalo ao desmontar
  useEffect(() => {
    return () => {
        if (pollingRef.current) {
            clearInterval(pollingRef.current);
            pollingRef.current = null;
        }
    };
  }, []);

  // --- ACTIONS ---

  const saveProgress = async () => {
      if (!story || !user) return;
      try {
        await dbService.updateStory(user.id, story);
      } catch (e) {
        console.error("Erro ao salvar progresso:", e);
      }
  };

  const handleExit = async () => {
    await saveProgress();
    if (user?.isSchoolUser || story?.isEducational) {
        navigate('/school-library');
    } else {
        navigate('/library');
    }
  };

  const updateStoryInDB = async (updatedStory: Story) => {
      if (!user) return;
      try {
          await dbService.updateStory(user.id, updatedStory);
      } catch (e) {
          console.error("Erro db:", e);
      }
  };

  useEffect(() => {
    if (!id || !user) return;
    
    let attempts = 0;
    const loadStory = async () => {
        try {
            const found = await dbService.getStoryById(user.id, id);
            if (found) {
                setStory(found);
                setSelectedVoice(found.voiceName || 'Kore');
                setLoadError(false);
                if (found.youtubePromo) {
                    setThumbnailTitle(extractShortHook(found));
                } else {
                    setThumbnailTitle(extractShortHook(found));
                }
            } else {
                if (attempts < 5) {
                    attempts++;
                    setTimeout(loadStory, 800);
                } else {
                    setLoadError(true);
                }
            }
        } catch (e) {
            console.error(e);
            setLoadError(true);
        }
    };
    loadStory();
  }, [id, user]);

  // Fixed: Updated to await the asynchronous generateChapterIllustration call now using Gemini API
  useEffect(() => {
    if (story && story.chapters && story.chapters[activeChapterIndex]) {
      const chapter = story.chapters[activeChapterIndex];
      if (!chapter.generatedImage) {
        const genImage = async () => {
            try {
                const charsDesc = story.characters ? story.characters.map(c => `${c.name} (${c.description})`).join(', ') : '';
                const imageUrl = await generateChapterIllustration(chapter.visualDescription, charsDesc, story.videoAspectRatio || '16:9');
                
                const updatedChapters = [...story.chapters];
                updatedChapters[activeChapterIndex] = { ...chapter, generatedImage: imageUrl };
                const mode = story.direction ? 'cinematic' : 'legacy';
                const updatedUsage = accumulateUsage(story.usageMetrics, mode, {
                  imageCalls: 1,
                });
                
                const updatedStory = { ...story, chapters: updatedChapters, usageMetrics: updatedUsage };
                setStory(updatedStory);
                updateStoryInDB(updatedStory);
            } catch (e) {
                console.error("Erro ao gerar imagem (não crítico):", e);
            }
        }
        genImage();
      }
    }
  }, [activeChapterIndex, story?.id]);

  const handleGenerateTurnAudio = async (turnIndex: number) => {
    if (!story || !story.chapters) return;
    const chap = story.chapters[activeChapterIndex];
    if (!chap.dialogueTurns || !chap.dialogueTurns[turnIndex]) return;
    const turn = chap.dialogueTurns[turnIndex];
    if (turn.generatedAudio) return;

    setGeneratingTurnId(turn.id);
    try {
      const fallbackVoice =
        turn.speakerType === 'narrator'
          ? story.narratorVoiceName || 'Orus'
          : story.direction?.characterDirections.find((d) => d.avatarId === turn.avatarId)?.voiceName ||
            selectedVoice ||
            'Kore';
      const res = await generateDialogueTurnAudio(
        { ...turn, voiceName: turn.voiceName || fallbackVoice },
        fallbackVoice
      );
      const updatedChapters = story.chapters.map((c, idx) => {
        if (idx !== activeChapterIndex) return c;
        const turns = (c.dialogueTurns || []).map((t, ti) =>
          ti === turnIndex ? { ...t, voiceName: t.voiceName || fallbackVoice, generatedAudio: res.audioBase64 } : t
        );
        return { ...c, dialogueTurns: turns };
      });
      const updatedUsage = accumulateUsage(story.usageMetrics, 'cinematic', {
        ttsModel: res.model,
        ttsCalls: 1,
        ttsChars: res.chars,
        ttsInputTokens: res.inputTokens,
        ttsOutputTokens: res.outputTokens,
      });
      const updatedStory = { ...story, chapters: updatedChapters, usageMetrics: updatedUsage };
      setStory(updatedStory);
      await updateStoryInDB(updatedStory);
    } catch (error: any) {
      console.error(error);
      alert(`Erro ao dublar fala de ${turn.speakerName}: ${error.message || 'Falha na conexão com IA'}`);
    } finally {
      setGeneratingTurnId(null);
    }
  };

  const handleGenerateAllChapterTurnAudios = async () => {
    if (!story || !story.chapters) return;
    const chap = story.chapters[activeChapterIndex];
    if (!chap.dialogueTurns || chap.dialogueTurns.length === 0) return;

    setGeneratingAudio(true);
    let currentStory: Story = {
      ...story,
      chapters: story.chapters.map((c) => ({
        ...c,
        dialogueTurns: c.dialogueTurns ? c.dialogueTurns.map((t) => ({ ...t })) : undefined,
      })),
    };
    let usage = currentStory.usageMetrics;
    let updatedAny = false;

    try {
      const targetTurns = currentStory.chapters[activeChapterIndex].dialogueTurns || [];
      for (let i = 0; i < targetTurns.length; i++) {
        const turn = targetTurns[i];
        if (turn.generatedAudio) continue;
        setGeneratingTurnId(turn.id);
        const fallbackVoice =
          turn.speakerType === 'narrator'
            ? currentStory.narratorVoiceName || 'Orus'
            : currentStory.direction?.characterDirections.find((d) => d.avatarId === turn.avatarId)?.voiceName ||
              selectedVoice ||
              'Kore';
        const res = await generateDialogueTurnAudio(
          { ...turn, voiceName: turn.voiceName || fallbackVoice },
          fallbackVoice
        );
        targetTurns[i] = {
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
        updatedAny = true;

        if (i < targetTurns.length - 1) {
          await new Promise((r) => window.setTimeout(r, 220));
        }
      }
    } catch (error: any) {
      console.error(error);
      alert(`Erro ao dublar falas: ${error.message || 'Falha na conexão com IA'}`);
    } finally {
      // Always persist already-generated (and billed) clips even if a later turn fails
      if (updatedAny) {
        currentStory = { ...currentStory, usageMetrics: usage };
        setStory(currentStory);
        await updateStoryInDB(currentStory);
      }
      setGeneratingTurnId(null);
      setGeneratingAudio(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!story || !story.chapters) return;
    const currentChapter = story.chapters[activeChapterIndex];
    if (currentChapter.dialogueTurns && currentChapter.dialogueTurns.length > 0) {
      await handleGenerateAllChapterTurnAudios();
      return;
    }
    if (currentChapter.generatedAudio) return;
    
    setGeneratingAudio(true);
    try {
      const audioBase64 = await generateSpeech(currentChapter.text, selectedVoice);
      const updatedChapters = [...story.chapters];
      updatedChapters[activeChapterIndex] = { ...currentChapter, generatedAudio: audioBase64 };
      const updatedUsage = accumulateUsage(story.usageMetrics, 'legacy', {
        ttsCalls: 1,
        ttsChars: currentChapter.text.length,
      });
      const updatedStory = { ...story, chapters: updatedChapters, usageMetrics: updatedUsage };
      setStory(updatedStory);
      updateStoryInDB(updatedStory);
    } catch (error: any) {
      console.error(error);
      alert(`Erro na narração: ${error.message || 'Falha na conexão com IA'}`);
    } finally {
      setGeneratingAudio(false);
    }
  };

  // --- VIDEO GENERATION ---

  const playKidsChimes = () => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioContextClass();
      
      const playTone = (freq: number, start: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gainNode.gain.setValueAtTime(0.12, start);
        gainNode.gain.exponentialRampToValueAtTime(0.01, start + duration);
        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + duration);
      };

      // Play joyful bell chime
      playTone(523.25, ctx.currentTime, 0.25); // C5
      playTone(659.25, ctx.currentTime + 0.15, 0.25); // E5
      playTone(783.99, ctx.currentTime + 0.3, 0.25); // G5
      playTone(1046.50, ctx.currentTime + 0.45, 0.65); // C6

      // Use Speech Synthesis
      if ('speechSynthesis' in window) {
        setTimeout(() => {
          const utterance = new SpeechSynthesisUtterance("Kids! O seu filme do Cineasta Kids está prontinho!");
          utterance.lang = 'pt-BR';
          utterance.rate = 1.1;
          utterance.pitch = 1.35;
          window.speechSynthesis.speak(utterance);
        }, 800);
      }
    } catch (e) {
      console.warn("Kids sound synth fell back", e);
    }
  };

  const handleGenerateVideo = async () => {
    if (!story) return;
    
    // Evita múltiplos cliques
    if (videoStatus === 'queued' || videoStatus === 'rendering') return;

    setVideoStatus('queued');
    setVideoProgress(0);
    
    try {
        const renderId = await videoService.generateStoryVideo(story);
        
        // Inicia Polling
        if (pollingRef.current) clearInterval(pollingRef.current);
        
        let attempts = 0;
        const maxAttempts = 120; // 120 * 4s = 480s (8 minutos - timeout ampliado e robusto)

        pollingRef.current = window.setInterval(async () => {
            attempts++;
            try {
                const result = await videoService.checkStatus(renderId);
                console.log(`Video Status Polling (attempt ${attempts}/${maxAttempts}):`, result);
                
                const currentProgress = result.progress || 0;
                setVideoProgress(Math.min(99, Math.round(currentProgress)));

                if (result.status === 'done' && result.url) {
                    setVideoStatus('done');
                    setVideoUrl(result.url);
                    setVideoProgress(100);
                    playKidsChimes();
                    if (pollingRef.current) {
                        clearInterval(pollingRef.current);
                        pollingRef.current = null;
                    }
                } else if (result.status === 'failed' || attempts >= maxAttempts) {
                    setVideoStatus('failed');
                    if (pollingRef.current) {
                        clearInterval(pollingRef.current);
                        pollingRef.current = null;
                    }
                } else {
                    setVideoStatus('rendering');
                }
            } catch (e) {
                console.error("Polling error", e);
                // Permite falha temporária de internet sem quebrar o polling instantaneamente
                if (attempts >= maxAttempts) {
                    setVideoStatus('failed');
                    if (pollingRef.current) {
                        clearInterval(pollingRef.current);
                        pollingRef.current = null;
                    }
                }
            }
        }, 4000); // Checa a cada 4s

    } catch (e) {
        console.error("Video start error", e);
        alert("Erro ao iniciar criação do vídeo. Verifique a chave API do Shotstack.");
        setVideoStatus('idle');
    }
  };

  // --- DOWNLOAD FUNCIONALITIES ---

  const downloadFullAudio = async () => {
    if (!story || !story.chapters) return;

    setProcessingDownload(true);
    let storyCopy: Story = {
      ...story,
      chapters: story.chapters.map((c) => ({
        ...c,
        dialogueTurns: c.dialogueTurns ? c.dialogueTurns.map((t) => ({ ...t })) : undefined,
      })),
    };
    let usage = storyCopy.usageMetrics;
    let updatedAny = false;

    try {
      const audioBuffers: Uint8Array[] = [];
      const silenceGap = new Uint8Array(Math.floor(24000 * 0.28) * 2); // 0.28s silence @ 24kHz 16-bit mono
      let sampleRate = 24000;

      for (const chapter of storyCopy.chapters) {
        if (chapter.dialogueTurns && chapter.dialogueTurns.length > 0) {
          for (let ti = 0; ti < chapter.dialogueTurns.length; ti++) {
            const turn = chapter.dialogueTurns[ti];
            if (!turn.generatedAudio) {
              const fallbackVoice =
                turn.speakerType === 'narrator'
                  ? storyCopy.narratorVoiceName || 'Orus'
                  : storyCopy.direction?.characterDirections.find((d) => d.avatarId === turn.avatarId)?.voiceName ||
                    storyCopy.voiceName ||
                    'Kore';
              const res = await generateDialogueTurnAudio(
                { ...turn, voiceName: turn.voiceName || fallbackVoice },
                fallbackVoice
              );
              turn.generatedAudio = res.audioBase64;
              turn.voiceName = turn.voiceName || fallbackVoice;
              usage = accumulateUsage(usage, 'cinematic', {
                ttsModel: res.model,
                ttsCalls: 1,
                ttsChars: res.chars,
                ttsInputTokens: res.inputTokens,
                ttsOutputTokens: res.outputTokens,
              });
              updatedAny = true;
              await new Promise((r) => window.setTimeout(r, 220));
            }
            const extracted = extractRawPCMBytes(turn.generatedAudio!, 24000);
            if (extracted.bytes.length < 2) {
              throw new Error(`Áudio inválido na fala de ${turn.speakerName}.`);
            }
            sampleRate = extracted.sampleRate;
            audioBuffers.push(extracted.bytes);
            audioBuffers.push(silenceGap);
          }
        } else {
          if (!chapter.generatedAudio) {
            const newAudio = await generateSpeech(chapter.text, storyCopy.voiceName || 'Puck');
            chapter.generatedAudio = newAudio;
            usage = accumulateUsage(usage, 'legacy', {
              ttsCalls: 1,
              ttsChars: chapter.text.length,
            });
            updatedAny = true;
            await new Promise((r) => window.setTimeout(r, 220));
          }
          const extracted = extractRawPCMBytes(chapter.generatedAudio!, 24000);
          if (extracted.bytes.length < 2) {
            throw new Error(`Áudio inválido na cena "${chapter.title}".`);
          }
          sampleRate = extracted.sampleRate;
          audioBuffers.push(extracted.bytes);
          audioBuffers.push(silenceGap);
        }
      }

      if (audioBuffers.length === 0) {
        throw new Error('Nenhum áudio encontrado para exportar.');
      }

      const blob = buildWavBlobFromPCMChunks(audioBuffers, sampleRate);
      triggerSafeBlobDownload(
        blob,
        `CineastaKids_${story.title.replace(/[^a-zA-Z0-9_-]/g, '_')}_AudioCompleto.wav`
      );
    } catch (e: any) {
      console.error('Erro ao gerar áudio completo:', e);
      alert(`Erro ao criar o áudio completo: ${e?.message || 'tente novamente em instantes.'}`);
    } finally {
      if (updatedAny) {
        storyCopy = { ...storyCopy, usageMetrics: usage };
        setStory(storyCopy);
        await updateStoryInDB(storyCopy);
      }
      setProcessingDownload(false);
    }
  };

  const downloadPDF = async () => {
    if (!story || !story.chapters) return;
    setProcessingDownload(true);

    try {
        const doc = new jsPDF({
            orientation: "portrait",
            unit: "mm",
            format: "a4"
        });

        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();

        // --- CAPA ---
        doc.setFillColor(255, 215, 0); 
        doc.rect(0, 0, pageWidth, pageHeight, "F");

        doc.setDrawColor(0,0,0);
        doc.setLineWidth(3);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(48);
        doc.setTextColor(0, 139, 139);
        
        const splitTitle = doc.splitTextToSize(story.title.toUpperCase(), pageWidth - 40);
        doc.text(splitTitle, pageWidth / 2, 40, { align: "center" });

        if (story.characters && story.characters[0]) {
             try {
                const imgData = await fetchImageAsBase64(story.characters[0].imageUrl);
                doc.setDrawColor(0,0,0);
                doc.setLineWidth(2);
                doc.setFillColor(255, 255, 255);
                
                const imgSize = 140;
                const imgX = (pageWidth - imgSize) / 2;
                const imgY = 80;
                
                doc.rect(imgX - 2, imgY - 2, imgSize + 4, imgSize + 4, "FD");
                doc.addImage(imgData, 'JPEG', imgX, imgY, imgSize, imgSize);
             } catch(e) {}
        }
        
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(0,0,0);
        doc.setLineWidth(1.5);
        doc.roundedRect(30, pageHeight - 50, pageWidth - 60, 20, 3, 3, "FD");
        
        doc.setFontSize(20);
        doc.setTextColor(0, 0, 0);
        const authorName = user?.name || 'Cineasta Kids';
        doc.text(`AUTOR: ${authorName.toUpperCase()}`, pageWidth / 2, pageHeight - 38, { align: "center" });

        // --- PÁGINAS DA HISTÓRIA ---
        for (let i = 0; i < story.chapters.length; i++) {
            const chapter = story.chapters[i];
            doc.addPage();
            
            const imgHeight = pageHeight * 0.45;
            
            doc.setFillColor(0, 0, 0);
            doc.rect(0, 0, pageWidth, pageHeight, "F");

            if (chapter.generatedImage) {
                try {
                    const imgBase64 = await fetchImageAsBase64(chapter.generatedImage);
                    doc.addImage(imgBase64, "JPEG", 0, 0, pageWidth, imgHeight);
                } catch (e) {
                    doc.setFillColor(200, 200, 200);
                    doc.rect(0, 0, pageWidth, imgHeight, "F");
                }
            }

            doc.setFillColor(255, 250, 205); 
            doc.rect(0, imgHeight, pageWidth, pageHeight - imgHeight, "F");

            const textStartY = imgHeight + 25; 
            doc.setFont("helvetica", "bold");
            doc.setFontSize(30); 
            doc.setTextColor(147, 112, 219); 
            doc.text(chapter.title, pageWidth / 2, textStartY, { align: "center" });
            
            doc.setDrawColor(200, 200, 200);
            doc.setLineWidth(0.5);
            doc.line(40, textStartY + 3, pageWidth - 40, textStartY + 3);

            doc.setFont("helvetica", "normal");
            doc.setFontSize(24);
            doc.setTextColor(50, 50, 50); 
            
            const margin = 20;
            const maxWidth = pageWidth - (margin * 2);
            const textY = textStartY + 20;
            
            const splitText = doc.splitTextToSize(chapter.text, maxWidth);
            doc.text(splitText, margin, textY, { lineHeightFactor: 1.3, align: "justify", maxWidth: maxWidth });
        }

        doc.save(`Livro_${story.title.replace(/\s+/g, '_')}.pdf`);

    } catch (e) {
        console.error("Erro ao gerar PDF:", e);
        alert("Erro ao criar o PDF. Tente novamente.");
    } finally {
        setProcessingDownload(false);
    }
  };

  const fetchImageAsBase64 = async (url: string): Promise<string> => {
      const response = await fetch(url);
      const blob = await response.blob();
      return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
      });
  };

  if (loadError) return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center font-heading gap-4">
          <div className="text-4xl text-cartoon-orange">Ops!</div>
          <div className="text-2xl">História não encontrada.</div>
          <Button onClick={() => navigate('/create-story')}>Voltar</Button>
      </div>
  );
  
  if (!story || !story.chapters) return <div className="min-h-[60vh] flex items-center justify-center font-heading text-3xl animate-pulse">Abrindo livro...</div>;

  const isFinished = activeChapterIndex >= story.chapters.length;
  const currentChapter = story.chapters[activeChapterIndex] || story.chapters[story.chapters.length-1];

  return (
    <div className={`max-w-5xl mx-auto px-4 pb-20 ${story.isEducational ? 'font-sans' : ''}`}>
      
      {isFinished ? (
          <div className="min-h-[80vh] flex items-center justify-center flex-col gap-6 p-4 relative z-50">
               <Card color={story.isEducational ? 'green' : 'yellow'} className="text-center p-8 md:p-12 max-w-2xl w-full border-[6px] shadow-2xl animate-fade-in">
                   <h1 className="font-heading text-4xl md:text-5xl mb-4">Fim da Aventura!</h1>
                   
                   {/* NOVO ESTÚDIO DE CINEMA CLIENT-SIDE GRÁTIS */}
                   <div id="estudio-cinema-panel" className="w-full max-w-md mx-auto mb-6 p-6 rounded-2xl bg-cartoon-cream border-4 border-black shadow-cartoon text-center">
                       <div className="inline-block bg-cartoon-yellow border-2 border-black px-3 py-0.5 rounded-full text-xs font-bold font-heading mb-2">
                           ⚡ Cineasta Motion Engine (R$ 0,00)
                       </div>
                       <h2 className="font-heading text-3xl text-cartoon-purple mb-2">🎬 Estúdio História Viva!</h2>
                       <p className="text-sm text-gray-700 mb-6 font-bold">Transforme seu livro em um desenho animado com câmera 3D Ken Burns, partículas mágicas e vozes sincronizadas!</p>
                       
                       <div className="flex flex-col gap-4">
                           <Button 
                                id="btn-theater-playback"
                                variant="success" 
                                onClick={() => {
                                    setCinemaInitialMode('playback');
                                    setIsCinemaOpen(true);
                                }}
                                className="w-full text-xl py-4 flex items-center justify-center gap-2 shadow-cartoon hover:scale-102 transition-transform"
                           >
                                🍿 Assistir História Viva
                           </Button>

                           <Button 
                                id="btn-theater-record"
                                variant="danger" 
                                onClick={() => {
                                    setCinemaInitialMode('record');
                                    setIsCinemaOpen(true);
                                }}
                                className="w-full text-xl py-4 flex items-center justify-center gap-2 shadow-cartoon animate-pulse hover:scale-102 transition-transform"
                           >
                                📥 Exportar História Viva (1080p)
                           </Button>
                       </div>
                   </div>
                   
                   <div className="grid grid-cols-1 gap-4 w-full max-w-md mx-auto mb-8">
                       <Button 
                            variant="primary" 
                            onClick={downloadPDF} 
                            disabled={processingDownload}
                            className="w-full text-xl py-4 flex items-center justify-center gap-2"
                        >
                            {processingDownload ? 'Criando livro...' : '📚 Baixar Livro em PDF'}
                       </Button>
                       
                       <Button 
                            variant="secondary" 
                            onClick={downloadFullAudio} 
                            disabled={processingDownload}
                            className="w-full text-xl py-4 flex items-center justify-center gap-2"
                       >
                            {processingDownload ? 'Processando áudio...' : '🎵 Baixar Áudio Completo'}
                       </Button>
                   </div>



                   <div className="flex flex-col gap-4 justify-center border-t-2 border-black/10 pt-6">
                       <Button variant="secondary" onClick={() => setActiveChapterIndex(0)}>📖 Ler Novamente</Button>
                       <Button variant="danger" onClick={handleExit} size="sm" className="mt-2 border-dashed">🚪 Salvar e Sair</Button>
                   </div>
               </Card>
          </div>
      ) : (
          <>
            <div className="mb-6 bg-white rounded-2xl border-4 border-black p-4 shadow-cartoon flex flex-col md:flex-row items-center justify-between gap-4 relative z-20">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h1 className="font-heading text-3xl text-cartoon-purple">{story.title}</h1>
                        {story.style === 'dynamic' && (
                            <span className="bg-cartoon-yellow text-black border-2 border-black px-2 py-0.5 rounded-full text-xs font-bold font-heading shadow-cartoon">
                                ⚡ Reels Dinâmico
                            </span>
                        )}
                        {story.style === 'musical' && (
                            <span className="bg-cartoon-pink text-white border-2 border-black px-2 py-0.5 rounded-full text-xs font-bold font-heading shadow-cartoon">
                                🎵 Fábrica de Musicais
                            </span>
                        )}
                    </div>
                    <div className="text-gray-500 font-bold">Capítulo {activeChapterIndex + 1} de {story.chapters.length}</div>
                </div>
                <div className="flex gap-2 items-center">
                    <Button size="sm" variant="success" onClick={() => { setCinemaInitialMode('selection'); setIsCinemaOpen(true); }} className="animate-pulse shadow-doodle hover:scale-105 transition-transform text-base py-2">
                        🎬 Assistir Filme
                    </Button>
                    <Button size="sm" variant="danger" onClick={handleExit}>❌ Salvar e Sair</Button>
                </div>
            </div>

            <div className="grid md:grid-cols-12 gap-8">
                <div className="md:col-span-12">
                <Card className="min-h-[500px] flex flex-col bg-white" color="white">
                    <div className="w-full h-64 md:h-96 mb-8 rounded-xl border-4 border-black overflow-hidden bg-gray-100 relative shadow-inner">
                        {currentChapter.generatedImage ? (
                            <img 
                                src={currentChapter.generatedImage} 
                                className="w-full h-full object-cover animate-fade-in" 
                                crossOrigin={currentChapter.generatedImage.startsWith('data:') ? undefined : "anonymous"} 
                                referrerPolicy="no-referrer"
                            />
                        ) : (
                            <div className="flex items-center justify-center h-full text-gray-500 flex-col"><span className="text-4xl animate-bounce">🎨</span><span>Ilustrando...</span></div>
                        )}

                        {/* Camadas Vivas (Atores com Fundo Transparente PNG e Entrada Lateral Dinâmica) */}
                        {currentChapter.livingScene?.layers && currentChapter.livingScene.layers.length > 0 && (
                            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                                {currentChapter.livingScene.layers.map((layer, lIdx) => {
                                    if (!layer.imageUrl) return null;
                                    const isLeftSide = (layer.position?.x ?? (lIdx % 2 === 0 ? 18 : 78)) < 50;
                                    const posY = layer.altitude === 'sky' ? 15 : (layer.position?.y ?? 60);
                                    const animClass = isLeftSide ? 'actor-slide-in-left' : 'actor-slide-in-right';
                                    const walkClass = layer.altitude === 'sky' ? 'actor-floating-sky' : 'actor-bobbing-walk';

                                    return (
                                        <div
                                            key={layer.id || lIdx}
                                            className={`absolute ${animClass}`}
                                            style={{
                                                left: `${layer.position?.x ?? (isLeftSide ? 18 : 78)}%`,
                                                top: `${posY}%`,
                                                transform: 'translate(-50%, -50%)',
                                                animationDelay: `${lIdx * 0.4}s`,
                                                filter: 'drop-shadow(0px 8px 12px rgba(0, 0, 0, 0.45))',
                                            }}
                                        >
                                            <img
                                                src={layer.imageUrl}
                                                alt={layer.id}
                                                className={`w-28 md:w-44 h-auto object-contain ${walkClass}`}
                                                style={{
                                                    transform: (!isLeftSide ? 'scaleX(-1)' : undefined),
                                                }}
                                            />
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    <div className="flex-grow">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                          <h2 className="font-heading text-3xl text-black">{currentChapter.title}</h2>
                          {story.direction && (
                            <span className="text-xs font-bold bg-cartoon-yellow text-black border-2 border-black px-3 py-1 rounded-full">
                              {story.direction.narrativeFormat === 'dialogue'
                                ? '💬 Só Diálogos'
                                : story.direction.narrativeFormat === 'narration_with_dialogue'
                                ? '📖 Narração + Diálogos'
                                : '🎬 Narrativa Mista'}
                              {' • '}
                              {story.direction.ageRange} anos
                            </span>
                          )}
                        </div>

                        {currentChapter.visualAction && (
                          <div className="mb-4 px-3 py-2 rounded-xl bg-slate-100 border-2 border-black/15 text-xs md:text-sm font-bold text-slate-700">
                            🎥 Ação da cena: {currentChapter.visualAction}
                          </div>
                        )}

                        {currentChapter.dialogueTurns && currentChapter.dialogueTurns.length > 0 ? (
                          <div className="space-y-3 mb-8">
                            {currentChapter.dialogueTurns.map((turn, tIdx) => {
                              const isNarrator = turn.speakerType === 'narrator';
                              const charObj = !isNarrator
                                ? story.characters.find((c) => c.id === turn.avatarId)
                                : undefined;
                              const isTurnLoading = generatingTurnId === turn.id;
                              return (
                                <div
                                  key={turn.id || tIdx}
                                  className={`p-3.5 md:p-4 rounded-2xl border-3 border-black shadow-doodle flex flex-col gap-2 ${
                                    isNarrator ? 'bg-slate-100' : 'bg-cartoon-cream'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5">
                                      {charObj?.imageUrl ? (
                                        <img
                                          src={charObj.imageUrl}
                                          alt={turn.speakerName}
                                          className="w-10 h-10 rounded-full object-cover border-2 border-black"
                                        />
                                      ) : (
                                        <div className="w-10 h-10 rounded-full bg-slate-800 text-white border-2 border-black flex items-center justify-center text-lg">
                                          {isNarrator ? '📖' : '🎭'}
                                        </div>
                                      )}
                                      <div>
                                        <div className="font-heading text-sm md:text-base text-black flex items-center gap-1.5">
                                          <span>{turn.speakerName}</span>
                                          {turn.role && (
                                            <span className="text-[10px] font-sans font-bold bg-white border border-black px-2 py-0.5 rounded-full">
                                              {ROLE_EMOJI_MAP[turn.role]} {ROLE_LABEL_MAP[turn.role]}
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] font-bold text-gray-600">
                                          {turn.emotion ? `Tom: ${turn.emotion}` : ''}
                                          {turn.voiceName ? ` • Voz: ${turn.voiceName}` : ''}
                                        </div>
                                      </div>
                                    </div>

                                    <div>
                                      {turn.generatedAudio ? (
                                        <AudioPlayer base64Audio={turn.generatedAudio} />
                                      ) : (
                                        <Button
                                          size="sm"
                                          variant="secondary"
                                          onClick={() => handleGenerateTurnAudio(tIdx)}
                                          disabled={generatingTurnId !== null || generatingAudio}
                                          loading={isTurnLoading}
                                        >
                                          🔊 Gerar fala
                                        </Button>
                                      )}
                                    </div>
                                  </div>

                                  <p className="font-sans text-lg md:text-xl text-gray-900 leading-relaxed pl-1">
                                    {isNarrator ? turn.text : `“${turn.text}”`}
                                  </p>

                                  {turn.visualAction && (
                                    <div className="text-[11px] text-gray-500 italic pl-1">
                                      Cena: {turn.visualAction}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="font-sans text-xl md:text-2xl text-gray-800 leading-loose mb-8">
                            {currentChapter.text.split('\n').map((p, i) => <p key={i} className="mb-4">{p}</p>)}
                          </div>
                        )}
                    </div>

                    {/* Optional Compact Measured Usage Panel */}
                    {story.usageMetrics && (
                      <div className="mb-4 border-2 border-black/15 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        <button
                          type="button"
                          onClick={() => setShowUsagePanel((v) => !v)}
                          className="w-full flex items-center justify-between font-bold text-left"
                        >
                          <span>
                            📊 Uso medido da história ({story.usageMetrics.mode === 'cinematic' ? 'Multi-personagem' : 'Legado'})
                          </span>
                          <span>{showUsagePanel ? '▲' : '▼'}</span>
                        </button>
                        {showUsagePanel && (
                          <div className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-2 pt-2 border-t border-black/10">
                            <div><strong>Texto:</strong> {story.usageMetrics.textCalls} chamada(s) ({story.usageMetrics.textInputTokens} in / {story.usageMetrics.textOutputTokens} out tokens)</div>
                            <div><strong>Imagens:</strong> {story.usageMetrics.imageCalls} chamada(s)</div>
                            <div><strong>TTS (Vozes):</strong> {story.usageMetrics.ttsCalls} chamada(s) ({story.usageMetrics.ttsChars} caracteres)</div>
                            <div><strong>Estimativa*:</strong> US$ {story.usageMetrics.estimatedCostUsd.toFixed(4)}</div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="border-t-4 border-gray-100 border-dashed pt-6 flex flex-col gap-4">
                        {!(currentChapter.dialogueTurns && currentChapter.dialogueTurns.length > 0) && (
                          <div className="flex flex-wrap items-center gap-3 bg-slate-50 p-3 rounded-2xl border-2 border-black/10">
                              <label className="font-comic font-bold text-sm text-gray-700 flex items-center gap-1">
                                  <span>🗣️</span> Voz do Narrador:
                              </label>
                              <select 
                                  value={selectedVoice}
                                  onChange={async (e) => {
                                      const newVoice = e.target.value;
                                      setSelectedVoice(newVoice);
                                      if (story) {
                                          const updatedStory = { ...story, voiceName: newVoice };
                                          setStory(updatedStory);
                                          await dbService.updateStory(user!.id, updatedStory);
                                      }
                                  }}
                                  className="p-2 border-2 border-black rounded-lg bg-white font-sans text-sm font-bold cursor-pointer"
                              >
                                  {VOICE_OPTIONS.map(v => (
                                      <option key={v.value} value={v.value}>{v.label}</option>
                                  ))}
                              </select>
                              
                              {currentChapter.generatedAudio && (
                                  <button
                                      onClick={async () => {
                                          if (confirm("Deseja regerar a narração deste capítulo com a nova voz selecionada?")) {
                                              const updatedChapters = [...story.chapters];
                                              updatedChapters[activeChapterIndex] = { ...currentChapter, generatedAudio: undefined };
                                              const updatedStory = { ...story, chapters: updatedChapters };
                                              setStory(updatedStory);
                                              await dbService.updateStory(user!.id, updatedStory);
                                              setTimeout(() => {
                                                  handleGenerateAudio();
                                              }, 100);
                                          }
                                      }}
                                      className="text-xs bg-cartoon-pink hover:bg-pink-600 text-white font-bold px-3 py-1.5 rounded-lg border-2 border-black shadow-doodle"
                                  >
                                      🔄 Trocar Voz / Regerar Capítulo
                                  </button>
                              )}
                          </div>
                        )}

                        <div className="flex flex-col md:flex-row items-center justify-between gap-4">
                            <div className="w-full md:w-auto">
                                {currentChapter.dialogueTurns && currentChapter.dialogueTurns.length > 0 ? (
                                    <Button
                                      onClick={handleGenerateAllChapterTurnAudios}
                                      disabled={
                                        generatingAudio ||
                                        generatingTurnId !== null ||
                                        currentChapter.dialogueTurns.every((t) => Boolean(t.generatedAudio))
                                      }
                                      variant="secondary"
                                      size="sm"
                                      loading={generatingAudio}
                                    >
                                      {currentChapter.dialogueTurns.every((t) => Boolean(t.generatedAudio))
                                        ? '✅ Todas as falas desta cena estão dubladas!'
                                        : '🎙️ Dublar Falas desta Cena'}
                                    </Button>
                                ) : currentChapter.generatedAudio ? (
                                    <AudioPlayer base64Audio={currentChapter.generatedAudio} />
                                ) : (
                                    <Button onClick={handleGenerateAudio} disabled={generatingAudio} variant="secondary" size="sm" loading={generatingAudio}>🔊 Narrar Capítulo ({VOICE_OPTIONS.find(v => v.value === selectedVoice)?.label.split(' ')[1] || 'Kore'})</Button>
                                )}
                            </div>
                            <div className="flex gap-4">
                                <Button onClick={() => setActiveChapterIndex(p => Math.max(0, p - 1))} disabled={activeChapterIndex === 0} variant="secondary">⬅️</Button>
                                <Button 
                                    onClick={() => {
                                        if (activeChapterIndex < story.chapters.length - 1) {
                                            setActiveChapterIndex(p => p + 1);
                                        } else {
                                            handleExit();
                                        }
                                    }} 
                                    variant={activeChapterIndex < story.chapters.length - 1 ? "primary" : "success"}
                                >
                                    {activeChapterIndex < story.chapters.length - 1 ? 'Próxima ➡️' : 'FINALIZAR 🎉'}
                                </Button>
                            </div>
                        </div>
                    </div>
                </Card>
                </div>
            </div>
          </>
      )}

      {isCinemaOpen && (
        <CinemaPlayer 
          story={story} 
          onClose={() => setIsCinemaOpen(false)} 
          onUpdateStory={(updatedStory) => setStory(updatedStory)}
          initialMode={cinemaInitialMode}
        />
      )}
    </div>
  );
};

export default StoryReader;

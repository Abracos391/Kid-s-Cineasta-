import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import {
  generateCaricatureFromPhoto,
  verifyCaricatureAndDescribe,
} from '../services/geminiService';
import { dbService } from '../services/dbService';
import { Avatar } from '../types';
import { useAuth } from '../context/AuthContext';
import { preloadImageSafe } from '../services/cineastaMotionEngine';
import { processAvatarCutout } from '../services/characterParadeEngine';

const normalizePhotoDataUrl = async (dataUrl: string, maxSide = 1024): Promise<{ mimeType: string; base64: string }> => {
  try {
    const img = await preloadImageSafe(dataUrl);
    const rawW = img.naturalWidth || img.width || 0;
    const rawH = img.naturalHeight || img.height || 0;
    if (!rawW || !rawH) throw new Error('Invalid image dimensions');
    const scale = Math.min(1, maxSide / Math.max(rawW, rawH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(rawW * scale));
    canvas.height = Math.max(1, Math.round(rawH * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const compressed = canvas.toDataURL('image/jpeg', 0.88);
    return {
      mimeType: 'image/jpeg',
      base64: compressed.includes(',') ? compressed.split(',')[1] : compressed,
    };
  } catch {
    const mimeMatch = dataUrl.match(/^data:([^;]+);base64,/);
    return {
      mimeType: mimeMatch?.[1] || 'image/jpeg',
      base64: dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl,
    };
  }
};

const exportCompactSpriteUrl = (cutoutCanvas: HTMLCanvasElement, maxSpriteSide = 384): string | undefined => {
  const cw = cutoutCanvas.width;
  const ch = cutoutCanvas.height;
  if (cw <= 0 || ch <= 0) return undefined;
  const scale = Math.min(1, maxSpriteSide / Math.max(cw, ch));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = Math.max(1, Math.round(cw * scale));
  outCanvas.height = Math.max(1, Math.round(ch * scale));
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return undefined;
  outCtx.drawImage(cutoutCanvas, 0, 0, outCanvas.width, outCanvas.height);
  const candidateUrl = outCanvas.toDataURL('image/png');
  return candidateUrl.length < 450_000 ? candidateUrl : undefined;
};

const AvatarCreator: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get('returnTo');
  const { user } = useAuth();
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  
  const [step, setStep] = useState<'upload' | 'camera' | 'processing' | 'result'>('upload');
  const [preview, setPreview] = useState<string | null>(null);
  const [generatedAvatar, setGeneratedAvatar] = useState<Avatar | null>(null);
  const [name, setName] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [isFlashing, setIsFlashing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [processError, setProcessError] = useState<string | null>(null);
  const [isVerifiedClean, setIsVerifiedClean] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [errors, setErrors] = useState<{name?: string, image?: string}>({});

  useEffect(() => {
    return () => {
      stopCameraStream();
      delete document.body.dataset.cameraOpen;
    };
  }, []);

  useEffect(() => {
    if (step === 'camera') {
      document.body.dataset.cameraOpen = 'true';
    } else {
      delete document.body.dataset.cameraOpen;
    }
    window.dispatchEvent(new Event('camera-modal-toggle'));
  }, [step]);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsCameraReady(false);
  };

  const attachStreamToVideo = async (stream: MediaStream) => {
    streamRef.current = stream;
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    video.muted = true;
    video.setAttribute('playsinline', 'true');
    try {
      await video.play();
    } catch {
      // Autoplay fallback handled by onLoadedMetadata/onCanPlay
    }
    if (video.readyState >= 2 && video.videoWidth > 0) {
      setIsCameraReady(true);
    }
  };

  useEffect(() => {
    if (step === 'camera' && streamRef.current && videoRef.current && !videoRef.current.srcObject) {
      void attachStreamToVideo(streamRef.current);
    }
  }, [step]);

  const startCamera = async (mode: 'user' | 'environment' = 'user') => {
    setErrors(prev => ({ ...prev, image: undefined }));
    setCameraError(null);
    stopCameraStream();
    setFacingMode(mode);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      // Fallback: open native mobile camera input
      nativeCameraInputRef.current?.click();
      return;
    }

    setStep('camera');
    setIsCameraReady(false);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { 
          facingMode: { ideal: mode },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });

      await attachStreamToVideo(stream);
    } catch (err) {
      console.error("Erro ao acessar câmera:", err);
      stopCameraStream();
      setStep('upload');
      setCameraError("Não conseguimos abrir a câmera ao vivo neste dispositivo. Use o botão \"Galeria\" ou \"Tirar Foto (Nativo)\" logo abaixo.");
    }
  };

  const switchCamera = () => {
    const newMode = facingMode === 'user' ? 'environment' : 'user';
    void startCamera(newMode);
  };

  const takePhoto = () => {
    const video = videoRef.current;
    if (!video) return;

    const rawW = video.videoWidth;
    const rawH = video.videoHeight;
    if (!rawW || !rawH) {
      setCameraError("A câmera ainda está iniciando. Aguarde um instante e toque no botão vermelho novamente.");
      return;
    }

    // Use mounted canvasRef if available, or safely create an offscreen canvas so photo capture NEVER silently fails
    const canvas = canvasRef.current || document.createElement('canvas');
    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(rawW, rawH));
    const width = Math.max(1, Math.round(rawW * scale));
    const height = Math.max(1, Math.round(rawH * scale));

    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;

    context.save();
    if (facingMode === 'user') {
      context.translate(width, 0);
      context.scale(-1, 1);
    }
    context.drawImage(video, 0, 0, width, height);
    context.restore();

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setIsFlashing(true);
    setCameraError(null);
    setErrors(prev => ({ ...prev, image: undefined }));
    setPreview(dataUrl);

    window.setTimeout(() => {
      setIsFlashing(false);
      stopCameraStream();
      setStep('upload');
    }, 120);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setPreview(reader.result as string);
        setCameraError(null);
        setErrors(prev => ({ ...prev, image: undefined }));
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const processImage = async () => {
    const newErrors: { name?: string; image?: string } = {};
    if (!name.trim()) newErrors.name = "O personagem precisa de um nome!";
    if (!preview) newErrors.image = "Precisamos de uma foto para começar!";
    
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    if (!user) {
      setProcessError("Sessão expirada. Faça login novamente para salvar seu avatar.");
      navigate('/auth');
      return;
    }

    setProcessError(null);
    setStep('processing');

    try {
      setStatusMsg("📷 Preparando sua foto...");
      const { mimeType, base64: base64Data } = await normalizePhotoDataUrl(preview!, 1024);

      let chosenCartoonUrl = '';
      let chosenSpriteUrl: string | undefined;
      let chosenDescription = `3D Pixar caricature of ${name.trim()}`;
      let passedAllChecks = false;
      let correctionHint = '';

      const MAX_ATTEMPTS = 2;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        setStatusMsg(
          attempt === 1
            ? "🎨 Criando sua caricatura 3D fiel à sua foto..."
            : "✨ Ajustando semelhança e limpando totalmente o fundo..."
        );

        const candidateUrl = await generateCaricatureFromPhoto(
          base64Data,
          mimeType,
          name.trim(),
          correctionHint
        );

        setStatusMsg("🔍 Conferindo se ficou parecido com você e sem fundo...");
        const loadedImg = await preloadImageSafe(candidateUrl);
        const cutout = processAvatarCutout(loadedImg);
        const spriteCandidate =
          cutout.mode === 'transparent_sprite' && cutout.canvas
            ? exportCompactSpriteUrl(cutout.canvas, 384)
            : undefined;

        const audit = await verifyCaricatureAndDescribe(
          base64Data,
          mimeType,
          candidateUrl,
          name.trim()
        );

        const cutoutClean = Boolean(spriteCandidate);
        const subjectOk = audit.sameSpeciesOrHuman && audit.matchesSubject;
        const backgroundOk = audit.hasCleanWhiteBackground && !audit.hasExtraObjectsOrScenery && cutoutClean;

        if (audit.characterDescription) {
          chosenDescription = audit.characterDescription;
        }
        chosenCartoonUrl = candidateUrl;
        chosenSpriteUrl = spriteCandidate;

        if (subjectOk && backgroundOk) {
          passedAllChecks = true;
          break;
        }

        // Build targeted correction instruction for Attempt 2
        const issues: string[] = [];
        if (!audit.sameSpeciesOrHuman) {
          issues.push('MUST remain the exact same species/HUMAN as the photo. Do NOT draw any animal, insect, bee, mascot, or random creature.');
        }
        if (!audit.matchesSubject) {
          issues.push('MUST closely resemble the exact face, skin tone, hair, age, glasses, and clothes of the person in the photo.');
        }
        if (!backgroundOk) {
          issues.push('MUST have a 100% solid, flat, pure white #FFFFFF background edge-to-edge. ZERO room, ZERO TV, ZERO furniture, ZERO scenery, ZERO shadows, ZERO extra objects.');
        }
        if (audit.issueSummary) {
          issues.push(audit.issueSummary);
        }
        correctionHint = issues.join(' ');

        // If on the final attempt it STILL turned the person into a totally different creature/species, refuse to save bogus art!
        if (attempt === MAX_ATTEMPTS && !audit.sameSpeciesOrHuman) {
          throw new Error(
            'A IA não conseguiu manter a sua aparência fiel desta vez. Tire uma foto de rosto/busto bem iluminada, de frente e sem objetos muito perto, e tente novamente.'
          );
        }
      }

      setStatusMsg("☁️ Salvando sua caricatura na biblioteca...");

      const newAvatar: Avatar = {
        id: crypto.randomUUID(),
        name: name.trim(),
        imageUrl: chosenCartoonUrl,
        ...(chosenSpriteUrl ? { spriteUrl: chosenSpriteUrl } : {}),
        description: chosenDescription,
      };

      await dbService.saveAvatar(user.id, newAvatar);

      setIsVerifiedClean(passedAllChecks);
      setGeneratedAvatar(newAvatar);
      setStep('result');
    } catch (error: any) {
      console.error("Erro no processamento:", error);
      setProcessError(error?.message || "Não conseguimos criar sua caricatura agora. Tente novamente.");
      setStep('upload');
    }
  };

  const finishCreation = () => {
    if (returnTo) {
        navigate(returnTo);
    } else {
        navigate('/create-story');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 pb-24">
       <div className="relative mb-8 text-center">
         <h1 className="font-heading text-5xl text-white text-stroke-black drop-shadow-md transform -rotate-2">
           Fábrica de Avatares
         </h1>
         {returnTo && <span className="bg-cartoon-yellow text-black font-bold px-2 py-1 rounded-lg text-sm">Modo Criação Rápida</span>}
      </div>

      {step === 'upload' && (
        <Card color="white" className="space-y-8" rotate>
          <div className="space-y-3">
            <label className="font-heading font-bold text-xl block">1. Qual o nome do personagem? <span className="text-red-500">*</span></label>
            <input 
              type="text" 
              value={name}
              onChange={(e) => {
                  setName(e.target.value);
                  setErrors(prev => ({...prev, name: undefined}));
              }}
              placeholder="Ex: Capitão Feijão"
              className={`w-full p-4 rounded-2xl border-4 ${errors.name ? 'border-red-500 bg-red-50' : 'border-black bg-cartoon-cream'} focus:border-cartoon-pink outline-none font-heading text-2xl shadow-inner transition-colors`}
            />
            {errors.name && <p className="text-red-500 font-bold text-sm animate-pulse">⚠️ {errors.name}</p>}
          </div>

          <div className="space-y-3">
             <label className="font-heading font-bold text-xl block">2. Hora da Foto! <span className="text-red-500">*</span></label>
             
             <div className={`border-4 border-dashed ${errors.image ? 'border-red-500 bg-red-50' : 'border-black bg-blue-50'} rounded-3xl p-8 text-center space-y-4 transition-colors relative`}>
              {preview ? (
                <div className="relative w-64 h-64 mx-auto rounded-full overflow-hidden border-4 border-black shadow-cartoon bg-white transform rotate-3">
                  <img src={preview} alt="Preview" className="w-full h-full object-cover" />
                  <button 
                    onClick={() => setPreview(null)}
                    className="absolute bottom-0 w-full bg-cartoon-orange text-black font-bold py-2 border-t-2 border-black hover:bg-orange-400 z-10"
                  >
                    Trocar Foto
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div 
                        onClick={() => startCamera('user')}
                        className="cursor-pointer bg-white border-4 border-black rounded-2xl p-6 hover:bg-cartoon-yellow transition-colors hover:scale-105 transform group"
                    >
                        <div className="text-6xl mb-2 group-hover:animate-bounce">📸</div>
                        <p className="font-comic font-bold text-xl">Usar Câmera</p>
                    </div>

                    <div 
                        onClick={() => fileInputRef.current?.click()}
                        className="cursor-pointer bg-white border-4 border-black rounded-2xl p-6 hover:bg-cartoon-blue hover:text-white transition-colors hover:scale-105 transform group"
                    >
                         <div className="text-6xl mb-2 group-hover:animate-pulse">📂</div>
                        <p className="font-comic font-bold text-xl">Galeria</p>
                    </div>
                </div>
              )}
              
              <input 
                type="file" 
                ref={fileInputRef} 
                accept="image/*" 
                className="hidden"
                onChange={handleFileChange} 
              />
              <input
                type="file"
                ref={nativeCameraInputRef}
                accept="image/*"
                capture="user"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>
            {cameraError && (
              <div className="bg-amber-50 border-2 border-amber-500 text-amber-900 rounded-xl p-3 text-sm font-bold text-center space-y-2">
                <p>⚠️ {cameraError}</p>
                <button
                  type="button"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  className="bg-cartoon-yellow text-black border-2 border-black px-4 py-1.5 rounded-lg font-bold hover:bg-yellow-300"
                >
                  📷 Tirar Foto (Nativo)
                </button>
              </div>
            )}
            {errors.image && <p className="text-red-500 font-bold text-center text-sm animate-pulse">⚠️ {errors.image}</p>}
          </div>

          {processError && (
            <div className="bg-red-50 border-3 border-red-500 text-red-900 rounded-2xl p-4 text-sm font-bold text-center">
              ⚠️ {processError}
            </div>
          )}

          <div className="flex justify-center pt-2">
            <Button 
              onClick={processImage} 
              variant="primary" 
              size="lg"
              className="w-full md:w-auto text-2xl"
              pulse={!!preview && !!name}
            >
              ✨ CRIAR AVATAR ✨
            </Button>
          </div>
        </Card>
      )}

      {/* Hidden canvas used to capture the still photo frame cleanly */}
      <canvas ref={canvasRef} className="hidden" />

      {step === 'camera' && (
          <div className="fixed inset-0 z-[10020] bg-black/95 flex flex-col items-center justify-center p-4 gap-3">
              <div className="bg-black/70 text-white px-4 py-1.5 rounded-full text-sm font-bold border border-white/30">
                📸 Toque no botão vermelho para TIRAR A FOTO
              </div>
              <div className="relative w-full max-w-lg bg-black rounded-3xl overflow-hidden border-8 border-cartoon-yellow shadow-2xl">
                  <video 
                      ref={videoRef} 
                      autoPlay 
                      playsInline 
                      muted 
                      className={`w-full h-auto max-h-[68vh] object-cover transition-transform duration-300 ${facingMode === 'user' ? 'transform scale-x-[-1]' : ''}`} 
                      onLoadedMetadata={() => {
                        if (videoRef.current && videoRef.current.videoWidth > 0) {
                          setIsCameraReady(true);
                        }
                      }}
                      onCanPlay={() => setIsCameraReady(true)}
                  ></video>

                  {isFlashing && (
                    <div className="absolute inset-0 bg-white/90 pointer-events-none transition-opacity" />
                  )}
                  
                  <div className="absolute bottom-0 left-0 w-full p-6 flex justify-between items-center bg-gradient-to-t from-black/85 to-transparent">
                       <button 
                         type="button"
                         onClick={() => { stopCameraStream(); setStep('upload'); }}
                         title="Cancelar"
                         className="bg-white/25 text-white rounded-full p-3 hover:bg-white/40 transition-colors w-12 h-12 flex items-center justify-center font-bold"
                       >
                           ✕
                       </button>

                       <button 
                         type="button"
                         onClick={takePhoto}
                         disabled={!isCameraReady}
                         title="Tirar Foto"
                         aria-label="Tirar Foto"
                         className={`w-20 h-20 rounded-full border-8 border-gray-300 shadow-lg flex items-center justify-center group transition-all transform active:scale-95
                            ${isCameraReady 
                                ? 'bg-white cursor-pointer hover:border-white' 
                                : 'bg-gray-400 cursor-not-allowed opacity-50'}`
                         }
                       >
                           <div className={`w-16 h-16 rounded-full border-4 border-white transition-colors ${isCameraReady ? 'bg-cartoon-red group-hover:bg-red-600' : 'bg-gray-500'}`}></div>
                       </button>

                       <button 
                         type="button"
                         onClick={switchCamera}
                         disabled={!isCameraReady}
                         title="Trocar Câmera"
                         className="bg-white/25 text-white rounded-full p-3 hover:bg-cartoon-blue/80 hover:text-white transition-colors w-12 h-12 flex items-center justify-center disabled:opacity-30"
                       >
                           🔄
                       </button>
                  </div>
              </div>
              {cameraError && (
                <p className="text-yellow-300 text-xs font-bold text-center max-w-md">{cameraError}</p>
              )}
          </div>
      )}

      {step === 'processing' && (
        <Card color="yellow" className="text-center py-16">
          <div className="animate-spin text-8xl mb-6 inline-block">🖌️</div>
          <h2 className="font-heading text-3xl mb-4">{statusMsg}</h2>
          <p className="text-lg font-bold text-gray-700 mb-6">Não feche essa tela...</p>
        </Card>
      )}

      {step === 'result' && generatedAvatar && (
        <div className="flex flex-col items-center space-y-6 animate-fade-in">
          
          <div className="text-center w-full">
             <h2 className="font-heading text-4xl text-white text-stroke-black mb-2 animate-bounce-slow">
               Ficou Incrível! 🤩
             </h2>
             <p className="text-sm font-bold text-white drop-shadow">
               Compare sua foto original com a caricatura recortada para os vídeos:
             </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-6 z-10">
            {preview && (
              <div className="bg-white border-4 border-black rounded-2xl p-2 shadow-cartoon text-center w-32 shrink-0 -rotate-2">
                <img
                  src={preview}
                  alt="Foto original"
                  className="w-full aspect-square object-cover rounded-xl border-2 border-gray-200"
                />
                <span className="text-[11px] font-bold text-gray-700 block mt-1">Foto Original</span>
              </div>
            )}

            <div className="relative transform hover:scale-105 transition-transform duration-300">
               <Card color="white" className="p-4 rotate-1 shadow-2xl max-w-xs sm:max-w-sm">
                 <div className="border-4 border-black rounded-xl overflow-hidden bg-gradient-to-b from-sky-50 to-amber-50 flex items-center justify-center p-2 min-h-[240px]">
                     <img 
                        src={generatedAvatar.spriteUrl || generatedAvatar.imageUrl} 
                        alt="Avatar gerado" 
                        className="w-full h-auto max-h-80 object-contain" 
                      />
                 </div>
                 <h2 className="font-heading text-3xl text-cartoon-purple text-center mt-3 mb-1 drop-shadow-sm">
                    {generatedAvatar.name}
                 </h2>
               </Card>
            </div>
          </div>
          
          <div className={`backdrop-blur-sm border-2 border-black px-6 py-2 rounded-full font-bold text-sm shadow-sm ${
            isVerifiedClean && generatedAvatar.spriteUrl
              ? 'bg-emerald-50 text-emerald-900'
              : 'bg-amber-50 text-amber-900'
          }`}>
              {isVerifiedClean && generatedAvatar.spriteUrl
                ? '✓ Semelhança confirmada + fundo limpo transparente prontos'
                : generatedAvatar.spriteUrl
                ? '✓ Miniatura transparente salva (se quiser, clique em Refazer)'
                : '⚠️ Salvo, mas recomendamos clicar em Refazer para isolar melhor o fundo'}
          </div>
          
          <div className="flex flex-col sm:flex-row justify-center gap-3 mt-2 w-full max-w-xl">
            <Button 
                onClick={processImage} 
                variant="secondary"
                className="flex-1"
            >
              🔁 Refazer Caricatura
            </Button>
            <Button 
                onClick={() => { setGeneratedAvatar(null); setName(''); setPreview(null); setProcessError(null); setStep('upload'); }} 
                variant="secondary"
                className="flex-1"
            >
              📸 Outra Foto
            </Button>
            <Button 
                onClick={finishCreation} 
                variant="success" 
                size="lg"
                className="flex-1 shadow-cartoon"
                pulse
            >
              {returnTo ? 'Voltar para Aula 🏫' : 'Criar História 🚀'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AvatarCreator;
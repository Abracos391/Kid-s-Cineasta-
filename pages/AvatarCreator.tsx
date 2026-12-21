import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import { analyzeFaceForAvatar, generateCaricatureImage } from '../services/geminiService';
import { dbService } from '../services/dbService';
import { Avatar } from '../types';
import { useAuth } from '../context/AuthContext';
import { preloadImageSafe } from '../services/cineastaMotionEngine';
import { processAvatarCutout } from '../services/characterParadeEngine';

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
    const newErrors: any = {};
    if (!name.trim()) newErrors.name = "O personagem precisa de um nome!";
    if (!preview) newErrors.image = "Precisamos de uma foto para começar!";
    
    if (Object.keys(newErrors).length > 0) {
        setErrors(newErrors);
        return;
    }

    if (!user) {
        alert("Erro crítico: Usuário não identificado. Faça login novamente.");
        navigate('/auth');
        return;
    }

    setStep('processing');

    try {
      setStatusMsg("🧐 Estudando seus traços para ficar bem parecido com você...");
      const dataUrl = preview!;
      const mimeMatch = dataUrl.match(/^data:([^;]+);base64,/);
      const mimeType = mimeMatch?.[1] || 'image/jpeg';
      const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const description = await analyzeFaceForAvatar(base64Data, name, mimeType);
      
      setStatusMsg("🎨 Criando sua caricatura 3D fiel à foto...");
      const cartoonUrl = await generateCaricatureImage(description, base64Data, mimeType);

      setStatusMsg("✂️ Preparando miniatura transparente para os vídeos...");
      let spriteUrl: string | undefined;
      try {
        const loadedImg = await preloadImageSafe(cartoonUrl);
        const cutout = processAvatarCutout(loadedImg);
        if (cutout.mode === 'transparent_sprite' && cutout.canvas) {
          const maxSpriteSide = 384;
          const cw = cutout.canvas.width;
          const ch = cutout.canvas.height;
          if (cw > 0 && ch > 0) {
            const scale = Math.min(1, maxSpriteSide / Math.max(cw, ch));
            const outCanvas = document.createElement('canvas');
            outCanvas.width = Math.max(1, Math.round(cw * scale));
            outCanvas.height = Math.max(1, Math.round(ch * scale));
            const outCtx = outCanvas.getContext('2d');
            if (outCtx) {
              outCtx.drawImage(cutout.canvas, 0, 0, outCanvas.width, outCanvas.height);
              const candidateUrl = outCanvas.toDataURL('image/png');
              if (candidateUrl.length < 450_000) {
                spriteUrl = candidateUrl;
              }
            }
          }
        }
      } catch (spriteErr) {
        console.warn("Não foi possível gerar sprite transparente antecipado; usando fallback automático no player.", spriteErr);
      }

      setStatusMsg("☁️ Salvando no banco de dados...");
      
      const newAvatar: Avatar = {
        id: crypto.randomUUID(),
        name: name.trim(),
        imageUrl: cartoonUrl,
        ...(spriteUrl ? { spriteUrl } : {}),
        description
      };
      
      await dbService.saveAvatar(user.id, newAvatar);
      
      setGeneratedAvatar(newAvatar);
      setStep('result');
    } catch (error: any) {
      console.error("Erro no processamento:", error);
      alert(`Ocorreu um erro ao criar o avatar: ${error.message}`);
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

          <div className="flex justify-center pt-4">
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
             <h2 className="font-heading text-4xl text-white text-stroke-black mb-4 animate-bounce-slow">
               Ficou Incrível! 🤩
             </h2>
          </div>

          {/* ESTE É O CARTÃO GRANDE COM A FOTO - O QUE VOCÊ QUERIA */}
          <div className="relative transform hover:scale-105 transition-transform duration-300 z-10">
             <Card color="white" className="p-4 rotate-2 shadow-2xl max-w-sm">
               <div className="border-4 border-black rounded-xl overflow-hidden bg-gradient-to-b from-sky-50 to-amber-50 flex items-center justify-center p-2">
                   <img 
                      src={generatedAvatar.spriteUrl || generatedAvatar.imageUrl} 
                      alt="Avatar gerado" 
                      className="w-full h-auto max-h-80 object-contain" 
                    />
               </div>
               <h2 className="font-heading text-4xl text-cartoon-purple text-center mt-4 mb-2 drop-shadow-sm">
                  {generatedAvatar.name}
               </h2>
             </Card>
          </div>
          
          <div className="bg-white/90 backdrop-blur-sm border-2 border-black text-gray-800 px-6 py-2 rounded-full font-bold text-sm shadow-sm">
              {generatedAvatar.spriteUrl
                ? '✓ Caricatura fiel + miniatura transparente prontas'
                : '✅ Personagem salvo na biblioteca'}
          </div>
          
          <div className="flex flex-col sm:flex-row justify-center gap-6 mt-4 w-full max-w-lg">
            <Button 
                onClick={() => { setGeneratedAvatar(null); setName(''); setPreview(null); setStep('upload'); }} 
                variant="secondary"
                className="flex-1"
            >
              🔄 Criar Outro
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
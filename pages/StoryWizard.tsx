
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import { Avatar } from '../types';
import { generateStory } from '../services/geminiService';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/authService';
import { dbService } from '../services/dbService';

const StoryWizard: React.FC = () => {
  const navigate = useNavigate();
  const { i18n } = useTranslation();
  const { user, refreshUser } = useAuth();
  const isAdmin = user && (
    user.whatsapp === 'cineastakids.acao@gmail.com' ||
    user.whatsapp === 'admin' ||
    user.whatsapp?.includes('olivalexcelso') ||
    user.name?.toLowerCase().includes('admin') ||
    user.plan === 'enterprise'
  );

  const [avatars, setAvatars] = useState<Avatar[]>([]);
  const [selectedAvatarIds, setSelectedAvatarIds] = useState<string[]>([]);
  const [theme, setTheme] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [canCreate, setCanCreate] = useState(true);
  
  const [isKeyLeaked, setIsKeyLeaked] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState('Kore');
  const [selectedAspectRatio, setSelectedAspectRatio] = useState<'16:9' | '9:16'>('16:9');
  const [selectedStyle, setSelectedStyle] = useState<'kids' | 'dynamic' | 'musical' | 'youtube'>('kids');

  useEffect(() => {
    const loadAvatars = async () => {
        if (!user) return;
        try {
            const userAvatars = await dbService.getUserAvatars(user.id);
            setAvatars(userAvatars);
            
            const check = authService.canCreateStory(user);
            setCanCreate(check.allowed);
            if (!check.allowed) {
                setErrorMsg(`⚠️ ${check.reason}`);
            }
        } catch (e) {
            console.error("Erro ao carregar avatares:", e);
        }
    };
    loadAvatars();
    const onFocus = () => loadAvatars();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [user]);

  const toggleAvatar = (id: string) => {
    if (selectedAvatarIds.includes(id)) {
      setSelectedAvatarIds(prev => prev.filter(aid => aid !== id));
    } else {
      if (selectedAvatarIds.length >= 3) {
        alert("Ei! Escolha no máximo 3 amigos para a aventura!");
        return;
      }
      setSelectedAvatarIds(prev => [...prev, id]);
    }
  };

  const handleGenerate = async () => {
    setErrorMsg('');
    setIsKeyLeaked(false);
    
    if (!theme.trim()) { alert("Por favor, digite sobre o que será a história!"); return; }
    if (selectedAvatarIds.length === 0) { alert("Selecione pelo menos um personagem!"); return; }
    if (!user) return;

    const check = authService.canCreateStory(user);
    if (!check.allowed) {
        if (confirm(`${check.reason}\n\n✨ Seus créditos acabaram por hoje. Deseja ver os planos Premium ou ir para sua Biblioteca?`)) {
            navigate('/pricing');
        }
        return;
    }

    setLoading(true);
    const selectedChars = avatars.filter(a => selectedAvatarIds.includes(a.id));

    try {
      // GERAÇÃO DA HISTÓRIA - Agora passando o idioma atual e o estilo selecionado
      const storyData = await generateStory(theme, selectedChars, i18n.language, selectedStyle);
      
      const storyId = crypto.randomUUID();
      const fullStory = {
        id: storyId,
        createdAt: Date.now(),
        characters: selectedChars,
        theme,
        isPremium: check.type === 'premium',
        isEducational: false,
        voiceName: selectedVoice,
        videoAspectRatio: selectedAspectRatio,
        style: selectedStyle,
        ...storyData
      };

      await authService.consumeStoryCredit(user.id, check.type || 'free');
      refreshUser();
      await dbService.saveStory(user.id, fullStory);

      setTimeout(() => {
          navigate(`/story/${storyId}`);
      }, 500);

    } catch (error: any) {
      console.error("Erro na integração:", error);
      
      const errStr = JSON.stringify(error, Object.getOwnPropertyNames(error)).toLowerCase();
      const msg = (error.message || '').toLowerCase();
      
      if (
          msg.includes("leaked") || 
          msg.includes("critical_api_key_leaked") || 
          errStr.includes("leaked") ||
          errStr.includes("permission_denied")
         ) {
          setIsKeyLeaked(true);
      } else {
          setErrorMsg(error.message || "Erro desconhecido ao criar história.");
      }
    } finally {
      setLoading(false);
    }
  };

  if (isKeyLeaked) {
      return (
          <div className="max-w-3xl mx-auto px-4 py-12 text-center">
              <Card color="orange" className="animate-wobble-slow border-red-500 border-4">
                  <div className="text-6xl mb-4">🚨</div>
                  <h1 className="font-heading text-3xl mb-4 text-red-600">Ação Necessária: Chave de API Bloqueada</h1>
                  <p className="font-sans text-xl font-bold text-gray-800 mb-6">
                      O Google detectou que a chave de API (API Key) usada neste projeto vazou publicamente e a desativou por segurança.
                  </p>
                  
                  <div className="bg-white p-6 rounded-xl border-2 border-black text-left space-y-4 mb-6">
                      <p className="font-bold">Como resolver (para o desenvolvedor):</p>
                      <ol className="list-decimal pl-5 space-y-2">
                          <li>Acesse o <a href="https://aistudio.google.com/app/apikey" target="_blank" className="text-blue-600 underline">Google AI Studio</a>.</li>
                          <li>Delete a chave antiga que vazou.</li>
                          <li>Crie uma nova API Key.</li>
                          <li>Volte ao código e atualize o arquivo <code>.env</code> com a nova chave.</li>
                          <li>Reinicie o servidor do projeto.</li>
                      </ol>
                  </div>
                  
                  <Button onClick={() => setIsKeyLeaked(false)} variant="secondary">
                      Tentar Novamente (Após trocar a chave)
                  </Button>
              </Card>
          </div>
      );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 pb-20">
      <div className="flex flex-col md:flex-row justify-between items-center mb-10 gap-4">
        <h1 className="font-heading text-4xl md:text-5xl text-white text-stroke-black drop-shadow-md">
            Montando a Aventura 🗺️
        </h1>
        {isAdmin ? (
          <div className="bg-gradient-to-r from-yellow-400 via-amber-500 to-orange-500 text-black border-4 border-black px-5 py-2.5 rounded-2xl text-center shadow-cartoon font-bold transform rotate-1 animate-pulse shrink-0">
            <span className="text-xl mr-1">👑</span> Parceiro VIP / YouTube
            <span className="block text-[10px] uppercase tracking-wider font-mono mt-0.5 text-gray-900">Histórias Ilimitadas (1 a 2 por dia liberadas!)</span>
          </div>
        ) : user?.plan === 'free' ? (
          <div className="bg-white border-2 border-black px-4 py-2 rounded-lg text-sm font-bold shadow-doodle flex flex-col items-end gap-1 transform rotate-1">
               <div className="text-xs text-gray-500 mb-1 uppercase tracking-wide">Seus Créditos (Mês)</div>
               <div className="flex items-center gap-3">
                   <div className="text-right">
                       <span className="block text-xs">🌟 Completa</span>
                       <span className={`text-lg font-comic ${user.monthlyPremiumTrialUsed < 1 ? "text-green-600" : "text-gray-400"}`}>
                           {1 - (user.monthlyPremiumTrialUsed || 0)}/1
                       </span>
                   </div>
                   <div className="w-px h-8 bg-gray-300"></div>
                    <div className="text-right">
                       <span className="block text-xs">📝 Texto</span>
                       <span className={`text-lg font-comic ${user.monthlyFreeUsed < 3 ? "text-blue-600" : "text-gray-400"}`}>
                           {3 - (user.monthlyFreeUsed || 0)}/3
                       </span>
                   </div>
               </div>
          </div>
        ) : null}
      </div>

      <div className="grid md:grid-cols-2 gap-8 md:gap-12 items-start">
        <div className="transform -rotate-1">
            <Card title="1. Quem vai participar?" color="green">
            {avatars.length === 0 ? (
                <div className="text-center py-12 bg-white/50 rounded-2xl border-2 border-black border-dashed">
                <p className="mb-6 font-heading text-xl">Opa! O elenco está vazio.</p>
                <Button onClick={() => navigate('/avatars')} variant="secondary">Criar Personagem</Button>
                </div>
            ) : (
                <div className="grid grid-cols-2 gap-4">
                {avatars.map(avatar => {
                    const isSelected = selectedAvatarIds.includes(avatar.id);
                    return (
                        <div 
                        key={avatar.id}
                        onClick={() => toggleAvatar(avatar.id)}
                        className={`cursor-pointer rounded-2xl border-4 transition-all transform duration-200 overflow-hidden bg-white ${
                            isSelected 
                            ? 'border-cartoon-pink scale-105 shadow-cartoon rotate-2 z-10' 
                            : 'border-black hover:scale-105 hover:border-gray-600 opacity-80 hover:opacity-100'
                        }`}
                        >
                        <img src={avatar.imageUrl} alt={avatar.name} className="w-full h-32 object-cover border-b-4 border-black" />
                        <div className={`p-2 font-bold text-center font-heading text-sm truncate ${isSelected ? 'bg-cartoon-pink text-white' : ''}`}>
                            {isSelected ? '✅ ' : ''}{avatar.name}
                        </div>
                        </div>
                    );
                })}
                </div>
            )}
            <p className="mt-4 font-bold text-right text-lg">{selectedAvatarIds.length}/3 escolhidos</p>
            </Card>
        </div>

        <div className="space-y-8">
          <div className="transform rotate-1">
            <Card title="2. O que vai acontecer?" color="orange">
                <div className="bg-white p-2 rounded-2xl border-4 border-black mb-3">
                    <textarea
                    className="w-full h-40 p-4 rounded-xl outline-none resize-none font-sans text-xl bg-cartoon-cream disabled:opacity-50"
                    placeholder="Ex: Eles encontraram uma nave espacial no quintal e viajaram para o planeta dos doces..."
                    value={theme}
                    onChange={(e) => setTheme(e.target.value)}
                    disabled={!canCreate || loading}
                    />
                </div>
                
                <div className="mt-4">
                    <p className="text-xs font-bold text-gray-700 mb-2 uppercase tracking-wide">💡 Lições & Ideias Rápidas para os Pais:</p>
                    <div className="flex flex-wrap gap-2">
                        {[
                            { label: "🚫 Não falar com estranhos", text: "Não fale com estranhos: mostre de forma lúdica a importância de sempre avisar os pais se algum desconhecido vier falar com eles." },
                            { label: "🥦 Comer vegetais saudáveis", text: "Comer vegetais: mostre que os legumes dão super-poderes engraçados de energia e alegria." },
                            { label: "🦷 Escovar os dentes", text: "Escovar os dentes: uma batalha divertida contra os monstrinhos invisíveis das cáries usando super escovas." },
                            { label: "🤝 Compartilhar brinquedos", text: "Compartilhar e brincar juntos: mostre que dividir o brinquedo multiplica a diversão." },
                            { label: "🛌 Dormir cedo", text: "Dormir na hora certa: uma aventura mágica na terra dos sonhos que só começa quando fechamos os olhos." }
                        ].map((lesson, idx) => (
                            <button
                                key={idx}
                                type="button"
                                onClick={() => setTheme(lesson.text)}
                                className="bg-white text-gray-800 hover:bg-cartoon-pink hover:text-white px-3 py-1.5 rounded-full border-2 border-black font-bold text-xs transition-all transform hover:scale-105 active:scale-95 shadow-cartoon"
                            >
                                {lesson.label}
                            </button>
                        ))}
                    </div>
                </div>
            </Card>
          </div>

          <div className="transform -rotate-1">
            <Card title="3. Quem vai narrar a história? 🗣️" color="purple">
              <p className="text-xs text-white/90 mb-4 leading-tight">
                Selecione o dublador ideal para dar vida aos diálogos e narrações!
              </p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: 'Kore', label: '👧 Tia Cine', desc: 'Feminina Suave' },
                  { value: 'Aoede', label: '👩 Mamãe', desc: 'Feminina Doce' },
                  { value: 'Puck', label: '👦 Tio Cine', desc: 'Masculina Jovem' },
                  { value: 'Charon', label: '👨 Papai / Tio', desc: 'Masculina Suave' },
                  { value: 'Fenrir', label: '🦁 Monstro', desc: 'Masculina Grave' }
                ].map((v) => {
                  const isSel = selectedVoice === v.value;
                  return (
                    <button
                      key={v.value}
                      type="button"
                      onClick={() => setSelectedVoice(v.value)}
                      className={`relative flex flex-col items-center justify-center p-2 rounded-xl border-2 transition-all duration-150 cursor-pointer text-center ${
                        isSel 
                          ? 'bg-cartoon-yellow text-black border-black scale-105 shadow-cartoon' 
                          : 'bg-white text-gray-800 border-black/30 hover:bg-gray-50'
                      }`}
                    >
                      <span className="font-heading text-xs font-bold block leading-tight">{v.label}</span>
                      <span className="text-[9px] text-gray-500 block">{v.desc}</span>
                      {isSel && (
                        <span className="absolute -top-1 -right-1 bg-cartoon-pink text-white text-[9px] font-heading px-1.5 rounded-full border border-black scale-90">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </Card>
          </div>

          <div className="transform rotate-1">
            <Card title="4. Formato da Aventura 📺" color="green">
              <p className="text-xs text-white/90 mb-4 leading-tight">
                Selecione o formato ideal para as imagens e o vídeo da sua aventura!
              </p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: '16:9', label: '📺 Paisagem (16:9)', desc: 'Ideal para TV, Notebook' },
                  { value: '9:16', label: '📱 Retrato (9:16)', desc: 'Ideal para Celulares' }
                ].map((v) => {
                  const isSel = selectedAspectRatio === v.value;
                  return (
                    <button
                      key={v.value}
                      type="button"
                      onClick={() => setSelectedAspectRatio(v.value as '16:9' | '9:16')}
                      className={`relative flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all duration-150 cursor-pointer text-center ${
                        isSel 
                          ? 'bg-cartoon-yellow text-black border-black scale-105 shadow-cartoon' 
                          : 'bg-white text-gray-800 border-black/30 hover:bg-gray-50'
                      }`}
                    >
                      <span className="font-heading text-xs font-bold block leading-tight">{v.label}</span>
                      <span className="text-[9px] text-gray-500 block">{v.desc}</span>
                      {isSel && (
                        <span className="absolute -top-1 -right-1 bg-cartoon-pink text-white text-[9px] font-heading px-1.5 rounded-full border border-black scale-90">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </Card>
          </div>

          <div className="transform -rotate-1">
            <Card title="5. Estilo de Roteiro 🎭" color="pink">
              <p className="text-xs text-white/95 mb-4 leading-tight">
                Escolha o estilo de roteiro ideal para sua história! Nosso mecanismo flexível se adapta a diferentes propostas.
              </p>
              <div className="grid grid-cols-1 gap-2">
                {[
                  { value: 'kids', label: '🎭 Padrão Kids (Retenção)', desc: 'Narrativa clássica com suspense lúdico, humor e lições sociais ou de vida.' },
                  { value: 'youtube', label: '🚀 YouTube Viral (CTR & Retenção Máxima)', desc: 'Arco de altíssimo engajamento: ganchos rápidos nos primeiros 10 segundos, frases ultra-curtas de locução rápida, sugestões de efeitos sonoros [SFX] na narração e quebra da quarta parede no meio do vídeo!' },
                  { value: 'dynamic', label: '⚡ Reels Dinâmico (Facebook/TikTok)', desc: 'Estrutura acelerada com gancho imediato, ação frenética em escalada, climax e efeitos visuais/sonoros.' },
                  { value: 'musical', label: '🎵 Fábrica de Musicais (Broadway)', desc: 'Os personagens dialogam em prosa e rompem em cantoria alegre com estrofes rimadas!' }
                ].map((v) => {
                  const isSel = selectedStyle === v.value;
                  return (
                    <button
                      key={v.value}
                      type="button"
                      onClick={() => setSelectedStyle(v.value as 'kids' | 'dynamic' | 'musical' | 'youtube')}
                      className={`relative flex flex-col items-start justify-center p-3 rounded-xl border-2 transition-all duration-150 cursor-pointer text-left w-full ${
                        isSel 
                          ? 'bg-cartoon-yellow text-black border-black scale-102 shadow-cartoon' 
                          : 'bg-white text-gray-800 border-black/30 hover:bg-gray-50'
                      }`}
                    >
                      <span className="font-heading text-xs font-bold block leading-tight">{v.label}</span>
                      <span className="text-[10px] text-gray-500 block mt-1 leading-normal">{v.desc}</span>
                      {isSel && (
                        <span className="absolute top-2 right-2 bg-cartoon-pink text-white text-[9px] font-heading px-1.5 py-0.5 rounded-full border border-black scale-90">
                          ATIVADO ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </Card>
          </div>

          <div className="transform hover:scale-105 transition-transform relative group">
             {errorMsg && (
                 <div className="bg-white border-4 border-red-500 text-black p-4 rounded-xl mb-4 shadow-doodle text-center animate-wobble-slow">
                     <p className="font-heading text-xl text-red-600 leading-tight">{errorMsg}</p>
                 </div>
             )}
             
             {canCreate && (
                 <Button 
                    className="w-full text-2xl py-6 shadow-cartoon-lg" 
                    variant="primary"
                    disabled={loading || avatars.length === 0}
                    onClick={handleGenerate}
                    loading={loading}
                    pulse={!loading && !!theme && selectedAvatarIds.length > 0}
                >
                    {loading ? 'Escrevendo a história... 🪄' : 'CRIAR HISTÓRIA! 🎬'}
                </Button>
             )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default StoryWizard;

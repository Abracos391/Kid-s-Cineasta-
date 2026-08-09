import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { dbService } from '../services/dbService';
import { generateYoutubePromo, generateChapterIllustration, generateAnimateDiffScript } from '../services/geminiService';
import { Story, User } from '../types';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';

const Admin: React.FC = () => {
  const { user, logout, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [stories, setStories] = useState<Story[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedStory, setSelectedStory] = useState<Story | null>(null);
  const [generatingPromo, setGeneratingPromo] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // AnimateDiff & GPU Simulation states
  const [activeTab, setActiveTab] = useState<'promo' | 'animatediff' | 'strategy'>('promo');
  const [model, setModel] = useState('hello_young_v10.safetensors');
  const [motionModule, setMotionModule] = useState('mm_sd15_v3.safetensors');
  const [totalFrames, setTotalFrames] = useState(32);
  const [fps, setFps] = useState(8);
  const [closeLoop, setCloseLoop] = useState('A');
  const [motionLora, setMotionLora] = useState('v2_lora_ZoomOut');
  const [motionLoraWeight, setMotionLoraWeight] = useState(0.75);
  const [controlNetPreprocessor, setControlNetPreprocessor] = useState('dw_openpose_full');
  const [controlNetModel, setControlNetModel] = useState('control_v11p_sd15_openpose');
  
  const [generatingScript, setGeneratingScript] = useState(false);
  const [generatedScript, setGeneratedScript] = useState<any | null>(null);
  const [generatingStoryboard, setGeneratingStoryboard] = useState(false);
  const [storyboardImages, setStoryboardImages] = useState<string[]>([]);
  const [checklist, setChecklist] = useState({
    madeForKids: false,
    ctrThumbnail: false,
    hookSeconds: false,
    sfxSync: false,
    dynamicSubs: false,
    shortsBait: false,
    communityPost: false,
    globalSubtitles: false,
  });

  // Admin page is accessible directly to manage stories and video studio
  const isAdmin = true;

  useEffect(() => {
    // Wait until AuthContext finishes checking the session
    if (authLoading) return;

    const loadData = async () => {
      setLoading(true);
      try {
        const [allStories, allUsers] = await Promise.all([
          dbService.getAllStories(),
          dbService.getAllUsers()
        ]);
        
        // Ordena histórias pelas mais recentes primeiro
        setStories(allStories.sort((a, b) => b.createdAt - a.createdAt));
        setUsers(allUsers);
      } catch (e) {
        console.error("Erro ao carregar dados do admin:", e);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [user, authLoading]);

  // Synchronize state when selected story changes
  useEffect(() => {
    if (selectedStory) {
      if (selectedStory.animateDiffConfig) {
        const config = selectedStory.animateDiffConfig;
        setModel(config.model || 'hello_young_v10.safetensors');
        setMotionModule(config.motionModule || 'mm_sd15_v3.safetensors');
        setTotalFrames(config.totalFrames || 32);
        setFps(config.fps || 8);
        setCloseLoop(config.closeLoop || 'A');
        setMotionLora(config.motionLora || 'v2_lora_ZoomOut');
        setMotionLoraWeight(config.motionLoraWeight !== undefined ? config.motionLoraWeight : 0.75);
        setControlNetPreprocessor(config.controlNetPreprocessor || 'dw_openpose_full');
        setControlNetModel(config.controlNetModel || 'control_v11p_sd15_openpose');
        
        setGeneratedScript({
          promptPrefix: config.promptPrefix,
          promptSuffix: config.promptSuffix,
          keyframes: config.keyframes,
          suggestedLora: config.motionLora,
          renderEstimate: 'Configurações carregadas do banco de dados'
        });
      } else {
        setModel('hello_young_v10.safetensors');
        setMotionModule('mm_sd15_v3.safetensors');
        setTotalFrames(32);
        setFps(8);
        setCloseLoop('A');
        setMotionLora('v2_lora_ZoomOut');
        setMotionLoraWeight(0.75);
        setControlNetPreprocessor('dw_openpose_full');
        setControlNetModel('control_v11p_sd15_openpose');
        setGeneratedScript(null);
      }
      setStoryboardImages([]);
    }
  }, [selectedStory]);

  const handleSaveAnimateDiffConfig = async (updatedScript?: any) => {
    if (!selectedStory) return;
    
    const configToSave = {
      model,
      motionModule,
      totalFrames,
      fps,
      closeLoop,
      motionLora,
      motionLoraWeight,
      controlNetPreprocessor,
      controlNetModel,
      promptPrefix: updatedScript ? updatedScript.promptPrefix : (generatedScript?.promptPrefix || ''),
      promptSuffix: updatedScript ? updatedScript.promptSuffix : (generatedScript?.promptSuffix || ''),
      keyframes: updatedScript ? updatedScript.keyframes : (generatedScript?.keyframes || [])
    };

    const updatedStory = {
      ...selectedStory,
      animateDiffConfig: configToSave
    };

    setSelectedStory(updatedStory);
    setStories(prev => prev.map(s => s.id === selectedStory.id ? updatedStory : s));
    await dbService.updateStory(selectedStory.userId || user!.id, updatedStory);
  };

  const handleGenerateAnimateDiffScript = async () => {
    if (!selectedStory) return;
    setGeneratingScript(true);
    try {
      const chaptersText = selectedStory.chapters.map(c => `${c.title}: ${c.text}`).join("\n\n");
      const charsDesc = selectedStory.characters ? selectedStory.characters.map(c => `${c.name} (${c.description})`).join(', ') : '';
      
      const script = await generateAnimateDiffScript(
        selectedStory.title,
        chaptersText,
        charsDesc,
        totalFrames,
        fps
      );

      setGeneratedScript(script);
      
      // Auto-save this newly generated script config
      const configToSave = {
        model,
        motionModule,
        totalFrames,
        fps,
        closeLoop,
        motionLora: script.suggestedLora || motionLora,
        motionLoraWeight,
        controlNetPreprocessor,
        controlNetModel,
        promptPrefix: script.promptPrefix,
        promptSuffix: script.promptSuffix,
        keyframes: script.keyframes
      };

      const updatedStory = {
        ...selectedStory,
        animateDiffConfig: configToSave
      };

      setSelectedStory(updatedStory);
      setStories(prev => prev.map(s => s.id === selectedStory.id ? updatedStory : s));
      await dbService.updateStory(selectedStory.userId || user!.id, updatedStory);
      alert("Sucesso: Roteiro de Prompt Travel gerado pela IA!");
    } catch (e) {
      console.error(e);
      alert("Erro ao gerar roteiro AnimateDiff com Gemini.");
    } finally {
      setGeneratingScript(false);
    }
  };

  const handleGenerateStoryboard = () => {
    if (!generatedScript || !generatedScript.keyframes) return;
    setGeneratingStoryboard(true);
    
    // Pick up to 4 keyframe prompts
    const kfs = generatedScript.keyframes.slice(0, 4);
    const prefix = generatedScript.promptPrefix;
    const suffix = generatedScript.promptSuffix;
    
    const urls = kfs.map((kf: any, idx: number) => {
      const prompt = `children video frame animation scene, ${kf.prompt}, Disney 3D Pixar style, vibrant colors, expressive character, ${prefix}, ${suffix}`;
      const seed = Math.floor(Math.random() * 99999) + idx;
      return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=512&height=512&seed=${seed}&nologo=true&model=flux`;
    });
    
    setStoryboardImages(urls);
    setGeneratingStoryboard(false);
  };

  const getPromptTravelText = () => {
    if (!generatedScript) return '';
    let text = `${generatedScript.promptPrefix}\n`;
    generatedScript.keyframes.forEach((kf: any) => {
      text += `${kf.frame}: ${kf.prompt},\n`;
    });
    text += `${generatedScript.promptSuffix}`;
    if (motionLora !== 'None') {
      text += ` <lora:${motionLora}:${motionLoraWeight}>`;
    }
    return text;
  };

  const getAPIRequestPayload = () => {
    if (!generatedScript) return '';
    const payload = {
      prompt: getPromptTravelText(),
      negative_prompt: "deformed, low quality, bad anatomy, text, nsfw, blurry, watermark",
      steps: 20,
      sampler_name: "DPM++ 2M Karras",
      cfg_scale: 10,
      width: 512,
      height: 512,
      alwayson_scripts: {
        "AnimateDiff": {
          "args": [
            {
              "model": motionModule,
              "enable": true,
              "video_length": totalFrames,
              "fps": fps,
              "loop_number": 0,
              "closed_loop": closeLoop,
              "controlnet_preprocessor": controlNetPreprocessor
            }
          ]
        }
      }
    };
    return JSON.stringify(payload, null, 2);
  };

  const handleCopyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleGeneratePromo = async (story: Story) => {
    setGeneratingPromo(true);
    try {
      const chaptersText = story.chapters.map(c => `${c.title}: ${c.text}`).join("\n\n");
      const promo = await generateYoutubePromo(story.title, chaptersText);
      const updatedStory = { ...story, youtubePromo: promo };
      
      // Update locally
      setSelectedStory(updatedStory);
      setStories(prev => prev.map(s => s.id === story.id ? updatedStory : s));
      
      // Save to IndexedDB
      await dbService.updateStory(story.userId || user!.id, updatedStory);
      alert("Metadados gerados com sucesso!");
    } catch (e) {
      console.error(e);
      alert("Erro ao gerar metadados do YouTube.");
    } finally {
      setGeneratingPromo(false);
    }
  };

  if (!isAdmin) return null;

  const filteredStories = stories.filter(s => 
    s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.theme.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 pb-20 font-sans">
      
      {/* Top Banner */}
      <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4 bg-slate-900 text-white p-6 rounded-3xl border-4 border-black shadow-cartoon">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 bg-cartoon-yellow rounded-full border-4 border-black flex items-center justify-center text-3xl shadow-sm transform -rotate-6">
            🛡️
          </div>
          <div>
            <h1 className="font-comic text-3xl text-cartoon-yellow text-stroke-black leading-tight">Painel Administrativo</h1>
            <p className="text-sm text-slate-400 font-mono">Cineasta Kids • Gestão e Criação de Conteúdo</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/">
            <Button variant="secondary" size="sm">App 🏠</Button>
          </Link>
          <Button 
            variant="danger" 
            size="sm" 
            onClick={() => { logout(); navigate('/'); }}
          >
            Sair 🚪
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-20">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-4 border-cartoon-blue border-t-transparent mb-4"></div>
          <p className="font-comic text-xl font-bold">Carregando dados administrativos...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          
          {/* List of Stories Column */}
          <div className="lg:col-span-2 space-y-6">
            <Card title="📜 Histórias do Sistema" color="yellow">
              
              {/* Search input */}
              <div className="mb-4">
                <input 
                  type="text" 
                  placeholder="🔍 Pesquisar histórias por título ou tema..." 
                  className="w-full p-3 border-3 border-black rounded-xl outline-none font-sans"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
              </div>

              {filteredStories.length === 0 ? (
                <p className="text-center py-12 text-gray-500 font-bold">Nenhuma história encontrada.</p>
              ) : (
                <div className="space-y-4 max-h-[600px] overflow-y-auto pr-2">
                  {filteredStories.map((s) => {
                    const isSel = selectedStory?.id === s.id;
                    const formattedDate = new Date(s.createdAt).toLocaleDateString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric'
                    });

                    return (
                      <div 
                        key={s.id}
                        onClick={() => {
                          setSelectedStory(s);
                          setGeneratedThumbnailUrl(null);
                        }}
                        className={`p-4 rounded-xl border-3 transition-all cursor-pointer text-left ${
                          isSel 
                            ? 'bg-cartoon-purple/10 border-cartoon-purple shadow-cartoon' 
                            : 'bg-white border-black hover:bg-gray-50'
                        }`}
                      >
                        <div className="flex justify-between items-start gap-2 mb-1">
                          <h3 className="font-comic font-bold text-lg text-black">{s.title}</h3>
                          <span className="text-xs bg-gray-100 border border-black/20 px-2 py-0.5 rounded font-bold whitespace-nowrap">
                            {formattedDate}
                          </span>
                        </div>
                        <p className="text-sm text-gray-600 line-clamp-2 font-sans mb-3"><strong>Tema/Lição:</strong> {s.theme}</p>
                        
                        <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-gray-100">
                          <div className="flex gap-1.5">
                            {s.characters?.map((c, i) => (
                              <span key={i} className="text-xs bg-cartoon-yellow/20 text-yellow-800 border border-cartoon-yellow/50 px-2 py-0.5 rounded-full font-bold">
                                👤 {c.name}
                              </span>
                            ))}
                          </div>
                          
                          <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${s.youtubePromo ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                            {s.youtubePromo ? '✓ Metadados Gerados' : '✗ Sem Metadados'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card title="👥 Usuários Cadastrados" color="green">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm font-sans border-collapse">
                  <thead>
                    <tr className="border-b-2 border-black bg-gray-50">
                      <th className="p-3 font-bold">Nome</th>
                      <th className="p-3 font-bold">WhatsApp / E-mail</th>
                      <th className="p-3 font-bold text-center">Plano</th>
                      <th className="p-3 font-bold text-center">Tipo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u, idx) => (
                      <tr key={idx} className="border-b border-gray-200 hover:bg-gray-50">
                        <td className="p-3 font-bold">{u.name}</td>
                        <td className="p-3 font-mono text-xs">{u.whatsapp}</td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded font-bold text-xs uppercase ${
                            u.plan === 'enterprise' ? 'bg-red-100 text-red-800' :
                            u.plan === 'premium' ? 'bg-indigo-100 text-indigo-800' : 'bg-gray-100 text-gray-800'
                          }`}>
                            {u.plan}
                          </span>
                        </td>
                        <td className="p-3 text-center text-xs font-bold">
                          {u.isSchoolUser ? '🏫 Escola' : '👤 Padrão'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          {/* Details / Admin Controls Column */}
          <div className="space-y-6">
            <Card title="🎓 Youtuber Pro: Fórmula CTR 8%+" color="purple">
              <div className="space-y-3 text-xs font-sans text-slate-800">
                <div className="bg-red-50 border-l-4 border-red-500 p-2.5 rounded">
                  <p className="font-bold text-red-800 text-xs">🚫 ERRO FATAL DETECTADO: Rostos Cobertos</p>
                  <p className="mt-1 leading-normal">
                    Você está <strong>100% coberto de razão!</strong> Cobrir os rostos ou expressões dos personagens com faixas/tarjas pesadas de texto é o erro mais comum e prejudicial para o CTR. Expressões faciais humanas (surpresa, medo, gargalhada, choque) são o maior imã de cliques do ser humano.
                  </p>
                </div>
                
                <div className="bg-green-50 border-l-4 border-green-500 p-2.5 rounded">
                  <p className="font-bold text-green-800 text-xs">📐 Regra Áurea dos 3 Terços</p>
                  <ul className="list-disc pl-4 mt-1 space-y-1 leading-normal">
                    <li><strong>Lado Direito:</strong> Expressões gigantes e limpas dos personagens (sem NENHUM texto por cima).</li>
                    <li><strong>Lado Esquerdo:</strong> Texto curto de 2 ou 3 palavras chocantes de fonte gigante (Ex: "FUGIU?!", "SÓ MEU!", "DEU RUIM!").</li>
                    <li><strong>Cores & Bordas:</strong> Use contornos escuros ao redor das letras em vez de caixas/tarjas sólidas que cubram a arte.</li>
                  </ul>
                </div>

                <div className="bg-indigo-50 border-l-4 border-indigo-500 p-2.5 rounded">
                  <p className="font-bold text-indigo-800 text-xs">🚀 Estilo YouTube Viral Ativado</p>
                  <p className="mt-1 leading-normal">
                    Seu estilo de roteiro <strong>"YouTube Viral"</strong> está integrado! Ele gera roteiros com ganchos matadores nos primeiros 10 segundos, frases super curtas para legenda dinâmica, quebras de padrão e efeitos sonoros [SFX] na narração!
                  </p>
                </div>
              </div>
            </Card>

            <Card title="⚡ Estúdio de Divulgação & Animação" color="pink">
              {!selectedStory ? (
                <div className="text-center py-16 text-gray-500">
                  <span className="text-5xl block mb-3">👉</span>
                  <p className="font-comic font-bold">Selecione uma história na lista para começar.</p>
                </div>
              ) : (
                <div className="space-y-4 text-left">
                  {/* Top Info Header */}
                  <div className="border-b border-black/10 pb-3">
                    <h3 className="font-comic font-bold text-xl text-cartoon-pink leading-tight">{selectedStory.title}</h3>
                    <p className="text-xs text-gray-500 mt-1">ID da História: <code className="font-mono bg-gray-100 p-0.5 rounded">{selectedStory.id}</code></p>
                    <div className="mt-2.5">
                      <Link to={`/story/${selectedStory.id}`}>
                        <Button variant="secondary" size="sm" className="w-full">📖 Abrir no Leitor de Histórias</Button>
                      </Link>
                    </div>
                  </div>

                  {/* Elegant Tab Switcher */}
                  <div className="flex border-2 border-black rounded-xl overflow-hidden shadow-sm">
                    <button
                      onClick={() => setActiveTab('promo')}
                      className={`flex-1 py-2 text-[10px] font-bold font-comic transition-all ${
                        activeTab === 'promo'
                          ? 'bg-cartoon-pink text-white border-r-2 border-black'
                          : 'bg-white text-gray-700 border-r-2 border-black hover:bg-gray-50'
                      }`}
                    >
                      📢 Mkt & SEO
                    </button>
                    <button
                      onClick={() => setActiveTab('animatediff')}
                      className={`flex-1 py-2 text-[10px] font-bold font-comic transition-all ${
                        activeTab === 'animatediff'
                          ? 'bg-cartoon-purple text-white border-r-2 border-black'
                          : 'bg-white text-gray-700 border-r-2 border-black hover:bg-gray-50'
                      }`}
                    >
                      🎬 AnimateDiff
                    </button>
                    <button
                      onClick={() => setActiveTab('strategy')}
                      className={`flex-1 py-2 text-[10px] font-bold font-comic transition-all ${
                        activeTab === 'strategy'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      📊 Estratégia YT
                    </button>
                  </div>

                  {/* TAB 1: MARKETING & SEO */}
                  {activeTab === 'promo' && (
                    <div className="space-y-5">
                      {!selectedStory.youtubePromo ? (
                        <div className="text-center py-8 bg-gray-50 border-2 border-dashed border-gray-300 rounded-2xl">
                          <p className="text-sm text-gray-700 font-bold mb-4">Esta história não tem metadados de marketing gerados ainda.</p>
                          <Button
                            variant="primary"
                            onClick={() => handleGeneratePromo(selectedStory)}
                            loading={generatingPromo}
                            disabled={generatingPromo}
                            className="w-full"
                          >
                            ⚡ Gerar Metadados do YouTube
                          </Button>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          
                          {/* Titles Sugeridos */}
                          <div className="bg-slate-900 text-white p-4 rounded-xl border-3 border-black shadow-cartoon">
                            <h4 className="font-comic font-bold text-yellow-400 mb-2">🎯 Títulos de Alto Impacto (CTR)</h4>
                            <div className="space-y-2">
                              {selectedStory.youtubePromo.titles.map((titleText, idx) => (
                                <div key={idx} className="flex items-center justify-between bg-slate-800 p-2 rounded text-xs gap-2 border border-slate-700">
                                  <span className="font-bold leading-normal">{titleText}</span>
                                  <button
                                    onClick={() => handleCopyToClipboard(titleText, `title-${idx}`)}
                                    className="bg-red-500 hover:bg-red-600 text-white font-bold px-2 py-1 rounded text-[10px]"
                                  >
                                    {copiedField === `title-${idx}` ? 'Copiado!' : 'Copiar'}
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Descrição SEO */}
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="block font-bold text-xs">📝 Descrição Otimizada (SEO):</label>
                              <button
                                onClick={() => handleCopyToClipboard(selectedStory.youtubePromo!.description, 'desc')}
                                className="text-xs text-blue-600 font-bold hover:underline"
                              >
                                {copiedField === 'desc' ? 'Copiado!' : 'Copiar tudo'}
                              </button>
                            </div>
                            <textarea
                              readOnly
                              value={selectedStory.youtubePromo.description}
                              className="w-full h-24 p-2 border-2 border-black rounded-lg font-sans text-xs bg-gray-50 outline-none resize-none leading-relaxed"
                            />
                          </div>

                          {/* Tags */}
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="block font-bold text-xs">🏷️ Palavras-Chave (Tags):</label>
                              <button
                                onClick={() => handleCopyToClipboard(selectedStory.youtubePromo!.tags.join(', '), 'tags')}
                                className="text-xs text-blue-600 font-bold hover:underline"
                              >
                                {copiedField === 'tags' ? 'Copiado!' : 'Copiar tags'}
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1 bg-gray-50 border-2 border-black p-2 rounded-lg max-h-24 overflow-y-auto">
                              {selectedStory.youtubePromo.tags.map((tag, idx) => (
                                <span key={idx} className="bg-gray-200 text-black border border-black/10 text-[10px] px-2 py-0.5 rounded font-mono">
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* Video Aspect Ratio Selector */}
                          <div className="border-t border-black/10 pt-4">
                            <h4 className="font-comic font-bold text-md mb-1">📹 Formato de Vídeo Viral</h4>
                            <p className="text-[10px] text-gray-500 mb-3">Selecione o formato para as renderizações automáticas na nuvem ou locais:</p>
                            <div className="flex gap-2">
                              <button
                                onClick={async () => {
                                  const updatedStory = { ...selectedStory, videoAspectRatio: '16:9' };
                                  setSelectedStory(updatedStory);
                                  setStories(prev => prev.map(s => s.id === selectedStory.id ? updatedStory : s));
                                  await dbService.updateStory(selectedStory.userId || user!.id, updatedStory);
                                }}
                                className={`flex-1 py-1.5 rounded-lg font-bold text-xs border-2 transition-all ${
                                  (selectedStory.videoAspectRatio || '16:9') === '16:9'
                                    ? 'bg-indigo-600 border-indigo-400 text-white shadow-cartoon font-black'
                                    : 'bg-transparent border-gray-300 text-gray-500 hover:text-black hover:border-black'
                                }`}
                              >
                                📺 Horizontal (16:9 - YouTube)
                              </button>
                              <button
                                onClick={async () => {
                                  const updatedStory = { ...selectedStory, videoAspectRatio: '9:16' };
                                  setSelectedStory(updatedStory);
                                  setStories(prev => prev.map(s => s.id === selectedStory.id ? updatedStory : s));
                                  await dbService.updateStory(selectedStory.userId || user!.id, updatedStory);
                                }}
                                className={`flex-1 py-1.5 rounded-lg font-bold text-xs border-2 transition-all ${
                                  selectedStory.videoAspectRatio === '9:16'
                                    ? 'bg-indigo-600 border-indigo-400 text-white shadow-cartoon font-black'
                                    : 'bg-transparent border-gray-300 text-gray-500 hover:text-black hover:border-black'
                                }`}
                              >
                                📱 Vertical (9:16 - Reels)
                              </button>
                            </div>
                          </div>

                          {/* Thumbnail section */}
                          <div className="border-t border-black/10 pt-4">
                            <h4 className="font-comic font-bold text-md mb-2">🖼️ Capa / Thumbnail do YouTube</h4>
                            <div className="bg-yellow-50 border-2 border-yellow-300 p-3 rounded-lg text-xs text-yellow-800 mb-3 leading-relaxed">
                              <p className="font-bold mb-1">💡 Ideia de Layout sugerida:</p>
                              <p className="italic mb-2">"{selectedStory.youtubePromo.thumbnailIdea}"</p>
                              <p className="text-[10px] text-yellow-700 border-t border-yellow-200 pt-1.5 mt-1.5">
                                📐 Para aplicar a **Regra dos 3 Terços (texto gigante à esquerda, rosto à direita)** e o design **Sem Tarjas Coloridas**, utilize o editor interativo oficial na página da história.
                              </p>
                            </div>

                            <Button
                              onClick={() => navigate(`/story/${selectedStory.id}`)}
                              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs"
                            >
                              🎨 Abrir Editor de Capas Oficial (Leitor de História)
                            </Button>
                          </div>

                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 2: ANIMATEDIFF STUDIO (GPU CLOUD READY) */}
                  {activeTab === 'animatediff' && (
                    <div className="space-y-4">
                      <div className="bg-gradient-to-r from-purple-900 to-indigo-950 border-3 border-black text-white p-3 rounded-xl text-xs leading-normal font-sans shadow-md">
                        <span className="font-bold block text-yellow-300 text-xs mb-1">💡 Planejador Pré-Produção Cloud GPU</span>
                        Prepare e simule a estrutura do vídeo (Prompt Travel + LoRAs) aqui de graça com Gemini. Quando alugar sua GPU (RunPod, Vast.ai ou Colab), basta copiar as configurações prontas com 1 clique!
                      </div>

                      {/* Dropdown 1: Model Checkpoint */}
                      <div className="space-y-1">
                        <label className="block text-xs font-bold text-gray-700">🎯 Modelo de Base Stable Diffusion (SD 1.5):</label>
                        <select
                          value={model}
                          onChange={(e) => {
                            setModel(e.target.value);
                            handleSaveAnimateDiffConfig();
                          }}
                          className="w-full p-2 text-xs border-2 border-black rounded-lg bg-white outline-none font-sans font-bold"
                        >
                          <option value="hello_young_v10.safetensors">🧸 Hello Young v1.0 (Estilo Pixar Disney Animado)</option>
                          <option value="cyberrealistic_v33.safetensors">⭐ CyberRealistic v3.3 (CGI Realista / Super Detalhes)</option>
                          <option value="dreamshaperXL_v10.safetensors">🚀 DreamShaper XL (Vídeos em Alta Resolução 1024x1024)</option>
                        </select>
                      </div>

                      {/* Dropdown 2: Motion Module */}
                      <div className="space-y-1">
                        <label className="block text-xs font-bold text-gray-700">🌀 Módulo de Movimento (Motion Module):</label>
                        <select
                          value={motionModule}
                          onChange={(e) => {
                            setMotionModule(e.target.value);
                            handleSaveAnimateDiffConfig();
                          }}
                          className="w-full p-2 text-xs border-2 border-black rounded-lg bg-white outline-none font-sans font-bold"
                        >
                          <option value="mm_sd15_v3.safetensors">mm_sd15_v3.safetensors (Movimentos fluidos de Câmera)</option>
                          <option value="mm_sd_v15_v2.ckpt">mm_sd_v15_v2.ckpt (Versão 2 Clássica - Muito Estável)</option>
                          <option value="mm_sdxl_v10_beta.safetensors">mm_sdxl_v10_beta.safetensors (Necessário para Modelos SDXL)</option>
                        </select>
                      </div>

                      {/* Grid: Frames & FPS */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="block text-xs font-bold text-gray-700">🎞️ Frames ({totalFrames}):</label>
                          <input
                            type="range"
                            min="16"
                            max="96"
                            step="8"
                            value={totalFrames}
                            onChange={(e) => {
                              setTotalFrames(Number(e.target.value));
                              handleSaveAnimateDiffConfig();
                            }}
                            className="w-full accent-cartoon-purple cursor-pointer"
                          />
                          <span className="block text-[10px] text-gray-500 font-bold">
                            {totalFrames === 16 ? "16 frames (Rápido)" : totalFrames === 32 ? "32 frames (Padrão)" : `${totalFrames} frames`}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-bold text-gray-700">⚡ FPS (Velocidade):</label>
                          <select
                            value={fps}
                            onChange={(e) => {
                              setFps(Number(e.target.value));
                              handleSaveAnimateDiffConfig();
                            }}
                            className="w-full p-1.5 text-xs border-2 border-black rounded-lg bg-white outline-none font-sans font-bold"
                          >
                            <option value="4">4 FPS (Câmera Lenta)</option>
                            <option value="8">8 FPS (Padrão Recomendado)</option>
                            <option value="12">12 FPS (Interpolação Ativa)</option>
                            <option value="24">24 FPS (Cinemático Rápido)</option>
                          </select>
                          <span className="block text-[10px] text-indigo-600 font-bold">
                            Duração: {(totalFrames / fps).toFixed(1)} segundos
                          </span>
                        </div>
                      </div>

                      {/* Loop close & ControlNet */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="block text-xs font-bold text-gray-700">🔄 Loop Infinito (Close Loop):</label>
                          <select
                            value={closeLoop}
                            onChange={(e) => {
                              setCloseLoop(e.target.value);
                              handleSaveAnimateDiffConfig();
                            }}
                            className="w-full p-1.5 text-xs border-2 border-black rounded-lg bg-white outline-none font-sans font-bold"
                          >
                            <option value="A">A (Extrema Transição Suave)</option>
                            <option value="R-P">R-P (Reduce Prompt Travel)</option>
                            <option value="N">N (Desativado - Linear)</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-bold text-gray-700">🖐️ ControlNet (Cópia Pose):</label>
                          <select
                            value={controlNetPreprocessor}
                            onChange={(e) => {
                              setControlNetPreprocessor(e.target.value);
                              handleSaveAnimateDiffConfig();
                            }}
                            className="w-full p-1.5 text-xs border-2 border-black rounded-lg bg-white outline-none font-sans font-bold"
                          >
                            <option value="dw_openpose_full">dw_openpose (Rastreador de Esqueleto)</option>
                            <option value="Canny">Canny Edge (Rastreador de Traço)</option>
                            <option value="Softedge_HED">Softedge HED (Cores e Bordas)</option>
                            <option value="None">None (Gerar do Zero)</option>
                          </select>
                        </div>
                      </div>

                      {/* Camera Motion LoRA */}
                      <div className="grid grid-cols-2 gap-3 border-t border-black/5 pt-3">
                        <div className="space-y-1">
                          <label className="block text-xs font-bold text-gray-700">🎥 Movimento de Câmera (LoRA):</label>
                          <select
                            value={motionLora}
                            onChange={(e) => {
                              setMotionLora(e.target.value);
                              handleSaveAnimateDiffConfig();
                            }}
                            className="w-full p-1.5 text-xs border-2 border-black rounded-lg bg-white outline-none font-sans font-bold"
                          >
                            <option value="v2_lora_ZoomOut">v2_lora_ZoomOut (Afastamento)</option>
                            <option value="v2_lora_ZoomIn">v2_lora_ZoomIn (Aproximação)</option>
                            <option value="v2_lora_PanLeft">v2_lora_PanLeft (Panorâmica Esquerda)</option>
                            <option value="v2_lora_PanRight">v2_lora_PanRight (Panorâmica Direita)</option>
                            <option value="v2_lora_TiltUp">v2_lora_TiltUp (Inclinar para Cima)</option>
                            <option value="None">None (Sem Câmera Ativa)</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-bold text-gray-700">⚖️ Peso LoRA: {motionLoraWeight}</label>
                          <input
                            type="range"
                            min="0.2"
                            max="1.0"
                            step="0.05"
                            value={motionLoraWeight}
                            onChange={(e) => {
                              setMotionLoraWeight(Number(e.target.value));
                              handleSaveAnimateDiffConfig();
                            }}
                            disabled={motionLora === 'None'}
                            className="w-full accent-cartoon-purple cursor-pointer"
                          />
                          {motionLoraWeight > 0.8 && (
                            <span className="block text-[9px] text-red-500 font-bold leading-none">⚠️ Risco de marcas d'água</span>
                          )}
                        </div>
                      </div>

                      {/* Plan Button */}
                      <Button
                        onClick={handleGenerateAnimateDiffScript}
                        loading={generatingScript}
                        disabled={generatingScript}
                        className="w-full py-2 bg-cartoon-purple text-white font-bold text-xs"
                      >
                        {generatingScript ? 'Gemini analisando história...' : '⚡ Planejar Roteiro de Vídeo com Gemini (Prompt Travel)'}
                      </Button>

                      {/* GENERATED SCRIPT DETAILS */}
                      {generatedScript && (
                        <div className="space-y-4 border-t-2 border-dashed border-cartoon-purple/20 pt-4 text-xs">
                          
                          {/* Render Estimates Box */}
                          <div className="bg-yellow-50 border-2 border-yellow-400 p-2.5 rounded-lg leading-normal font-sans text-[11px] text-yellow-900">
                            <span className="font-bold text-xs block text-yellow-800">📊 Estimativa de Render de GPU:</span>
                            <p className="mt-1">{generatedScript.renderEstimate}</p>
                            <span className="font-bold text-[10px] text-indigo-700 block mt-1.5">💡 Câmera Recomendada pela IA: <span className="underline">{generatedScript.suggestedLora}</span></span>
                          </div>

                          {/* Prompt Prefix */}
                          <div>
                            <span className="font-bold block text-gray-700 mb-0.5">🎨 Prompt Estilo Base (Prefix):</span>
                            <textarea
                              readOnly
                              value={generatedScript.promptPrefix}
                              className="w-full h-12 p-1.5 border border-black rounded bg-gray-50 font-mono text-[10px] outline-none"
                            />
                          </div>

                          {/* Interpolated Keyframes list */}
                          <div className="space-y-1.5 bg-slate-900 text-white p-3 rounded-lg border-2 border-black">
                            <span className="font-comic font-bold text-yellow-400 block text-xs">🗺️ Roteiro Interpolado (Prompt Travel Script):</span>
                            <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                              {generatedScript.keyframes.map((kf: any, i: number) => (
                                <div key={i} className="flex gap-2 bg-slate-800 p-1.5 rounded border border-slate-700 text-[10px]">
                                  <span className="font-mono font-bold text-cyan-300 whitespace-nowrap">Frame {kf.frame}:</span>
                                  <span className="font-sans leading-tight text-gray-200">{kf.prompt}</span>
                                </div>
                              ))}
                            </div>
                            <span className="font-bold block text-gray-400 text-[9px]">
                              🎬 Prompt Suffix: {generatedScript.promptSuffix}
                            </span>
                          </div>

                          {/* Copy code sections */}
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              onClick={() => handleCopyToClipboard(getPromptTravelText(), 'travel-txt')}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold p-2 rounded border border-black text-[10px] flex items-center justify-center gap-1.5"
                            >
                              📋 {copiedField === 'travel-txt' ? 'Copiado!' : 'Copiar Texto Travel'}
                            </button>
                            <button
                              onClick={() => handleCopyToClipboard(getAPIRequestPayload(), 'api-json')}
                              className="bg-teal-600 hover:bg-teal-700 text-white font-bold p-2 rounded border border-black text-[10px] flex items-center justify-center gap-1.5"
                            >
                              ⚙️ {copiedField === 'api-json' ? 'Copiado!' : 'Copiar JSON da API'}
                            </button>
                          </div>

                          {/* Storyboard simulation preview */}
                          <div className="border-t border-black/10 pt-4 space-y-2.5">
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-xs text-gray-800">🖼️ Simular Storyboard de Vídeo</span>
                              <button
                                onClick={handleGenerateStoryboard}
                                disabled={generatingStoryboard}
                                className="bg-green-500 hover:bg-green-600 text-white font-bold px-2 py-1 rounded text-[10px] border border-black"
                              >
                                {generatingStoryboard ? 'Gerando...' : '🎨 Gerar Preview com Flux'}
                              </button>
                            </div>

                            {storyboardImages.length > 0 ? (
                              <div className="grid grid-cols-2 gap-2">
                                {storyboardImages.map((url, index) => {
                                  const frameNum = generatedScript.keyframes[index]?.frame ?? index * 8;
                                  return (
                                    <div key={index} className="bg-white p-1 rounded border border-black shadow-sm text-center">
                                      <img
                                        src={url}
                                        alt={`Storyboard Frame ${frameNum}`}
                                        className="w-full h-24 object-cover rounded border border-black/10 mb-1"
                                        referrerPolicy="no-referrer"
                                      />
                                      <span className="font-mono text-[9px] font-bold text-indigo-600 bg-indigo-50 px-1 py-0.5 rounded">Frame {frameNum}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="text-center py-4 bg-gray-50 rounded-lg border border-dashed border-gray-300 text-gray-500 text-[10px]">
                                Clique em "Gerar Preview" para ver uma simulação visual de 4 quadros da sua animação renderizados em tempo real pelo motor Flux!
                              </div>
                            )}
                          </div>

                        </div>
                      )}

                    </div>
                  )}

                  {/* TAB 3: YOUTUBE STRATEGY ENGINE */}
                  {activeTab === 'strategy' && (
                    <div className="space-y-5 text-xs font-sans">
                      
                      {/* Header */}
                      <div className="bg-indigo-600 text-white p-4 rounded-xl border-3 border-black shadow-cartoon">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-2xl">🚀</span>
                          <h4 className="font-comic font-bold text-lg text-yellow-300">Cineasta Kids: Plano de Voo</h4>
                        </div>
                        <p className="text-[11px] leading-relaxed opacity-95">
                          O YouTube adorou o Cineasta Kids! Tivemos <strong>49.000 impressões</strong> em apenas 11 dias. Isso significa que o algoritmo quer nos recomendar, mas precisamos consertar os gargalos de <strong>CTR (cliques)</strong> e <strong>Retenção (tempo assistido)</strong> para explodir em inscritos!
                        </p>
                      </div>

                      {/* Diagnostic Stats Grid */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-2.5 shadow-sm text-center">
                          <span className="text-[10px] uppercase tracking-wide text-amber-800 font-bold">🎯 CTR Esperado</span>
                          <div className="text-2xl font-black text-amber-600 my-0.5">8% +</div>
                          <span className="text-[9px] font-bold text-red-600 leading-tight block">⚠️ Otimize Capa & Título para atingir a meta!</span>
                        </div>
                        
                        <div className="bg-red-50 border-2 border-red-300 rounded-xl p-2.5 shadow-sm text-center">
                          <span className="text-[10px] uppercase tracking-wide text-red-800 font-bold">⏱️ Retenção Desejada</span>
                          <div className="text-2xl font-black text-red-600 my-0.5">&gt; 1:30m</div>
                          <span className="text-[9px] font-bold text-red-600 leading-tight block">⚠️ Adicione ganchos de 10s e SFX dinâmicos!</span>
                        </div>
                      </div>

                      {/* Action Plan Folders */}
                      <div className="space-y-3">
                        <div className="bg-white border-2 border-black rounded-xl p-3 shadow-sm hover:shadow-cartoon transition-all">
                          <h5 className="font-comic font-bold text-xs text-indigo-700 flex items-center gap-1.5 mb-1.5">
                            <span>🖼|</span> A. Otimização para CTR (Mais Cliques)
                          </h5>
                          <ul className="list-disc pl-4 text-[10px] text-gray-700 space-y-1 leading-normal">
                            <li><strong>Receita de Sucesso em Títulos:</strong> Sempre use <code>[Personagem] + [Ação/Característica] + [Impacto Emocional/Curiosidade]</code>.</li>
                            <li><strong>Regra Áurea das Thumbnails:</strong> Personagem gigante no lado direito com expressões faciais exageradas (choque, riso, susto).</li>
                            <li><strong>🚫 Proibido Textos por Cima de Rostos:</strong> Mantenha os olhos e bocas dos personagens limpos e em alta evidência.</li>
                            <li><strong>Texto de Impacto:</strong> Máximo de 3-5 palavras gigantes no lado esquerdo, sem tarja preta.</li>
                          </ul>
                        </div>

                        <div className="bg-white border-2 border-black rounded-xl p-3 shadow-sm hover:shadow-cartoon transition-all">
                          <h5 className="font-comic font-bold text-xs text-cartoon-purple flex items-center gap-1.5 mb-1.5">
                            <span>🎬</span> B. Otimização para Retenção (Engajamento)
                          </h5>
                          <ul className="list-disc pl-4 text-[10px] text-gray-700 space-y-1 leading-normal">
                            <li><strong>Gancho de 10 Segundos:</strong> Comece o vídeo no meio de um conflito, ação rápida ou pergunta, nunca com introduções estáticas!</li>
                            <li><strong>Efeitos Sonoros [SFX]:</strong> Sincronize efeitos sonoros engraçados a cada alteração de cena ou movimento dos personagens.</li>
                            <li><strong>Legendas Dinâmicas Animadas:</strong> Sem blocos de texto estáticos gigantescos. Use palavras-chave piscando na tela em sincronia com a narração.</li>
                            <li><strong>Ritmo Acelerado:</strong> Varie zoom, ângulos ou o movimento dos personagens a cada 3-5 segundos para prender a atenção infantil.</li>
                          </ul>
                        </div>

                        <div className="bg-white border-2 border-black rounded-xl p-3 shadow-sm hover:shadow-cartoon transition-all">
                          <h5 className="font-comic font-bold text-xs text-emerald-600 flex items-center gap-1.5 mb-1.5">
                            <span>📱</span> C. Crescimento de Canal (Segredos do Suporte)
                          </h5>
                          <ul className="list-disc pl-4 text-[10px] text-gray-700 space-y-1 leading-normal">
                            <li><strong>Shorts como "Iscas":</strong> Publique cortes de 15s a 30s com os picos de humor dos vídeos e direcione a audiência para o vídeo completo.</li>
                            <li><strong>Legendas Internacionais:</strong> Conteúdo infantil é universal. Adicione legendas em inglês e espanhol nas configurações do YouTube.</li>
                            <li><strong>Engajamento de Pais (25-44 anos):</strong> Use a Aba Comunidade para fazer enquetes e postar bastidores (eles representam 64% dos seus espectadores).</li>
                            <li><strong>Made for Kids (COPPA):</strong> Marque sempre corretamente para que os vídeos apareçam no YouTube Kids e contas supervisionadas.</li>
                          </ul>
                        </div>
                      </div>

                      {/* Interactive Publishing Checklist */}
                      <div className="bg-yellow-50 border-3 border-black p-3.5 rounded-2xl shadow-cartoon">
                        <div className="flex items-center gap-1.5 mb-3">
                          <span className="text-xl">✅</span>
                          <h5 className="font-comic font-bold text-sm text-yellow-800">Checklist do Upload Perfeito</h5>
                        </div>
                        
                        <div className="space-y-2.5">
                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input 
                              type="checkbox"
                              checked={checklist.madeForKids}
                              onChange={(e) => setChecklist({ ...checklist, madeForKids: e.target.checked })}
                              className="mt-0.5 rounded border-2 border-black text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                            <span className={`text-[11px] leading-tight font-sans ${checklist.madeForKids ? 'line-through text-gray-400' : 'text-gray-800 font-semibold'}`}>
                              Configurei o upload do vídeo como <strong>"Conteúdo para Crianças (Made for Kids)"</strong>.
                            </span>
                          </label>

                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input 
                              type="checkbox"
                              checked={checklist.ctrThumbnail}
                              onChange={(e) => setChecklist({ ...checklist, ctrThumbnail: e.target.checked })}
                              className="mt-0.5 rounded border-2 border-black text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                            <span className={`text-[11px] leading-tight font-sans ${checklist.ctrThumbnail ? 'line-through text-gray-400' : 'text-gray-800 font-semibold'}`}>
                              Verifiquei se o texto da Capa <strong>NÃO está por cima dos rostos ou olhos</strong> dos personagens.
                            </span>
                          </label>

                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input 
                              type="checkbox"
                              checked={checklist.hookSeconds}
                              onChange={(e) => setChecklist({ ...checklist, hookSeconds: e.target.checked })}
                              className="mt-0.5 rounded border-2 border-black text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                            <span className={`text-[11px] leading-tight font-sans ${checklist.hookSeconds ? 'line-through text-gray-400' : 'text-gray-800 font-semibold'}`}>
                              Garanti que os <strong>primeiros 10 segundos</strong> começam direto com ação acelerada ou curiosidade extrema.
                            </span>
                          </label>

                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input 
                              type="checkbox"
                              checked={checklist.sfxSync}
                              onChange={(e) => setChecklist({ ...checklist, sfxSync: e.target.checked })}
                              className="mt-0.5 rounded border-2 border-black text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                            <span className={`text-[11px] leading-tight font-sans ${checklist.sfxSync ? 'line-through text-gray-400' : 'text-gray-800 font-semibold'}`}>
                              Sincronizei <strong>efeitos sonoros engraçados [SFX]</strong> recomendados em cada mudança de cena.
                            </span>
                          </label>

                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input 
                              type="checkbox"
                              checked={checklist.dynamicSubs}
                              onChange={(e) => setChecklist({ ...checklist, dynamicSubs: e.target.checked })}
                              className="mt-0.5 rounded border-2 border-black text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                            <span className={`text-[11px] leading-tight font-sans ${checklist.dynamicSubs ? 'line-through text-gray-400' : 'text-gray-800 font-semibold'}`}>
                              Utilizei legendas ativas/animadas no vídeo em vez de blocos de textos monótonos.
                            </span>
                          </label>

                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input 
                              type="checkbox"
                              checked={checklist.shortsBait}
                              onChange={(e) => setChecklist({ ...checklist, shortsBait: e.target.checked })}
                              className="mt-0.5 rounded border-2 border-black text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                            <span className={`text-[11px] leading-tight font-sans ${checklist.shortsBait ? 'line-through text-gray-400' : 'text-gray-800 font-semibold'}`}>
                              Programei ou publiquei um <strong>Shorts como isca</strong> linkando para o vídeo longo oficial.
                            </span>
                          </label>

                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input 
                              type="checkbox"
                              checked={checklist.communityPost}
                              onChange={(e) => setChecklist({ ...checklist, communityPost: e.target.checked })}
                              className="mt-0.5 rounded border-2 border-black text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                            <span className={`text-[11px] leading-tight font-sans ${checklist.communityPost ? 'line-through text-gray-400' : 'text-gray-800 font-semibold'}`}>
                              Enviei uma enquete/postagem interativa para os pais na <strong>Aba Comunidade</strong>.
                            </span>
                          </label>
                        </div>

                        {/* Interactive checklist score feedback */}
                        <div className="mt-4 pt-3 border-t border-black/10 flex justify-between items-center text-[10px] font-bold text-yellow-900">
                          <span>Progresso do Vídeo:</span>
                          <span className="bg-yellow-200 px-2 py-0.5 rounded-full border border-black/20 font-mono">
                            {Object.values(checklist).filter(Boolean).length} / {Object.keys(checklist).length} Concluído
                          </span>
                        </div>
                      </div>

                    </div>
                  )}

                </div>
              )}
            </Card>
          </div>

        </div>
      )}

    </div>
  );
};

export default Admin;

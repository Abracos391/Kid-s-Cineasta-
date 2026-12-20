import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import {
  Avatar,
  CharacterDirection,
  CharacterRole,
  NarrativeFormat,
  StoryDirectionConfig,
  StoryGenre,
} from '../types';
import { generateCinematicStory } from '../services/geminiService';
import {
  AGE_OPTIONS,
  CHARACTER_VOICES,
  GENRE_OPTIONS,
  GOAL_PRESETS,
  NARRATIVE_FORMAT_OPTIONS,
  ROLE_EMOJI_MAP,
  ROLE_LABEL_MAP,
  ROLE_OPTIONS,
  assignDistinctVoices,
  ensureValidProtagonist,
  suggestCharacterRoles,
} from '../services/storyDirectionConfig';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/authService';
import { dbService } from '../services/dbService';

const WIZARD_STEPS = [
  { id: 1, title: 'Elenco', emoji: '🎭' },
  { id: 2, title: 'Direção', emoji: '🎬' },
  { id: 3, title: 'Orientação', emoji: '🧭' },
  { id: 4, title: 'Narrativa', emoji: '💬' },
  { id: 5, title: 'Produzir', emoji: '🚀' },
];

const StoryWizard: React.FC = () => {
  const navigate = useNavigate();
  const { i18n } = useTranslation();
  const { user, refreshUser } = useAuth();
  const isAdmin =
    user &&
    (user.whatsapp === 'cineastakids.acao@gmail.com' ||
      user.whatsapp === 'admin' ||
      user.whatsapp?.includes('olivalexcelso') ||
      user.name?.toLowerCase().includes('admin') ||
      user.plan === 'enterprise');

  const [avatars, setAvatars] = useState<Avatar[]>([]);
  const [selectedAvatarIds, setSelectedAvatarIds] = useState<string[]>([]);
  const [characterDirections, setCharacterDirections] = useState<CharacterDirection[]>([]);

  const [step, setStep] = useState<number>(1);
  const [ageRange, setAgeRange] = useState<string>('4-5');
  const [selectedGoal, setSelectedGoal] = useState<string>(GOAL_PRESETS[0].label);
  const [customGoal, setCustomGoal] = useState<string>('');
  const [selectedGenre, setSelectedGenre] = useState<StoryGenre>('adventure');
  const [narrativeFormat, setNarrativeFormat] = useState<NarrativeFormat>('dialogue');
  const [narratorVoice, setNarratorVoice] = useState<string>('Orus');
  const [theme, setTheme] = useState<string>('');
  const [selectedAspectRatio, setSelectedAspectRatio] = useState<'16:9' | '9:16'>('16:9');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [canCreate, setCanCreate] = useState(true);

  useEffect(() => {
    const loadAvatars = async () => {
      if (!user) return;
      try {
        const userAvatars = await dbService.getUserAvatars(user.id);
        setAvatars(userAvatars);

        const check = authService.canCreateStory(user);
        setCanCreate(check.allowed);
        if (!check.allowed) {
          setErrorMsg(check.reason || 'Limite de histórias atingido.');
        }
      } catch (e) {
        console.error('Erro ao carregar avatares:', e);
      }
    };
    loadAvatars();
    const onFocus = () => loadAvatars();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [user]);

  const selectedAvatars = useMemo(
    () =>
      selectedAvatarIds
        .map((id) => avatars.find((a) => a.id === id))
        .filter((a): a is Avatar => Boolean(a)),
    [selectedAvatarIds, avatars]
  );

  // Keep characterDirections synced whenever selectedAvatars changes
  useEffect(() => {
    if (selectedAvatars.length === 0) {
      setCharacterDirections([]);
      return;
    }
    setCharacterDirections((prev) => {
      const filtered = prev.filter((d) => selectedAvatarIds.includes(d.avatarId));
      const voiced = assignDistinctVoices(selectedAvatars, filtered, narratorVoice);
      return ensureValidProtagonist(voiced);
    });
  }, [selectedAvatarIds, selectedAvatars.length, narratorVoice]);

  const toggleAvatar = (id: string) => {
    setErrorMsg('');
    setSelectedAvatarIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((aid) => aid !== id);
      }
      if (prev.length >= 5) {
        setErrorMsg('Escolha até 5 personagens para manter a história clara e divertida!');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleRoleChange = (avatarId: string, newRole: CharacterRole) => {
    setCharacterDirections((prev) => {
      const updated = prev.map((dir) => {
        if (dir.avatarId === avatarId) {
          return { ...dir, role: newRole };
        }
        // Only one clear protagonist at a time; previous protagonist becomes coprotagonist
        if (newRole === 'protagonist' && dir.role === 'protagonist') {
          return { ...dir, role: 'coprotagonist' as CharacterRole };
        }
        return dir;
      });
      return ensureValidProtagonist(updated);
    });
  };

  const handleVoiceChange = (avatarId: string, newVoice: string) => {
    setCharacterDirections((prev) =>
      prev.map((dir) => (dir.avatarId === avatarId ? { ...dir, voiceName: newVoice } : dir))
    );
  };

  const handleSuggestRoles = () => {
    const suggested = suggestCharacterRoles(selectedAvatars, characterDirections);
    setCharacterDirections(ensureValidProtagonist(suggested));
  };

  const hasValidProtagonist =
    characterDirections.filter((d) => d.role === 'protagonist').length === 1;

  const canProceedFromStep = (current: number): boolean => {
    if (current === 1) return selectedAvatars.length >= 1;
    if (current === 2) return hasValidProtagonist && characterDirections.length === selectedAvatars.length;
    if (current === 3) return Boolean(ageRange && (customGoal.trim() || selectedGoal));
    if (current === 4) return Boolean(narrativeFormat);
    return true;
  };

  const goNext = () => {
    setErrorMsg('');
    if (!canProceedFromStep(step)) {
      if (step === 1) setErrorMsg('Selecione pelo menos 1 personagem para começar.');
      if (step === 2) setErrorMsg('Defina exatamente 1 Protagonista antes de continuar.');
      if (step === 3) setErrorMsg('Escolha a idade e o objetivo da história.');
      return;
    }
    setStep((s) => Math.min(5, s + 1));
  };

  const goBack = () => {
    setErrorMsg('');
    setStep((s) => Math.max(1, s - 1));
  };

  const handleGenerate = async () => {
    setErrorMsg('');
    if (!user) return;
    if (selectedAvatars.length === 0) {
      setErrorMsg('Selecione pelo menos um personagem.');
      setStep(1);
      return;
    }

    const check = authService.canCreateStory(user);
    if (!check.allowed) {
      setErrorMsg(`${check.reason} Acesse Planos para continuar criando.`);
      return;
    }

    const normalizedDirs = ensureValidProtagonist(
      assignDistinctVoices(selectedAvatars, characterDirections, narratorVoice)
    );

    const directionConfig: StoryDirectionConfig = {
      ageRange,
      goal: selectedGoal,
      customGoal: customGoal.trim() || undefined,
      genre: selectedGenre,
      narrativeFormat,
      characterDirections: normalizedDirs,
    };

    const effectiveTheme =
      theme.trim() || `${customGoal.trim() || selectedGoal} (${GENRE_OPTIONS.find((g) => g.value === selectedGenre)?.label || 'Aventura'})`;

    setLoading(true);
    try {
      const storyData = await generateCinematicStory(
        effectiveTheme,
        selectedAvatars,
        directionConfig,
        i18n.language,
        narratorVoice
      );

      const storyId = crypto.randomUUID();
      const protagonistDir = normalizedDirs.find((d) => d.role === 'protagonist') || normalizedDirs[0];

      const fullStory = {
        id: storyId,
        createdAt: Date.now(),
        characters: selectedAvatars,
        theme: effectiveTheme,
        isPremium: check.type === 'premium',
        isEducational: selectedGenre === 'educational',
        voiceName: protagonistDir?.voiceName || 'Kore',
        narratorVoiceName: narrativeFormat === 'dialogue' ? undefined : narratorVoice,
        videoAspectRatio: selectedAspectRatio,
        style: 'kids' as const,
        direction: directionConfig,
        ...storyData,
      };

      await authService.consumeStoryCredit(user.id, check.type || 'free');
      refreshUser();
      await dbService.saveStory(user.id, fullStory);

      setTimeout(() => {
        navigate(`/story/${storyId}`);
      }, 300);
    } catch (error: any) {
      console.error('Erro ao gerar história cinematográfica:', error);
      setErrorMsg(error?.message || 'Erro desconhecido ao criar história. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const activeFormatObj = NARRATIVE_FORMAT_OPTIONS.find((f) => f.value === narrativeFormat);
  const activeGenreObj = GENRE_OPTIONS.find((g) => g.value === selectedGenre);
  const activeAgeObj = AGE_OPTIONS.find((a) => a.value === ageRange);
  const effectiveGoalLabel = customGoal.trim() || selectedGoal;

  // Check if any two avatars share the same voice (warn softly, allow user override)
  const duplicateVoices = useMemo(() => {
    const counts = new Map<string, number>();
    characterDirections.forEach((d) => counts.set(d.voiceName, (counts.get(d.voiceName) || 0) + 1));
    return Array.from(counts.entries())
      .filter(([, c]) => c > 1)
      .map(([v]) => v);
  }, [characterDirections]);

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 pb-24">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
        <div className="text-center md:text-left">
          <h1 className="font-heading text-3xl md:text-5xl text-white text-stroke-black drop-shadow-md">
            Estúdio Cineasta Kids 🎬
          </h1>
          <p className="font-sans text-sm md:text-base font-bold text-cartoon-cream drop-shadow">
            Dirija o elenco, escolha as funções e crie uma história com vozes próprias.
          </p>
        </div>

        {isAdmin ? (
          <div className="bg-gradient-to-r from-yellow-400 via-amber-500 to-orange-500 text-black border-4 border-black px-4 py-2 rounded-2xl text-center shadow-cartoon font-bold shrink-0">
            <span className="text-base mr-1">👑</span> Estúdio Ilimitado
          </div>
        ) : user?.plan === 'free' ? (
          <div className="bg-white border-2 border-black px-4 py-2 rounded-xl text-sm font-bold shadow-doodle flex items-center gap-3">
            <div className="text-right">
              <span className="block text-[11px] text-gray-500">Completa</span>
              <span className="font-comic text-base text-green-600">
                {Math.max(0, 1 - (user.monthlyPremiumTrialUsed || 0))}/1
              </span>
            </div>
            <div className="w-px h-7 bg-gray-300" />
            <div className="text-right">
              <span className="block text-[11px] text-gray-500">Texto</span>
              <span className="font-comic text-base text-blue-600">
                {Math.max(0, 3 - (user.monthlyFreeUsed || 0))}/3
              </span>
            </div>
          </div>
        ) : null}
      </div>

      {/* Step Indicator */}
      <div className="mb-6 bg-white/95 border-4 border-black rounded-2xl p-2 md:p-3 shadow-cartoon">
        <div className="grid grid-cols-5 gap-1 md:gap-2">
          {WIZARD_STEPS.map((s) => {
            const isActive = step === s.id;
            const isDone = step > s.id;
            const clickable = s.id < step || canProceedFromStep(step);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (s.id <= step || (s.id === step + 1 && canProceedFromStep(step))) {
                    setStep(s.id);
                    setErrorMsg('');
                  }
                }}
                disabled={!clickable && s.id > step}
                className={`flex flex-col md:flex-row items-center justify-center gap-1 py-2 px-1 md:px-3 rounded-xl border-2 font-heading text-xs md:text-sm transition-all ${
                  isActive
                    ? 'bg-cartoon-yellow text-black border-black shadow-doodle scale-[1.03]'
                    : isDone
                    ? 'bg-cartoon-green/80 text-black border-black cursor-pointer hover:bg-cartoon-green'
                    : 'bg-gray-100 text-gray-500 border-gray-300'
                }`}
              >
                <span className="text-base md:text-lg leading-none">{isDone ? '✅' : s.emoji}</span>
                <span className="leading-tight truncate max-w-full">{s.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Error Banner */}
      {errorMsg && (
        <div className="mb-5 bg-white border-4 border-red-500 text-black p-4 rounded-2xl shadow-doodle text-center font-bold">
          <span className="text-red-600">{errorMsg}</span>
        </div>
      )}

      {/* Selected Cast Strip (Visible on Steps 2-4 so user always sees the cast) */}
      {step >= 2 && step <= 4 && selectedAvatars.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-2 bg-white/90 border-3 border-black rounded-2xl px-4 py-2.5 shadow-doodle">
          <span className="font-heading text-xs uppercase tracking-wider text-gray-600 mr-1">
            Elenco:
          </span>
          {selectedAvatars.map((av) => {
            const dir = characterDirections.find((d) => d.avatarId === av.id);
            return (
              <div
                key={av.id}
                className="flex items-center gap-2 bg-cartoon-cream border-2 border-black rounded-full pl-1 pr-3 py-0.5"
              >
                <img
                  src={av.imageUrl}
                  alt={av.name}
                  className="w-7 h-7 rounded-full object-cover border border-black"
                />
                <span className="font-heading text-xs text-black">{av.name}</span>
                {dir && (
                  <span className="text-[11px] font-bold text-cartoon-purple">
                    {ROLE_EMOJI_MAP[dir.role]} {ROLE_LABEL_MAP[dir.role]}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* STEP 1: MULTI-AVATAR SELECTION */}
      {step === 1 && (
        <Card title="1. Quem vai participar da história?" color="green">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <p className="font-sans text-sm md:text-base font-bold text-gray-800">
              Escolha 1 ou vários personagens. A aparência de cada um será preservada em todas as cenas.
            </p>
            <Button size="sm" variant="secondary" onClick={() => navigate('/avatars')}>
              + Novo Avatar
            </Button>
          </div>

          {selectedAvatars.length > 0 && (
            <div className="mb-5 p-3 bg-white rounded-2xl border-3 border-black">
              <div className="text-xs font-heading uppercase text-gray-600 mb-2">
                Selecionados ({selectedAvatars.length}/5) — toque no X para remover
              </div>
              <div className="flex flex-wrap gap-3">
                {selectedAvatars.map((av) => (
                  <div
                    key={av.id}
                    className="flex items-center gap-2 bg-cartoon-yellow/40 border-2 border-black rounded-xl pl-1.5 pr-2 py-1"
                  >
                    <img
                      src={av.imageUrl}
                      alt={av.name}
                      className="w-9 h-9 rounded-lg object-cover border-2 border-black"
                    />
                    <span className="font-heading text-sm text-black">{av.name}</span>
                    <button
                      type="button"
                      onClick={() => toggleAvatar(av.id)}
                      className="w-6 h-6 rounded-full bg-red-500 text-white font-bold text-xs border-2 border-black flex items-center justify-center hover:bg-red-600"
                      title={`Remover ${av.name}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {avatars.length === 0 ? (
            <div className="text-center py-12 bg-white/70 rounded-2xl border-3 border-black border-dashed">
              <p className="mb-4 font-heading text-xl text-gray-800">Opa! Seu elenco ainda está vazio.</p>
              <Button onClick={() => navigate('/avatars')} variant="secondary">
                Criar Primeiro Personagem
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {avatars.map((avatar) => {
                const isSelected = selectedAvatarIds.includes(avatar.id);
                const orderIdx = selectedAvatarIds.indexOf(avatar.id);
                return (
                  <button
                    key={avatar.id}
                    type="button"
                    onClick={() => toggleAvatar(avatar.id)}
                    className={`relative text-left rounded-2xl border-4 transition-all duration-150 overflow-hidden bg-white ${
                      isSelected
                        ? 'border-cartoon-pink shadow-cartoon scale-[1.03] ring-2 ring-cartoon-yellow'
                        : 'border-black hover:scale-[1.02] hover:border-gray-700'
                    }`}
                  >
                    {isSelected && (
                      <div className="absolute top-2 right-2 bg-cartoon-pink text-white font-heading text-xs px-2 py-0.5 rounded-full border-2 border-black z-10">
                        #{orderIdx + 1} ✓
                      </div>
                    )}
                    <img
                      src={avatar.imageUrl}
                      alt={avatar.name}
                      className="w-full h-32 sm:h-36 object-cover border-b-4 border-black"
                    />
                    <div className={`p-2.5 text-center ${isSelected ? 'bg-cartoon-pink text-white' : 'bg-white text-black'}`}>
                      <div className="font-heading text-sm truncate">{avatar.name}</div>
                      <div className={`text-[10px] truncate mt-0.5 ${isSelected ? 'text-white/90' : 'text-gray-500'}`}>
                        {avatar.description ? avatar.description.slice(0, 38) : 'Identidade salva'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* STEP 2: DIREÇÃO DA HISTÓRIA (ROLES & DISTINCT VOICES) */}
      {step === 2 && (
        <Card title="2. DIREÇÃO DA HISTÓRIA — Papel e Voz" color="purple">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <p className="font-sans text-sm md:text-base font-bold text-white/95">
              Defina a função narrativa e a voz fixa de cada personagem. Deve existir um Protagonista claro; antagonista é opcional.
            </p>
            <Button size="sm" variant="primary" onClick={handleSuggestRoles}>
              ✨ Sugerir Funções
            </Button>
          </div>

          {duplicateVoices.length > 0 && (
            <div className="mb-4 bg-yellow-100 text-black border-2 border-black rounded-xl p-3 text-xs font-bold">
              ⚠️ Dica de direção: mais de um personagem está usando a voz{' '}
              <strong>{duplicateVoices.join(', ')}</strong>. Recomendamos vozes diferentes para cada personagem ficar fácil de reconhecer.
            </div>
          )}

          <div className="space-y-4">
            {selectedAvatars.map((avatar) => {
              const dir = characterDirections.find((d) => d.avatarId === avatar.id);
              const currentRole: CharacterRole = dir?.role || 'ally';
              const currentVoice = dir?.voiceName || 'Kore';

              return (
                <div
                  key={avatar.id}
                  className="bg-white text-black border-4 border-black rounded-2xl p-4 shadow-doodle flex flex-col lg:flex-row gap-4"
                >
                  {/* Avatar Visual Identity Card */}
                  <div className="flex items-center gap-3 lg:w-56 shrink-0">
                    <img
                      src={avatar.imageUrl}
                      alt={avatar.name}
                      className="w-16 h-16 md:w-20 md:h-20 rounded-2xl border-3 border-black object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <h3 className="font-heading text-lg truncate">{avatar.name}</h3>
                      <span className="inline-block text-xs font-bold px-2 py-0.5 rounded-full bg-cartoon-yellow border border-black mt-0.5">
                        {ROLE_EMOJI_MAP[currentRole]} {ROLE_LABEL_MAP[currentRole]}
                      </span>
                      <div className="mt-2">
                        <label className="block text-[10px] font-bold uppercase text-gray-500">
                          Voz fixa na história
                        </label>
                        <select
                          value={currentVoice}
                          onChange={(e) => handleVoiceChange(avatar.id, e.target.value)}
                          className="w-full mt-0.5 p-1.5 rounded-lg border-2 border-black bg-cartoon-cream text-xs font-bold cursor-pointer"
                        >
                          {CHARACTER_VOICES.map((v) => (
                            <option key={v.value} value={v.value}>
                              {v.label} — {v.profile}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Role Buttons */}
                  <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {ROLE_OPTIONS.map((roleOpt) => {
                      const isSel = currentRole === roleOpt.value;
                      return (
                        <button
                          key={roleOpt.value}
                          type="button"
                          onClick={() => handleRoleChange(avatar.id, roleOpt.value)}
                          className={`p-2.5 rounded-xl border-2 text-left transition-all ${
                            isSel
                              ? 'bg-cartoon-pink text-white border-black shadow-doodle scale-[1.02]'
                              : 'bg-gray-50 text-gray-800 border-black/30 hover:bg-cartoon-yellow/30'
                          }`}
                        >
                          <div className="font-heading text-xs md:text-sm flex items-center gap-1">
                            <span>{roleOpt.emoji}</span>
                            <span className="truncate">{roleOpt.label}</span>
                          </div>
                          <div className={`text-[10px] leading-tight mt-1 ${isSel ? 'text-white/95' : 'text-gray-500'}`}>
                            {roleOpt.shortDesc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* STEP 3: QUESTIONNAIRE (AGE, GOAL, GENRE) */}
      {step === 3 && (
        <div className="space-y-6">
          <Card title="3. Idade da criança e orientação" color="orange">
            <div className="space-y-6 bg-white/95 p-4 md:p-5 rounded-2xl border-3 border-black text-black">
              {/* Age */}
              <div>
                <h3 className="font-heading text-lg mb-2">👶 Qual a idade da criança?</h3>
                <p className="text-xs text-gray-600 font-bold mb-3">
                  Ajustamos vocabulário, ritmo, humor, tamanho dos diálogos e intensidade dos desafios.
                </p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                  {AGE_OPTIONS.map((age) => {
                    const isSel = ageRange === age.value;
                    return (
                      <button
                        key={age.value}
                        type="button"
                        onClick={() => setAgeRange(age.value)}
                        className={`p-3 rounded-xl border-3 text-left transition-all ${
                          isSel
                            ? 'bg-cartoon-yellow border-black shadow-doodle scale-[1.02]'
                            : 'bg-gray-50 border-black/30 hover:bg-gray-100'
                        }`}
                      >
                        <div className="font-heading text-sm md:text-base">{age.label}</div>
                        <div className="text-[10px] font-bold text-cartoon-purple">{age.badge}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Goal */}
              <div>
                <h3 className="font-heading text-lg mb-2">🎯 Objetivo da história</h3>
                <div className="flex flex-wrap gap-2 mb-3">
                  {GOAL_PRESETS.map((goal) => {
                    const isSel = selectedGoal === goal.label && !customGoal.trim();
                    return (
                      <button
                        key={goal.id}
                        type="button"
                        onClick={() => {
                          setSelectedGoal(goal.label);
                          setCustomGoal('');
                        }}
                        className={`px-3 py-2 rounded-xl border-2 text-xs md:text-sm font-bold transition-all ${
                          isSel
                            ? 'bg-cartoon-pink text-white border-black shadow-doodle'
                            : 'bg-white text-gray-800 border-black/40 hover:bg-cartoon-cream'
                        }`}
                      >
                        {goal.emoji} {goal.label}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={customGoal}
                  onChange={(e) => setCustomGoal(e.target.value)}
                  placeholder="Ou descreva um objetivo personalizado (ex: perder o medo do escuro, cuidar de plantas)..."
                  className="w-full p-3 rounded-xl border-2 border-black bg-cartoon-cream text-sm font-sans outline-none focus:ring-2 focus:ring-cartoon-pink"
                />
              </div>

              {/* Genre */}
              <div>
                <h3 className="font-heading text-lg mb-2">✨ Estilo da história</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {GENRE_OPTIONS.map((genre) => {
                    const isSel = selectedGenre === genre.value;
                    return (
                      <button
                        key={genre.value}
                        type="button"
                        onClick={() => setSelectedGenre(genre.value)}
                        className={`p-3 rounded-xl border-2 text-left transition-all ${
                          isSel
                            ? 'bg-cartoon-blue text-black border-black shadow-doodle scale-[1.02]'
                            : 'bg-gray-50 text-gray-800 border-black/30 hover:bg-gray-100'
                        }`}
                      >
                        <div className="font-heading text-xs md:text-sm flex items-center gap-1">
                          <span>{genre.emoji}</span>
                          <span>{genre.label}</span>
                        </div>
                        <div className="text-[10px] text-gray-600 mt-1 leading-tight">{genre.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional premise */}
              <div>
                <h3 className="font-heading text-base mb-1">💡 Ideia extra (opcional)</h3>
                <textarea
                  value={theme}
                  onChange={(e) => setTheme(e.target.value)}
                  rows={2}
                  placeholder="Se quiser, conte onde a aventura começa ou um detalhe especial..."
                  className="w-full p-3 rounded-xl border-2 border-black bg-cartoon-cream text-sm font-sans resize-none outline-none focus:ring-2 focus:ring-cartoon-pink"
                />
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* STEP 4: NARRATIVE FORMAT */}
      {step === 4 && (
        <Card title="4. COMO OS PERSONAGENS VÃO CONTAR A HISTÓRIA?" color="pink">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5">
            {NARRATIVE_FORMAT_OPTIONS.map((opt) => {
              const isSel = narrativeFormat === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setNarrativeFormat(opt.value)}
                  className={`relative p-5 rounded-2xl border-4 text-left transition-all flex flex-col justify-between ${
                    isSel
                      ? 'bg-cartoon-yellow text-black border-black shadow-cartoon scale-[1.02]'
                      : 'bg-white text-gray-800 border-black hover:bg-cartoon-cream'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-3xl">{opt.emoji}</span>
                      <span
                        className={`text-[10px] font-heading uppercase px-2 py-0.5 rounded-full border border-black ${
                          isSel ? 'bg-cartoon-pink text-white' : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {opt.badge}
                      </span>
                    </div>
                    <h3 className="font-heading text-base md:text-lg leading-tight">{opt.label}</h3>
                    <div className="text-xs font-bold text-cartoon-purple mt-0.5 mb-2">{opt.subtitle}</div>
                    <p className="text-xs text-gray-700 leading-relaxed">{opt.description}</p>
                  </div>
                  {isSel && (
                    <div className="mt-3 text-xs font-heading text-black bg-white border-2 border-black rounded-lg px-2 py-1 text-center">
                      ✓ Formato selecionado
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {narrativeFormat !== 'dialogue' && (
            <div className="bg-white text-black border-3 border-black rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-heading text-sm">🎙️ Voz do Narrador</h4>
                <p className="text-xs text-gray-600 font-bold">
                  Usada somente nas falas de narração, distinta das vozes dos personagens.
                </p>
              </div>
              <select
                value={narratorVoice}
                onChange={(e) => setNarratorVoice(e.target.value)}
                className="p-2 rounded-xl border-2 border-black bg-cartoon-cream text-sm font-bold cursor-pointer"
              >
                {CHARACTER_VOICES.map((v) => (
                  <option key={v.value} value={v.value}>
                    {v.label} — {v.profile}
                  </option>
                ))}
              </select>
            </div>
          )}
        </Card>
      )}

      {/* STEP 5: SUMMARY & GENERATE */}
      {step === 5 && (
        <Card title="5. Tudo pronto para produzir!" color="yellow">
          <div className="space-y-5 text-black">
            {/* Cast summary */}
            <div className="bg-white border-3 border-black rounded-2xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-heading text-lg">🎭 Elenco, Funções e Vozes</h3>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-xs font-bold underline text-cartoon-purple"
                >
                  Editar direção
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {selectedAvatars.map((av) => {
                  const dir = characterDirections.find((d) => d.avatarId === av.id);
                  return (
                    <div
                      key={av.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-cartoon-cream border-2 border-black"
                    >
                      <img
                        src={av.imageUrl}
                        alt={av.name}
                        className="w-12 h-12 rounded-xl object-cover border-2 border-black shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-heading text-sm truncate">{av.name}</div>
                        <div className="text-[11px] font-bold text-cartoon-pink truncate">
                          {dir ? `${ROLE_EMOJI_MAP[dir.role]} ${ROLE_LABEL_MAP[dir.role]}` : ''}
                        </div>
                        <div className="text-[11px] text-gray-600 font-bold truncate">
                          Voz: {dir?.voiceName || 'Kore'}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Direction summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border-3 border-black rounded-2xl p-4 space-y-2 text-sm">
                <h3 className="font-heading text-base mb-1">📋 Resumo da História</h3>
                <div>
                  <strong>Idade:</strong> {activeAgeObj?.label}
                </div>
                <div>
                  <strong>Objetivo:</strong> {effectiveGoalLabel}
                </div>
                <div>
                  <strong>Estilo:</strong> {activeGenreObj?.emoji} {activeGenreObj?.label}
                </div>
                <div>
                  <strong>Formato:</strong> {activeFormatObj?.emoji} {activeFormatObj?.label}
                  {narrativeFormat !== 'dialogue' ? ` (Narrador: ${narratorVoice})` : ''}
                </div>
                {theme.trim() && (
                  <div>
                    <strong>Ideia extra:</strong> {theme.trim()}
                  </div>
                )}
              </div>

              <div className="bg-white border-3 border-black rounded-2xl p-4 space-y-3">
                <h3 className="font-heading text-base">📺 Formato do Vídeo</h3>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: '16:9' as const, label: '📺 Paisagem 16:9', desc: 'TV / YouTube' },
                    { value: '9:16' as const, label: '📱 Retrato 9:16', desc: 'Celular / Reels' },
                  ].map((ratio) => {
                    const isSel = selectedAspectRatio === ratio.value;
                    return (
                      <button
                        key={ratio.value}
                        type="button"
                        onClick={() => setSelectedAspectRatio(ratio.value)}
                        className={`p-2.5 rounded-xl border-2 text-center transition-all ${
                          isSel
                            ? 'bg-cartoon-yellow border-black shadow-doodle font-bold'
                            : 'bg-gray-50 border-black/30'
                        }`}
                      >
                        <div className="font-heading text-xs">{ratio.label}</div>
                        <div className="text-[10px] text-gray-600">{ratio.desc}</div>
                      </button>
                    );
                  })}
                </div>
                <div className="text-[11px] bg-slate-100 rounded-xl p-2.5 border border-black/20 text-gray-700">
                  <strong>Chamadas previstas:</strong> 1 roteiro + 4 ilustrações (sob demanda) + áudios gerados apenas para falas existentes (cache reaproveitável).
                </div>
              </div>
            </div>

            {canCreate && (
              <Button
                className="w-full text-xl md:text-2xl py-5 shadow-cartoon-lg"
                variant="primary"
                disabled={loading || selectedAvatars.length === 0}
                onClick={handleGenerate}
                loading={loading}
                pulse={!loading}
              >
                {loading
                  ? 'Dirigindo e escrevendo as cenas... 🎬'
                  : 'PRODUZIR HISTÓRIA CINEMATOGRÁFICA! 🎬'}
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Navigation Buttons */}
      <div className="mt-6 flex items-center justify-between gap-4">
        <Button
          variant="secondary"
          onClick={goBack}
          disabled={step === 1 || loading}
          className="px-6"
        >
          ⬅️ Voltar
        </Button>

        {step < 5 && (
          <Button
            variant="primary"
            onClick={goNext}
            disabled={!canProceedFromStep(step) || loading}
            className="px-8"
          >
            Próximo ➡️
          </Button>
        )}
      </div>
    </div>
  );
};

export default StoryWizard;

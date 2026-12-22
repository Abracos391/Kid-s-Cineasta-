/**
 * Cineasta Kids — Automated Launch Verification & Regression Proof Suite
 *
 * Run anytime before deploying or after changes:
 *   npm run test:launch
 *   npm run check   (tests + production build)
 *
 * Verifies:
 *   1. Parade 3D library integrity (25+ sprites exist on disk, valid anchors, no duplicate IDs)
 *   2. Synchronized Story Effects library integrity (all assetUrls exist, valid regions/SFX)
 *   3. Effect cue validation & hard safety limits (rejects unknown IDs, clamps bounds, max 2 active)
 *   4. Zero-token hybrid keyword trigger (Mariazinha flowers example, stars, turtle, zero spam)
 *   5. Chronological trigger timing inside a spoken line
 *   6. Legacy story backwards compatibility (no fxCues)
 *   7. Parade anti-repetition & same-speaker continuity across themes
 *   8. Critical launch regression guards (camera canvas, tutorial widget overlap, YouTube referrer,
 *      audio/export sync, paid-plan watermark toggle, photo-to-caricature inlineData, server env keys)
 */

import fs from 'fs';
import path from 'path';
import { getParadeLibraryItems } from '../services/paradeLibrary';
import { buildStoryParadePlans } from '../services/characterParadeEngine';
import {
  buildStoryNarrativePlan,
  auditStoryDirection,
  SCI_FI_VEHICLE_IDS,
  isDuplicateCastLayer,
} from '../services/narrativeDirector';
import {
  getStoryEffectsLibraryItems,
  validateAndSanitizeEffectCues,
  detectKeywordEffectCues,
  resolveTurnEffectCues,
  estimateTriggerStartRatio,
  MAX_SIMULTANEOUS_EFFECTS,
} from '../services/storyEffectsLibrary';

let passed = 0;
let failed = 0;

const assert = (condition: boolean, message: string) => {
  if (condition) {
    passed++;
  } else {
    failed++;
    console.error(`❌ FAIL: ${message}`);
  }
};

const section = (title: string) => {
  console.log(`\n━━━ ${title} ━━━`);
};

// 1. Parade 3D Library Integrity
section('1. Biblioteca 3D do Desfile Surpresa');
const paradeItems = getParadeLibraryItems();
assert(paradeItems.length >= 25, `Esperado >= 25 veículos 3D, encontrado ${paradeItems.length}`);
const paradeIds = new Set<string>();
let missingParadeFiles = 0;
for (const item of paradeItems) {
  assert(!paradeIds.has(item.id), `ID duplicado na biblioteca de desfile: ${item.id}`);
  paradeIds.add(item.id);
  const fullPath = path.join('public', 'assets', 'parade', item.file);
  const exists = fs.existsSync(fullPath) && fs.statSync(fullPath).size > 1000;
  if (!exists) missingParadeFiles++;
  assert(exists, `Arquivo 3D ausente ou vazio: ${fullPath}`);
  assert(item.mountX >= 0 && item.mountX <= 1, `mountX inválido em ${item.id}`);
  assert(item.mountY >= 0 && item.mountY <= 1, `mountY inválido em ${item.id}`);
  assert(item.footprintRatio > 0.3 && item.footprintRatio < 3.0, `footprintRatio fora do padrão em ${item.id}`);
  assert(Array.isArray(item.categories) && item.categories.length > 0, `Sem categorias em ${item.id}`);
}
console.log(`✅ ${paradeItems.length} veículos 3D validados (${missingParadeFiles} ausentes).`);

// 2. Story Effects Library Integrity
section('2. Biblioteca Extensível de Efeitos 3D');
const fxItems = getStoryEffectsLibraryItems();
assert(fxItems.length >= 12, `Esperado >= 12 efeitos cadastrados, encontrado ${fxItems.length}`);
const fxIds = new Set<string>();
for (const fx of fxItems) {
  assert(!fxIds.has(fx.id), `ID duplicado na biblioteca de efeitos: ${fx.id}`);
  fxIds.add(fx.id);
  assert(fx.heightRatio > 0 && fx.heightRatio <= 1, `heightRatio inválido em ${fx.id}`);
  assert(['sky', 'ground_behind', 'atmosphere'].includes(fx.region), `Região inválida em ${fx.id}: ${fx.region}`);
  if (fx.assetUrl) {
    const cleanRel = fx.assetUrl.replace(/^\/+/, '');
    const assetPath = path.join('public', cleanRel);
    assert(fs.existsSync(assetPath) && fs.statSync(assetPath).size > 1000, `Asset 3D de efeito ausente: ${assetPath}`);
  }
}
console.log(`✅ ${fxItems.length} efeitos validados (com assets 3D verificados no disco).`);

// 3. Cue Validation & Safety Bounds
section('3. Validação Rigorosa de Cues & Limites');
const sanitized = validateAndSanitizeEffectCues([
  { id: 'efeito_inventado_ia', trigger: 'algo', intensity: 0.9 }, // must be REJECTED
  { id: 'flores_rastro', trigger: '', intensity: 0.8 }, // missing trigger -> REJECTED
  { id: 'flores_rastro', trigger: 'flores', startRatio: -0.5, durationRatio: 5, intensity: 99, density: -3 }, // clamped
  { id: 'flores_rastro', trigger: 'flores', intensity: 0.5 }, // duplicate -> REJECTED
  { id: 'estrelas_cadentes', trigger: 'estrelas', startRatio: 0.4, durationRatio: 0.9, intensity: 0.7 },
  { id: 'chuva_suave', trigger: 'chuva', intensity: 0.8 }, // exceeds MAX_SIMULTANEOUS_EFFECTS -> dropped
]);
assert(sanitized.length === MAX_SIMULTANEOUS_EFFECTS, `Limite simultâneo deve ser ${MAX_SIMULTANEOUS_EFFECTS}, veio ${sanitized.length}`);
assert(sanitized[0]?.id === 'flores_rastro', 'Primeiro cue válido deve ser flores_rastro');
assert(sanitized[0]?.startRatio === 0, 'startRatio negativo deve ser ajustado para 0');
assert(sanitized[0]?.durationRatio <= 1, 'durationRatio deve caber até 1.0');
assert(sanitized[0]?.intensity === 1, 'intensity > 1 deve ser limitado a 1');
assert(sanitized[0]?.density === 0, 'density < 0 deve ser limitado a 0');
assert(sanitized[1]?.id === 'estrelas_cadentes', 'Segundo cue válido deve ser estrelas_cadentes');
assert(sanitized[1] && sanitized[1].startRatio + sanitized[1].durationRatio <= 1.001, 'start+duration não pode ultrapassar 1.0');
console.log('✅ Cues inválidos rejeitados, limites garantidos e teto simultâneo respeitado.');

// 4. Hybrid Zero-Token Keyword Detector
section('4. Gatilho Híbrido Zero-Token (Falas Reais)');
const mariaCues = detectKeywordEffectCues('Eu estava andando entre as flores.');
assert(mariaCues.length === 1 && mariaCues[0].id === 'flores_rastro', 'Mariazinha flores deve acionar flores_rastro');
assert(mariaCues[0]?.region === 'ground_behind', 'flores_rastro deve renderizar ATRÁS do personagem (ground_behind)');

const starsCues = detectKeywordEffectCues('Olha quantas estrelas cadentes cruzando o céu!');
assert(starsCues.some((c) => c.id === 'estrelas_cadentes' && c.region === 'sky'), 'Estrelas cadentes deve acionar na camada sky');

const turtleCues = detectKeywordEffectCues('De repente apareceu uma grande tartaruga sorridente!');
assert(turtleCues.some((c) => c.id === 'tartaruga_amiga'), 'Tartaruga deve acionar sprite 3D tartaruga_amiga');

const neutralCues = detectKeywordEffectCues('Oi, tudo bem com você? Vamos continuar nossa conversa.');
assert(neutralCues.length === 0, 'Fala comum NÃO deve disparar efeito repetitivo');

const disabledCues = resolveTurnEffectCues('Eu estava andando entre as flores.', false);
assert(disabledCues.length === 0, 'Com effectsEnabled=false, nenhum efeito pode ser retornado');

console.log('✅ Detector híbrido validado (flores, estrelas, tartaruga, zero spam, liga/desliga).');

// 5. Chronological Timing
section('5. Sincronização Cronológica pela Posição na Fala');
const earlyStart = estimateTriggerStartRatio('Flores enormes brotaram por todo o caminho.', 'flores');
const lateStart = estimateTriggerStartRatio('Eu andei bastante pelo parque e de repente vi muitas flores.', 'flores');
assert(lateStart > earlyStart, `Gatilho no final (${lateStart}) deve começar depois do gatilho no início (${earlyStart})`);
console.log(`✅ Início cronológico validado (início=${earlyStart}, fim=${lateStart}).`);

// 6. Legacy Backwards Compatibility
section('6. Compatibilidade com Histórias Antigas');
const legacyResolved = resolveTurnEffectCues({ text: 'A chuva começou devagar no quintal.' }, true);
assert(legacyResolved.some((c) => c.id === 'chuva_suave'), 'História antiga sem fxCues deve funcionar via fallback local');
const legacyEmpty = resolveTurnEffectCues(undefined, true);
assert(legacyEmpty.length === 0, 'Turno indefinido não pode quebrar');
console.log('✅ Compatibilidade retroativa validada.');

// 7. Parade Anti-Repetition & Continuity
section('7. Desfile Surpresa (Continuidade & Diversidade)');
const speakers = ['Ana', 'Beto', 'Clara', 'Dado', 'Eva', 'Fabi', 'Gabi', 'Hugo'];
const distinctUsed = new Set<string>();
for (const theme of ['espaço galáxia foguete', 'magia castelo fada', 'floresta aventura animais', 'cidade corrida skate']) {
  const chaps = [{
    title: 'Cena 1',
    text: 'Teste',
    visualDescription: '',
    dialogueTurns: Array.from({ length: 20 }, (_, i) => ({
      id: `t_${i}`,
      speakerType: 'character' as const,
      avatarId: `id_${speakers[i % speakers.length]}`,
      speakerName: speakers[i % speakers.length],
      text: `Fala ${i} sobre ${theme}`,
    })),
  }];
  const plans = Array.from(buildStoryParadePlans(chaps, theme).values());
  let prev = '';
  for (const p of plans) {
    assert(!(p.vehicle === prev && !p.keepOnEnter), `Veículo repetido seguido no tema ${theme}: ${p.vehicle}`);
    prev = p.vehicle;
    distinctUsed.add(p.vehicle);
  }
}
assert(distinctUsed.size >= 15, `Diversidade baixa no desfile: apenas ${distinctUsed.size} veículos distintos`);

const contPlans = Array.from(buildStoryParadePlans([{
  title: 'Cont',
  text: 'Teste',
  visualDescription: '',
  dialogueTurns: [
    { id: '1', speakerType: 'character', avatarId: 'a1', speakerName: 'Ana', text: 'Oi!' },
    { id: '2', speakerType: 'character', avatarId: 'a1', speakerName: 'Ana', text: 'Voltei!' },
    { id: '3', speakerType: 'character', avatarId: 'b1', speakerName: 'Beto', text: 'Legal!' },
  ],
}], 'aventura').values());
assert(contPlans[0].vehicle === contPlans[1].vehicle && contPlans[1].keepOnEnter, 'Mesmo personagem em sequência deve manter o veículo');
assert(contPlans[1].vehicle !== contPlans[2].vehicle, 'Troca de personagem deve trocar de veículo');
console.log(`✅ Desfile validado (${distinctUsed.size}/${paradeItems.length} veículos usados sem repetição consecutiva).`);

// 8. Critical Launch Regression Guards
section('8. Guardas de Regressão Críticos para Lançamento');
const readText = (rel: string) => fs.readFileSync(rel, 'utf8');

const avatarCreator = readText('pages/AvatarCreator.tsx');
assert(avatarCreator.includes('<canvas ref={canvasRef}'), 'AvatarCreator deve renderizar <canvas ref={canvasRef}>');
assert(avatarCreator.includes('dataset.cameraOpen'), 'AvatarCreator deve sinalizar câmera aberta para esconder balão flutuante');
assert(avatarCreator.includes('nativeCameraInputRef'), 'AvatarCreator deve oferecer fallback nativo de câmera');
assert(avatarCreator.includes('generateCaricatureFromPhoto'), 'AvatarCreator deve chamar geração direta a partir da foto real');
assert(avatarCreator.includes('verifyCaricatureAndDescribe'), 'AvatarCreator deve auditar semelhança e fundo branco antes de salvar');
assert(avatarCreator.includes('Foto Original'), 'AvatarCreator deve exibir foto original ao lado para comparação');

const tutorialWidget = readText('components/TutorialWidget.tsx');
assert(tutorialWidget.includes('camera-modal-toggle'), 'TutorialWidget deve se esconder durante captura de foto');
assert(tutorialWidget.includes('strict-origin-when-cross-origin'), 'TutorialWidget não deve usar no-referrer no embed do YouTube');

const player = readText('components/CineastaPlayer.tsx');
assert(player.includes('attachSilentKeepAlive'), 'CineastaPlayer deve manter keepalive de silêncio na exportação');
assert(player.includes('startGentleAmbientMusicBed'), 'CineastaPlayer deve usar trilha local sintetizada sem 404');
assert(player.includes('removeAppBrand') && player.includes('isPaidPlan'), 'CineastaPlayer deve manter remoção de marca exclusiva do plano pago');
assert(player.includes('preloadParadeVehicleSprites'), 'CineastaPlayer deve pré-carregar veículos 3D');
assert(player.includes('preloadStoryEffectSprites'), 'CineastaPlayer deve pré-carregar efeitos 3D');
assert(player.includes('effectsEnabled'), 'CineastaPlayer deve permitir ligar/desligar efeitos sincronizados');
assert(player.includes('voicePrepProgress') && player.includes('cancelExportRef'), 'CineastaPlayer deve exibir progresso real e botão cancelar durante preparo de vozes');
assert(player.includes('CONCURRENCY = Math.min(2'), 'CineastaPlayer deve gerar vozes com concorrência segura (2x)');
assert(player.includes('withTimeout('), 'CineastaPlayer deve aplicar timeout em AudioContext e preloads de exportação');

const geminiSvc = readText('services/geminiService.ts');
assert(geminiSvc.includes('referencePhotoBase64'), 'generateCaricatureImage deve receber a foto real de referência');
assert(geminiSvc.includes('generateCaricatureFromPhoto'), 'geminiService deve exportar geração direta da foto real');
assert(geminiSvc.includes('verifyCaricatureAndDescribe'), 'geminiService deve exportar auditoria de semelhança e fundo branco');
const carStart = geminiSvc.indexOf('export const generateCaricatureFromPhoto');
const carEnd = geminiSvc.indexOf('export const generateChapterIllustration');
const carBlock = carStart >= 0 && carEnd > carStart ? geminiSvc.slice(carStart, carEnd) : '';
assert(carBlock.length > 0 && !carBlock.includes('pollinations'), 'Bloco de caricatura NÃO pode cair em Pollinations aleatório!');
assert(!/AIza[0-9A-Za-z\-_]{20,}/.test(geminiSvc), 'geminiService não pode conter API key hardcoded');

const serverTs = readText('server.ts');
assert(serverTs.includes('ALLOWED_GEMINI_MODELS'), 'server.ts deve manter allowlist de modelos Gemini');
assert(serverTs.includes('process.env.GEMINI_API_KEY'), 'server.ts deve ler chave Gemini apenas de process.env');
assert(serverTs.includes('process.env.API_KEY'), 'server.ts deve aceitar API_KEY do Render além de GEMINI_API_KEY');
assert(serverTs.includes('ttsModelCooldownUntil'), 'server.ts deve manter failover automático e cooldown 429 entre modelos TTS');
assert(!/AIza[0-9A-Za-z\-_]{20,}/.test(serverTs), 'server.ts não pode conter API key hardcoded');

console.log('✅ Todos os guardas de regressão de câmera, áudio, plano pago, segurança e biblioteca passaram.');

// 9. Event-Driven Narrative Director Acceptance Criteria
section('9. Direção de Cena por Eventos & Critérios de Aceitação');

const riverChapters = [
  {
    title: 'A Travessia do Rio',
    text: 'Eles chegaram à margem de um rio cristalino na floresta.',
    visualDescription: 'Floresta iluminada com um rio azul calmo atravessando o centro.',
    dialogueTurns: [
      { id: 'r0', speakerType: 'narrator' as const, speakerName: 'Narrador', text: 'Eles chegaram à margem de um rio na floresta.' },
      { id: 'r1', speakerType: 'character' as const, avatarId: 'a1', speakerName: 'Maria', text: 'Como vamos atravessar o rio?' },
      { id: 'r2', speakerType: 'character' as const, avatarId: 'a2', speakerName: 'Lucas', text: 'Hmm, deixa eu olhar direito...' },
      { id: 'r3', speakerType: 'character' as const, avatarId: 'a2', speakerName: 'Lucas', text: 'Vamos usar as bolhas que saem do rio!' },
      { id: 'r4', speakerType: 'character' as const, avatarId: 'a1', speakerName: 'Maria', text: 'Eba, conseguimos chegar ao outro lado!' },
    ],
  },
];

const riverPlan = buildStoryNarrativePlan(riverChapters as any, 'natureza e floresta mágica', '16:9');
const rNarrator = riverPlan.get('0:0')!;
const rQuestion = riverPlan.get('0:1')!;
const rWait = riverPlan.get('0:2')!;
const rDecision = riverPlan.get('0:3')!;
const rCelebrate = riverPlan.get('0:4')!;

assert(rNarrator.action === 'narrator_offscreen' && !rNarrator.showNarratorBook, 'Narrador deve ficar fora de quadro sem livro voador por padrão');
assert(rNarrator.scaleRatio === 0.38, `Escala wide 16:9 calibrada deve ser 0.38 (veio ${rNarrator.scaleRatio})`);
assert(rQuestion.beat === 'question' && !rQuestion.allowedToCross, 'Pergunta do rio NÃO pode autorizar travessia antes da resposta');
assert(rQuestion.targetAnchorX <= 0.32 && !rQuestion.useVehicle, 'Personagem deve parar na margem esquerda sem veículo durante a pergunta');
assert(rWait.beat === 'pause' && !rWait.allowedToCross, 'Fala de pausa antes da resposta deve continuar segurando na margem');
assert(rDecision.beat === 'decision' && rDecision.allowedToCross && rDecision.action === 'cross_water', 'Resposta deve autorizar a travessia do rio');
assert(rDecision.bridgeEffectHint === 'bubbles', 'Decisão sobre bolhas deve acionar travessia em bolhas');
assert(rDecision.requiresDecisionKey === '0:3', 'Travessia deve declarar dependência explícita da decisão');
assert(rQuestion.scaleRatio === 0.50 && rQuestion.scaleRatio >= 0.35 && rQuestion.scaleRatio <= 0.72, `Escala média 16:9 calibrada (${rQuestion.scaleRatio}) deve ser 0.50`);
assert(rQuestion.foregroundGrounding === 'foliage', 'Cena de natureza deve usar primeiro plano sutil de folhagem');
assert(rQuestion.backgroundBlurPx > 0 && rQuestion.backgroundDimAlpha > 0, 'Pergunta/pausa deve aplicar desfoque e escurecimento sutil de fundo');
assert(!rQuestion.showMicrophone && !rDecision.showMicrophone && !rCelebrate.showMicrophone, 'Microfones devem ficar ocultos quando não há entrevista/podcast/show');

// Speaker/listener turn-taking: BOTH characters visible, separated cleanly, listener waits on left bank before decision
assert(Array.isArray(rQuestion.listeners) && rQuestion.listeners.length === 1, 'Pergunta no diálogo deve exibir ouvinte simultâneo');
assert(rQuestion.listeners![0].speakerName === 'Lucas', 'Lucas deve aparecer como ouvinte enquanto Maria pergunta');
assert(rQuestion.listeners![0].anchorX <= 0.45, 'Ouvinte Lucas também deve permanecer na margem esquerda antes da decisão');
assert(Math.abs(rQuestion.listeners![0].anchorX - rQuestion.targetAnchorX) >= 0.139, 'Falante e ouvinte devem manter separação horizontal >= 0.14');

assert(Array.isArray(rDecision.listeners) && rDecision.listeners.length === 1, 'Travessia no diálogo deve manter ouvinte observando da margem');
assert(rDecision.listeners![0].speakerName === 'Maria' && rDecision.listeners![0].anchorX === 0.17, 'Maria deve observar da margem esquerda (0.17) enquanto Lucas atravessa');

// Calibrated 9:16 portrait scales + closeup depth-of-field blur/dim
const portraitPlan = buildStoryNarrativePlan(
  [
    {
      title: 'Diálogo Vertical',
      text: 'Conversa na sala.',
      dialogueTurns: [
        { id: 'p0', speakerType: 'character' as const, avatarId: 'a1', speakerName: 'Maria', text: 'Oi, eu acabei de chegar na sala com o meu caderno novo.' },
        { id: 'p1', speakerType: 'character' as const, avatarId: 'a2', speakerName: 'Lucas', text: 'Gostei dessa cor azul.' },
      ],
    },
  ] as any,
  'escola',
  '9:16'
);
assert(portraitPlan.get('0:0')!.scaleRatio === 0.39, `Escala média 9:16 deve ser 0.39 (veio ${portraitPlan.get('0:0')!.scaleRatio})`);
assert(portraitPlan.get('0:1')!.shotType === 'closeup' && portraitPlan.get('0:1')!.scaleRatio === 0.46, 'Closeup 9:16 deve ser 0.46');
assert(portraitPlan.get('0:1')!.backgroundBlurPx === 3.5 && portraitPlan.get('0:1')!.backgroundDimAlpha === 0.24, 'Closeup deve aplicar desfoque 3.5px e dim 0.24');

const landscapeCloseup = buildStoryNarrativePlan(
  [
    {
      title: 'Close 16:9',
      text: 'Conversa no bosque.',
      dialogueTurns: [
        { id: 'c0', speakerType: 'character' as const, avatarId: 'a1', speakerName: 'Maria', text: 'Olha aquela árvore antiga.' },
        { id: 'c1', speakerType: 'character' as const, avatarId: 'a2', speakerName: 'Lucas', text: 'Ela parece bem alta.' },
      ],
    },
  ] as any,
  'floresta',
  '16:9'
);
assert(landscapeCloseup.get('0:1')!.shotType === 'closeup' && landscapeCloseup.get('0:1')!.scaleRatio === 0.66, 'Closeup 16:9 calibrado deve ser 0.66');
assert(landscapeCloseup.get('0:1')!.backgroundBlurPx === 3.5 && landscapeCloseup.get('0:1')!.backgroundDimAlpha === 0.24, 'Closeup 16:9 deve aplicar desfoque 3.5px e dim 0.24');

// Static pipeline guards for DoF blur, foreground grounding, castAvatars forwarding, and listener rendering
const motionEngineSrc = readText('services/cineastaMotionEngine.ts');
assert(motionEngineSrc.includes('backgroundBlurPx') && motionEngineSrc.includes('backgroundDimAlpha'), 'cineastaMotionEngine deve aplicar desfoque/dim de fundo nos closes');
assert(motionEngineSrc.includes('drawForegroundGroundingLayer'), 'cineastaMotionEngine deve desenhar camada sutil de primeiro plano após os pés');
assert(motionEngineSrc.includes('castAvatars,\n      speakerName:'), 'cineastaMotionEngine deve encaminhar castAvatars para drawCharacterParadeLayer');

const paradeEngineSrc = readText('services/characterParadeEngine.ts');
assert(paradeEngineSrc.includes('ev.listeners') && paradeEngineSrc.includes('isListener: true'), 'characterParadeEngine deve renderizar ouvintes simultâneos calmos e em segundo plano');
assert(paradeEngineSrc.includes('drewAnyListener'), 'characterParadeEngine deve destacar o falante ativo com halo suave quando há ouvinte');

// Nature theme MUST block futuristic/sci-fi vehicles in both Narrative Plan and legacy Parade Plan
const natureParadePlans = buildStoryParadePlans(
  [
    {
      title: 'Bosque Feliz',
      text: 'Passeando pela floresta entre flores e árvores.',
      dialogueTurns: Array.from({ length: 12 }, (_, idx) => ({
        id: `n${idx}`,
        speakerType: 'character' as const,
        avatarId: `c${idx % 2}`,
        speakerName: idx % 2 === 0 ? 'Ana' : 'Beto',
        text: `Que lindo jardim cheio de flores número ${idx + 1}!`,
      })),
    },
  ] as any,
  'natureza e floresta'
);
for (const p of natureParadePlans.values()) {
  assert(!SCI_FI_VEHICLE_IDS.has(p.vehicle), `Tema natureza NÃO pode receber veículo futurista (${p.vehicle})`);
}

// Explicit interview/podcast turn may show microphone; explicit magic book turn may show book
const specialPlan = buildStoryNarrativePlan(
  [
    {
      title: 'Palco',
      text: 'Entrevista no palco.',
      dialogueTurns: [
        { id: 's0', speakerType: 'narrator' as const, speakerName: 'Narrador', text: 'Vamos abrir o livro mágico da história.' },
        { id: 's1', speakerType: 'character' as const, avatarId: 'a1', speakerName: 'Téo', text: 'Bem-vindos à nossa entrevista no podcast!' },
      ],
    },
  ] as any,
  'escola',
  '16:9'
);
assert(specialPlan.get('0:0')!.showNarratorBook === true, 'Livro-locutor pode aparecer quando o texto cita explicitamente livro mágico');
assert(specialPlan.get('0:1')!.showMicrophone === true, 'Microfone pode aparecer quando o texto cita entrevista/podcast');

// Pre-export audit passes clean on valid river plan and flags broken injected event
const riverAudit = auditStoryDirection(riverPlan, riverChapters as any, 'natureza e floresta mágica', [
  { id: 'a1', name: 'Maria', image: '', description: '' },
  { id: 'a2', name: 'Lucas', image: '', description: '' },
]);
assert(riverAudit.ok && riverAudit.issues.length === 0, `Auditoria da travessia do rio deve passar sem alertas (${riverAudit.issues.map(i => i.code).join(',')})`);

const brokenPlan = new Map(riverPlan);
brokenPlan.set('0:1', {
  ...rQuestion,
  action: 'cross_water',
  allowedToCross: false,
  useVehicle: true,
  vehicleId: 'moto_foguete',
  scaleRatio: 0.14,
});
const brokenAudit = auditStoryDirection(brokenPlan, riverChapters as any, 'natureza e floresta mágica', [
  { id: 'a1', name: 'Maria', image: '', description: '' },
  { id: 'a2', name: 'Lucas', image: '', description: '' },
]);
assert(!brokenAudit.ok, 'Auditoria deve bloquear plano com travessia prematura/veículo incompatível');
assert(brokenAudit.issues.some((i) => i.code === 'premature_action'), 'Auditoria deve detectar premature_action');
assert(brokenAudit.issues.some((i) => i.code === 'unjustified_vehicle'), 'Auditoria deve detectar unjustified_vehicle');
assert(brokenAudit.issues.some((i) => i.code === 'character_too_small'), 'Auditoria deve detectar character_too_small');

console.log('✅ Todos os critérios de aceitação da direção de cena por eventos passaram (rio, falante/ouvinte, escalas 16:9/9:16, desfoque, folhagem, filtros, auditoria).');

// 10. Anti-Duplication & Real-World India Video Regression Proof
section('10. Fonte Única de Personagem & Regressões Reais (Vídeo da Índia)');

const indiaCast = ['Olibarba', 'Sidney Lele'];
// MUST BLOCK duplicate protagonists & generic humans
assert(isDuplicateCastLayer({ id: 'olibarba_pequeno', assetPrompt: 'bearded man walking' }, indiaCast), 'Deve bloquear sticker duplicado de Olibarba');
assert(isDuplicateCastLayer({ id: 'sidney_vassoura', assetPrompt: 'bald man sweeping floor' }, indiaCast), 'Deve bloquear sticker duplicado de Sidney');
assert(isDuplicateCastLayer({ id: 'dois_amigos', justificativaCoerencia: 'os dois amigos andando na rua' }, indiaCast), 'Deve bloquear sticker genérico de dois amigos');
assert(isDuplicateCastLayer({ id: 'mecanico_local', assetPrompt: 'friendly mechanic holding wrench' }, indiaCast), 'Deve bloquear sticker humano genérico (mecânico)');
assert(isDuplicateCastLayer({ id: 'protagonista_1', assetPrompt: 'cartoon boy walking side view' }, indiaCast), 'Deve bloquear sticker de protagonista/menino');

// MUST ALLOW genuine ambient animals & non-human objects
assert(!isDuplicateCastLayer({ id: 'pavao_azul', assetPrompt: 'colorful blue peacock flying to the right' }, indiaCast), 'Deve permitir pavão voando no céu');
assert(!isDuplicateCastLayer({ id: 'passarinho_verde', assetPrompt: 'cute green bird flying' }, indiaCast), 'Deve permitir passarinho ambiente');
assert(!isDuplicateCastLayer({ id: 'borboleta_dourada', assetPrompt: 'golden butterfly fluttering' }, indiaCast), 'Deve permitir borboleta ambiente');
assert(!isDuplicateCastLayer({ id: 'carrinho_madeira', assetPrompt: 'small wooden toy car rolling' }, indiaCast), 'Deve permitir objeto carrinho de madeira');
assert(!isDuplicateCastLayer({ id: 'peixe_rio', assetPrompt: 'happy orange fish swimming' }, indiaCast), 'Deve permitir peixe ambiente');

// Rhetorical suggestion from the real video MUST NOT display "?" cue!
const indiaChapters = [
  {
    title: 'A Oficina',
    text: 'Na oficina de brinquedos, os amigos encontraram um carrinho sem roda.',
    visualDescription: 'Oficina colorida de brinquedos de madeira na Índia.',
    dialogueTurns: [
      { id: 'i0', speakerType: 'narrator' as const, speakerName: 'Narrador', text: 'Na oficina, eles encontraram um carrinho sem roda.' },
      { id: 'i1', speakerType: 'character' as const, avatarId: 'o1', speakerName: 'Olibarba', text: 'Sem problemas! Na arte indiana, tudo se reaproveita. Que tal usarmos essa tampinha de metal e um anel de borracha?' },
      { id: 'i2', speakerType: 'character' as const, avatarId: 's1', speakerName: 'Sidney Lele', text: 'Vamos transformar coisas simples em algo novinho!' },
    ],
  },
];
const indiaPlan = buildStoryNarrativePlan(indiaChapters as any, 'aventura na Índia', '16:9');
assert(indiaPlan.get('0:1')!.showQuestionCue === false, 'Sugestão retórica "Que tal usarmos..." NÃO pode exibir balão ?');
assert(indiaPlan.get('0:1')!.beat === 'decision', 'Sugestão de solução deve ser classificada como beat decision');
assert(rQuestion.showQuestionCue === true, 'Pergunta real do rio ("Como vamos atravessar?") DEVE exibir balão ?');

// Pipeline guards proving zero-duplication is enforced end-to-end
const playerSrc = readText('components/CineastaPlayer.tsx');
assert(playerSrc.includes('chap.livingScene?.backgroundImageUrl || chap.generatedImage'), 'CineastaPlayer deve priorizar cenário vazio sobre ilustração do livro');
assert(playerSrc.includes('.filter((l) => !isDuplicateCastLayer(l, castNames))'), 'CineastaPlayer deve filtrar duplicatas ANTES de pagar por stickers');
assert(playerSrc.includes('hasCleanBackground:'), 'CineastaPlayer deve informar hasCleanBackground para o enquadramento do narrador');

const geminiSrc = readText('services/geminiService.ts');
assert(geminiSrc.includes('PROIBIDO DUPLICAR O ELENCO'), 'generateLivingScenePackage deve proibir duplicar personagens do elenco');
assert(geminiSrc.includes('100% EMPTY architectural and landscape background stage'), 'generateLayerBackgroundImage deve exigir fundo 100% vazio sem pessoas');

const motionSrc = readText('services/cineastaMotionEngine.ts');
assert(motionSrc.includes('isDuplicateCastLayer(entry.layer, castNames)'), 'cineastaMotionEngine deve remover duplicatas em tempo de execução (inclusive histórias antigas)');
assert(motionSrc.includes('isDialogueActive && altitude !== \'sky\''), 'cineastaMotionEngine deve esconder layers terrestres durante diálogo ativo');

const paradeSrc = readText('services/characterParadeEngine.ts');
assert(paradeSrc.includes('establishingCast') && paradeSrc.includes('ev.showQuestionCue'), 'characterParadeEngine deve usar elenco oficial no narrador e respeitar showQuestionCue');
assert(paradeSrc.includes('drawSubtleIdeaCue'), 'characterParadeEngine deve destacar momentos de solução com pista visual (!)');

console.log('✅ Todos os testes anti-duplicação e coerência do vídeo da Índia passaram.');

console.log('\n══════════════════════════════════════');
console.log(`RESULTADO FINAL: ${passed} verificações OK | ${failed} falhas`);
console.log('══════════════════════════════════════\n');

if (failed > 0) {
  process.exit(1);
}

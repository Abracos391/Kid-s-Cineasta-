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

console.log('\n══════════════════════════════════════');
console.log(`RESULTADO FINAL: ${passed} verificações OK | ${failed} falhas`);
console.log('══════════════════════════════════════\n');

if (failed > 0) {
  process.exit(1);
}

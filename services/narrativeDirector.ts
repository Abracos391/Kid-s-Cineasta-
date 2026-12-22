import { StoryChapter, DialogueTurn, Avatar } from '../types';

export type NarrativeBeatType =
  | 'setup'
  | 'question'
  | 'pause'
  | 'decision'
  | 'action'
  | 'result'
  | 'transition';

export type NarrativeShotType = 'wide' | 'medium' | 'closeup' | 'reaction';

export type NarrativeActionType =
  | 'stand_talk'
  | 'enter_and_stop'
  | 'think_pause'
  | 'cross_water'
  | 'ride_vehicle'
  | 'walk_path'
  | 'celebrate'
  | 'narrator_offscreen';

export type BridgeEffectHint = 'bubbles' | 'leaf' | 'turtle' | 'boat';

export type ForegroundGrounding = 'none' | 'foliage' | 'water_mist';

export interface ListenerSlot {
  avatarId: string;
  speakerName: string;
  anchorX: number; // opposite side from active speaker (0..1)
  scaleRatio: number; // slightly smaller than speaker for clear visual hierarchy
  facingSign: 1 | -1; // oriented toward active speaker
}

export interface NarrativeEvent {
  key: string;
  sceneIndex: number;
  turnIndex: number; // -1 for legacy chapter
  beat: NarrativeBeatType;
  shotType: NarrativeShotType;
  action: NarrativeActionType;
  speakerType: 'character' | 'narrator';
  speakerId: string;
  speakerName: string;
  text: string;
  direction: 'ltr' | 'rtl';
  // Normalized stage positions (0..1 of frame width/height)
  startAnchorX: number;
  targetAnchorX: number;
  groundYRatio: number; // foot placement Y ratio (kept comfortably above subtitle safe area)
  // Calibrated proportional character height relative to frame height
  // 16:9 -> wide ~0.38, medium ~0.50, closeup ~0.66
  scaleRatio: number;
  // Simultaneous listening character(s) for crystal-clear dialogue turn-taking
  listeners?: ListenerSlot[];
  // Explicit narrative dependency (e.g., crossing waits for decision turn key)
  requiresDecisionKey?: string;
  allowedToCross: boolean;
  bridgeEffectHint?: BridgeEffectHint;
  // Vehicle, microphone & narrator-book narrative justification flags
  useVehicle: boolean;
  vehicleId?: string;
  showMicrophone: boolean;
  showNarratorBook: boolean;
  // Intentional camera framing + zero-cost depth-of-field (reuses single background image)
  cameraZoomStart: number;
  cameraZoomEnd: number;
  cameraFocusX: number; // 0..1
  cameraFocusY: number; // 0..1
  calmCamera: boolean;
  backgroundBlurPx: number;
  backgroundDimAlpha: number;
  foregroundGrounding: ForegroundGrounding;
  // Subtle contact shadow tuning
  contactShadowAlpha: number;
  contactShadowScale: number;
  pauseHoldSec: number;
  // Clear visual cues (only true on genuine doubts, never rhetorical suggestions!)
  showQuestionCue?: boolean;
  // Flag for pre-export validation
  keepOnEnter: boolean;
  keepOnExit: boolean;
}

export type DirectionIssueCode =
  | 'premature_action'
  | 'unjustified_vehicle'
  | 'missing_transition'
  | 'character_too_small'
  | 'visual_clutter'
  | 'identity_mismatch';

export interface DirectionIssue {
  code: DirectionIssueCode;
  severity: 'error' | 'warning';
  eventKey: string;
  sceneIndex: number;
  message: string;
}

export interface DirectionAuditResult {
  ok: boolean;
  issues: DirectionIssue[];
  summary: {
    totalEvents: number;
    vehicleEvents: number;
    micEvents: number;
    bookEvents: number;
    waterCrossings: number;
    guardedQuestions: number;
  };
}

// Strict sci-fi / futuristic / urban-neon blocklist when story world is nature/forest/animal/river
export const SCI_FI_VEHICLE_IDS = new Set<string>([
  'moto_foguete',
  'nave_disco',
  'nave_espacial',
  'foguete_deitado',
  'plataforma_hover',
  'plataforma_tech',
  'rover_lunar',
  'robo_esteira',
  'cometa_dourado',
  'satelite_prancha',
  'skate_neon',
  'patins_gigante',
]);

export const NATURE_WORLD_REGEX =
  /\b(natureza|floresta|mata|bosque|jardim|rio|lago|riacho|cachoeira|campo|fazenda|praia|mar|oceano|animal|bicho|flor|flores|árvore|arvore|tartaruga|cavalo|passarinho|borboleta)\b/i;

const SCI_FI_WORLD_REGEX =
  /\b(espaço|espaco|planeta|galáxia|galaxia|astronauta|foguete|nave|robô|robo|futuro|alien|laser|estação espacial|lua|marte|plutão|plutao|satélite|satelite)\b/i;

const QUESTION_REGEX =
  /\?|(\bcomo\s+(vamos|podemos|fazer|faço|faco|atravessar|passar|subir|chegar|sair)\b)|(\bo\s+que\s+(vamos|podemos|fazer)\b)/i;

// Rhetorical suggestions / solutions that happen to end with "?" MUST NOT show a confused "?" cue!
const RHETORICAL_SUGGESTION_REGEX =
  /\b(que\s+tal\s+(usarmos|usar|tentarmos|tentar|fazermos|fazer|pegarmos|pegar|subirmos|subir|pularmos|pular|ir|colocar|colocarmos)|por\s+que\s+n[ãa]o\s+(usamos|usar|tentamos|tentar|fazemos|fazer)|e\s+se\s+a\s+gente|sem\s+problemas|j[áa]\s+sei|tive\s+uma\s+ideia|n[ãa]o\s+[ée]\s+incr[íi]vel|n[ãa]o\s+[ée]\s+legal|n[ãa]o\s+acham?)\b/i;

const OBSTACLE_WATER_REGEX =
  /\b(rio|lago|riacho|água|agua|correnteza|margem|ponte|atravessar|atravessamos|travessia|do outro lado)\b/i;

const DECISION_ANSWER_REGEX =
  /\b(vamos\s+(usar|subir|pular|ir|atravessar|pegar|entrar|transformar|encaixar|colocar)|podemos\s+(usar|subir|pular|ir|atravessar)|tive\s+uma\s+ideia|que\s+tal\s+us(ar|armos)|sem\s+problemas|já\s+sei|ja\s+sei|por\s+cima\s+d[aoe]|em\s+cima\s+d[aoe]|usando\s+(as?|os?|um|uma))\b/i;

const MIC_JUSTIFIED_REGEX =
  /\b(microfone|entrevista|podcast|palco|apresentação|apresentacao|jornal|repórter|reporter|rádio|radio|cantar\s+no\s+palco|show\s+de\s+talentos)\b/i;

const BOOK_JUSTIFIED_REGEX =
  /\b(livro\s+mágico|livro\s+magico|abrir\s+o\s+livro|páginas\s+do\s+livro|paginas\s+do\s+livro|diário\s+mágico|diario\s+magico)\b/i;

const CELEBRATE_REGEX =
  /\b(conseguimos|eba|viva|chegamos|conseguiu|que\s+alegria|incrível|incrivel|vitória|vitoria|obrigad[oa]|parabéns|parabens|feliz)\b/i;

const CAST_STOPWORDS = new Set([
  'dos', 'das', 'com', 'para', 'por', 'uma', 'uns', 'umas', 'que', 'seu', 'sua',
  'del', 'the', 'and', 'pro', 'pra', 'nao', 'sim', 'mais', 'muito', 'grande', 'pequeno',
]);

const GENERIC_HUMAN_LAYER_TOKENS = new Set([
  'protagonista', 'protagonistas', 'protagonist', 'personagem', 'personagens', 'character', 'characters',
  'avatar', 'avatares', 'narrador', 'narrator', 'apresentador', 'presenter', 'heroi', 'hero',
  'menino', 'menina', 'garoto', 'garota', 'crianca', 'criancas', 'child', 'children', 'kid', 'kids',
  'homem', 'mulher', 'senhor', 'senhora', 'man', 'woman', 'men', 'women', 'boy', 'girl',
  'person', 'people', 'human', 'humans', 'pessoa', 'pessoas', 'humano', 'humanos',
  'amigo', 'amigos', 'amiga', 'amigas', 'friend', 'friends', 'companheiro', 'companheiros',
  'mecanico', 'mecanicos', 'artesao', 'artesaos', 'inventor', 'inventores', 'mechanic', 'artisan',
]);

const normalizeForMatch = (input: string = ''): string =>
  input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Deterministic single-source-of-truth filter preventing duplicate protagonist/human stickers
 * in the ambient `livingLayers` layer (e.g., miniature fake Olibarba or Sidney Lele).
 * Keeps genuine ambient life & objects (peacock, bird, butterfly, fish, leaf, toy car, etc.).
 */
export const isDuplicateCastLayer = (
  layer: { id?: string; assetPrompt?: string; asset_prompt?: string; justificativaCoerencia?: string; justificativa_coerencia?: string },
  castNames: string[] = []
): boolean => {
  const rawCombined = [
    layer.id || '',
    layer.assetPrompt || layer.asset_prompt || '',
    layer.justificativaCoerencia || layer.justificativa_coerencia || '',
  ].join(' ');
  const combined = normalizeForMatch(rawCombined);
  const words = new Set(combined.split(/[^a-z0-9]+/).filter(Boolean));

  // 1. Block any layer mentioning a real story character name (or significant token >= 3 chars)
  for (const name of castNames) {
    const cleanName = normalizeForMatch(name);
    if (!cleanName) continue;
    if (cleanName.length >= 3 && combined.includes(cleanName)) {
      return true;
    }
    const tokens = cleanName.split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !CAST_STOPWORDS.has(t));
    for (const token of tokens) {
      if (words.has(token)) {
        return true;
      }
    }
  }

  // 2. Block generic human / protagonist / presenter stickers (never replace real cast cutouts!)
  const idAndJustification = normalizeForMatch(
    `${layer.id || ''} ${layer.justificativaCoerencia || layer.justificativa_coerencia || ''}`
  );
  const idWords = idAndJustification.split(/[^a-z0-9]+/).filter(Boolean);
  if (idWords.some((w) => GENERIC_HUMAN_LAYER_TOKENS.has(w))) {
    return true;
  }

  // Also check explicit human subject patterns in the image prompt itself
  if (
    /\b(portrait|side view|profile|walking|standing|holding)\b.*\b(boy|girl|man|woman|guy|lady|person|child|kid|bearded|glasses|t-shirt|shirt)\b/i.test(combined) ||
    /\b(bearded man|bald man|young boy|young girl|little boy|little girl|two friends|dois amigos|homem de barba|homem careca|com oculos|de oculos|camiseta)\b/i.test(combined)
  ) {
    return true;
  }

  return false;
};

const EXPLICIT_VEHICLE_MATCHERS: Array<{ regex: RegExp; vehicleId: string; sciFi?: boolean }> = [
  { regex: /\bfoguete\b/i, vehicleId: 'foguete_deitado', sciFi: true },
  { regex: /\bnave|disco\s+voador|ovni\b/i, vehicleId: 'nave_disco', sciFi: true },
  { regex: /\b(rover|jipe\s+lunar)\b/i, vehicleId: 'rover_lunar', sciFi: true },
  { regex: /\b(bicicleta|bike|pedalar)\b/i, vehicleId: 'bicicleta_vermelha' },
  { regex: /\btriciclo\b/i, vehicleId: 'triciclo_colorido' },
  { regex: /\bpatinete\b/i, vehicleId: 'patinete_amarelo' },
  { regex: /\bskate\b/i, vehicleId: 'skate_madeira' },
  { regex: /\bcarrinho\s+de\s+rolim[ãa]\b/i, vehicleId: 'carrinho_rolima' },
  { regex: /\bcarrinho\s+de\s+corrida|corrida\s+de\s+carro\b/i, vehicleId: 'carrinho_corrida' },
  { regex: /\bônibus|onibus\b/i, vehicleId: 'onibus_aberto' },
  { regex: /\bcarruagem\b/i, vehicleId: 'carruagem_aberta' },
  { regex: /\bbalão|balao\b/i, vehicleId: 'balao_ar_quente' },
  { regex: /\btapete\s+voador|tapete\s+mágico|tapete\s+magico\b/i, vehicleId: 'tapete_voador' },
  { regex: /\bnuvem\s+arco[-\s]?[íi]ris\b/i, vehicleId: 'nuvem_arco_iris' },
  { regex: /\b(montar|subir|andar|viajar)\s+(na|em\s+uma|em)\s+nuvem\b/i, vehicleId: 'nuvem_fofa' },
  { regex: /\b(dragão|dragao)\b.*\b(montar|voar|subir|carregar)\b|\bvoar\s+no\s+drag[ãa]o\b/i, vehicleId: 'dragao_filhote' },
];

const detectBridgeHint = (text: string): BridgeEffectHint | undefined => {
  if (/\bbolhas?\b/i.test(text)) return 'bubbles';
  if (/\bfolhas?\b/i.test(text)) return 'leaf';
  if (/\btartarugas?\b/i.test(text)) return 'turtle';
  if (/\bbarco|canoa|bote|jangada\b/i.test(text)) return 'boat';
  return undefined;
};

/**
 * Checks whether a given vehicle ID is coherent with the story's universe.
 * Strictly blocks futuristic/space vehicles in nature/forest/animal/river stories.
 */
export const isVehicleAllowedInStoryWorld = (
  vehicleId: string,
  storyTheme: string,
  sceneText: string
): boolean => {
  const combined = `${storyTheme} ${sceneText}`;
  const isNatureWorld = NATURE_WORLD_REGEX.test(combined);
  const isSciFiWorld = SCI_FI_WORLD_REGEX.test(storyTheme);

  if (SCI_FI_VEHICLE_IDS.has(vehicleId)) {
    // Allow sci-fi vehicles ONLY when the story theme itself is sci-fi/space
    if (isNatureWorld && !isSciFiWorld) return false;
    return isSciFiWorld;
  }
  return true;
};

/**
 * Resolves a vehicle ONLY if the current turn/text explicitly justifies using it.
 * Never adds random decorative vehicles to ordinary dialogue turns.
 */
export const resolveJustifiedVehicle = (
  turnText: string,
  storyTheme: string,
  sceneText: string
): string | undefined => {
  for (const matcher of EXPLICIT_VEHICLE_MATCHERS) {
    if (matcher.regex.test(turnText)) {
      if (isVehicleAllowedInStoryWorld(matcher.vehicleId, storyTheme, sceneText)) {
        return matcher.vehicleId;
      }
    }
  }
  return undefined;
};

const getSpeakerId = (turn: DialogueTurn): string =>
  turn.speakerType === 'narrator'
    ? 'narrator'
    : turn.avatarId || turn.speakerName.trim().toLowerCase();

/**
 * Builds a deterministic, zero-extra-API-call Event-Driven Narrative Plan
 * for every turn (or legacy chapter) in a story.
 *
 * Enforces:
 *  - Cause -> Decision -> Action ordering (e.g., river crossing waits until the answer turn)
 *  - Proportional phone-legible scale (16:9 wide ~0.38, medium ~0.50, closeup ~0.66)
 *  - Grounded static acting instead of relentless miniature scrolling
 *  - Strict thematic vehicle filtering (no rockets/neon skates in nature stories)
 *  - Hidden microphones & offscreen narrator unless explicitly justified by the script
 */
export const buildStoryNarrativePlan = (
  chapters: StoryChapter[],
  storyTheme: string = '',
  aspectRatio: '16:9' | '9:16' = '16:9'
): Map<string, NarrativeEvent> => {
  const plan = new Map<string, NarrativeEvent>();
  const isPortrait = aspectRatio === '9:16';

  // Ground anchor kept above the subtitle band while preserving strong mid-frame presence
  const baseGroundY = isPortrait ? 0.72 : 0.80;
  // Balanced cinematic proportions (clearly readable on phones without excessive crop)
  const wideScale = isPortrait ? 0.30 : 0.38;
  const mediumScale = isPortrait ? 0.39 : 0.50;
  const closeupScale = isPortrait ? 0.46 : 0.66;

  chapters.forEach((chapter, sceneIndex) => {
    const turns = chapter.dialogueTurns || [];
    const sceneContext = `${chapter.title || ''} ${chapter.text || ''} ${chapter.visualDescription || ''}`;
    const hasWaterInScene = OBSTACLE_WATER_REGEX.test(sceneContext);
    const isNatureScene = NATURE_WORLD_REGEX.test(`${storyTheme} ${sceneContext}`);
    const foregroundGrounding: ForegroundGrounding = isNatureScene
      ? 'foliage'
      : hasWaterInScene
      ? 'water_mist'
      : 'none';

    // Pre-collect ordered unique character participants in this scene for crisp dialogue turn-taking
    const sceneCastOrder: Array<{ id: string; name: string }> = [];
    for (const t of turns) {
      if (t.speakerType !== 'character') continue;
      const cid = getSpeakerId(t);
      if (!sceneCastOrder.some((c) => c.id === cid)) {
        sceneCastOrder.push({ id: cid, name: t.speakerName });
      }
    }

    // Per-scene narrative state machine (tracks obstacle -> question -> decision -> crossing)
    let waterQuestionAsked = false;
    let waterDecisionKey: string | undefined;
    let waterBridgeHint: BridgeEffectHint | undefined;
    let waterCrossed = false;
    const activeCharSlots = new Map<string, number>();

    const assignSlotX = (speakerId: string, preferredSide: 'left' | 'right' | 'center'): number => {
      if (activeCharSlots.has(speakerId)) {
        return activeCharSlots.get(speakerId)!;
      }
      const existingCount = activeCharSlots.size;
      let x = preferredSide === 'left' ? 0.28 : preferredSide === 'right' ? 0.72 : 0.5;
      if (existingCount === 1 && preferredSide === 'center') x = 0.70;
      else if (existingCount === 1 && Math.abs(Array.from(activeCharSlots.values())[0] - x) < 0.18) {
        x = x < 0.5 ? 0.70 : 0.30;
      } else if (existingCount >= 2 && Array.from(activeCharSlots.values()).some((v) => Math.abs(v - x) < 0.12)) {
        x = 0.50 + (existingCount % 2 === 0 ? -0.14 : 0.14);
      }
      activeCharSlots.set(speakerId, x);
      return x;
    };

    if (turns.length === 0) {
      // Legacy chapter fallback (single narration turn)
      const text = chapter.text || '';
      const isQuestion = QUESTION_REGEX.test(text);
      const isMic = MIC_JUSTIFIED_REGEX.test(text) || MIC_JUSTIFIED_REGEX.test(storyTheme);
      const isBook = BOOK_JUSTIFIED_REGEX.test(text);

      plan.set(`${sceneIndex}:legacy`, {
        key: `${sceneIndex}:legacy`,
        sceneIndex,
        turnIndex: -1,
        beat: isQuestion ? 'question' : sceneIndex === 0 ? 'setup' : 'action',
        shotType: 'wide',
        action: 'narrator_offscreen',
        speakerType: 'narrator',
        speakerId: 'narrator',
        speakerName: 'Narrador',
        text,
        direction: 'ltr',
        startAnchorX: 0.5,
        targetAnchorX: 0.5,
        groundYRatio: baseGroundY,
        scaleRatio: wideScale,
        allowedToCross: false,
        useVehicle: false,
        showMicrophone: isMic,
        showNarratorBook: isBook,
        cameraZoomStart: 1.0,
        cameraZoomEnd: sceneIndex % 2 === 0 ? 1.06 : 1.04,
        cameraFocusX: sceneIndex % 2 === 0 ? 0.48 : 0.52,
        cameraFocusY: 0.5,
        calmCamera: true,
        backgroundBlurPx: 0,
        backgroundDimAlpha: 0,
        foregroundGrounding,
        contactShadowAlpha: 0.36,
        contactShadowScale: 1.0,
        pauseHoldSec: 0.35,
        keepOnEnter: false,
        keepOnExit: false,
      });
      return;
    }

    turns.forEach((turn, turnIndex) => {
      const key = `${sceneIndex}:${turnIndex}`;
      const text = turn.text || '';
      const speakerId = getSpeakerId(turn);
      const prevTurn = turnIndex > 0 ? turns[turnIndex - 1] : undefined;
      const nextTurn = turnIndex < turns.length - 1 ? turns[turnIndex + 1] : undefined;
      const keepOnEnter = Boolean(prevTurn && getSpeakerId(prevTurn) === speakerId);
      const keepOnExit = Boolean(nextTurn && getSpeakerId(nextTurn) === speakerId);

      const isRhetoricalSuggestion = RHETORICAL_SUGGESTION_REGEX.test(text);
      const isQuestion = QUESTION_REGEX.test(text) && !isRhetoricalSuggestion;
      const mentionsWater = OBSTACLE_WATER_REGEX.test(text) || hasWaterInScene;
      const turnBridgeHint = detectBridgeHint(text);
      const isDecisionText =
        DECISION_ANSWER_REGEX.test(text) ||
        isRhetoricalSuggestion ||
        Boolean(turnBridgeHint && waterQuestionAsked && !isQuestion);

      const showMicrophone =
        MIC_JUSTIFIED_REGEX.test(text) || MIC_JUSTIFIED_REGEX.test(storyTheme);
      const showNarratorBook =
        turn.speakerType === 'narrator' && BOOK_JUSTIFIED_REGEX.test(text);

      // Narrator defaults strictly to offscreen voiceover (zero distracting flying book!)
      if (turn.speakerType === 'narrator') {
        const beat: NarrativeBeatType =
          turnIndex === 0
            ? 'setup'
            : turnIndex === turns.length - 1
            ? 'transition'
            : waterQuestionAsked && !waterDecisionKey
            ? 'pause'
            : 'action';

        // Narrator establishing shot is wide and calm
        plan.set(key, {
          key,
          sceneIndex,
          turnIndex,
          beat,
          shotType: turnIndex === 0 ? 'wide' : 'medium',
          action: 'narrator_offscreen',
          speakerType: 'narrator',
          speakerId: 'narrator',
          speakerName: turn.speakerName || 'Narrador',
          text,
          direction: 'ltr',
          startAnchorX: 0.5,
          targetAnchorX: 0.5,
          groundYRatio: baseGroundY,
          scaleRatio: wideScale,
          requiresDecisionKey: waterDecisionKey,
          allowedToCross: false,
          bridgeEffectHint: waterBridgeHint,
          useVehicle: false,
          showMicrophone: false,
          showNarratorBook,
          cameraZoomStart: turnIndex === 0 ? 1.0 : 1.02,
          cameraZoomEnd: turnIndex === 0 ? 1.07 : 1.05,
          cameraFocusX: 0.5,
          cameraFocusY: 0.48,
          calmCamera: true,
          backgroundBlurPx: 0,
          backgroundDimAlpha: 0.04,
          foregroundGrounding,
          contactShadowAlpha: 0.25,
          contactShadowScale: 1.0,
          pauseHoldSec: 0.3,
          keepOnEnter,
          keepOnExit,
        });
        return;
      }

      // Character event state resolution
      let beat: NarrativeBeatType = 'action';
      let shotType: NarrativeShotType = 'medium';
      let action: NarrativeActionType = keepOnEnter ? 'stand_talk' : 'enter_and_stop';
      let allowedToCross = false;
      let requiresDecisionKey: string | undefined;
      let bridgeEffectHint: BridgeEffectHint | undefined;

      const preferredSide: 'left' | 'right' | 'center' =
        hasWaterInScene && !waterDecisionKey
          ? 'left'
          : activeCharSlots.size % 2 === 0
          ? 'left'
          : 'right';

      let targetAnchorX = assignSlotX(speakerId, preferredSide);
      let startAnchorX = keepOnEnter
        ? targetAnchorX
        : preferredSide === 'left'
        ? Math.max(0.06, targetAnchorX - 0.16)
        : Math.min(0.94, targetAnchorX + 0.16);
      let direction: 'ltr' | 'rtl' = startAnchorX <= targetAnchorX ? 'ltr' : 'rtl';
      let scaleRatio = mediumScale;
      let cameraZoomStart = 1.02;
      let cameraZoomEnd = 1.06;
      let cameraFocusX = targetAnchorX;
      let cameraFocusY = 0.54;
      let pauseHoldSec = 0.25;

      // Vehicle ONLY when explicitly justified & allowed in story world
      const justifiedVehicle = resolveJustifiedVehicle(text, storyTheme, sceneContext);
      let useVehicle = Boolean(justifiedVehicle);
      let vehicleId = justifiedVehicle;

      if (isQuestion && mentionsWater) {
        // RULE 1: River question holds the character on the LEFT bank — NEVER crosses yet!
        waterQuestionAsked = true;
        beat = 'question';
        shotType = 'medium';
        action = keepOnEnter ? 'think_pause' : 'enter_and_stop';
        allowedToCross = false;
        targetAnchorX = 0.28;
        activeCharSlots.set(speakerId, targetAnchorX);
        startAnchorX = keepOnEnter ? 0.28 : 0.12;
        direction = 'ltr';
        scaleRatio = mediumScale;
        cameraZoomStart = 1.02;
        cameraZoomEnd = 1.08;
        cameraFocusX = 0.36;
        cameraFocusY = 0.52;
        pauseHoldSec = 0.5;
        useVehicle = false;
        vehicleId = undefined;
      } else if (isQuestion) {
        // Genuine doubt/question slows down, holds position and frames the speaker clearly
        beat = 'question';
        shotType = 'closeup';
        action = keepOnEnter ? 'think_pause' : 'enter_and_stop';
        scaleRatio = closeupScale;
        cameraZoomStart = 1.04;
        cameraZoomEnd = 1.09;
        pauseHoldSec = 0.45;
      } else if (isRhetoricalSuggestion && !hasWaterInScene) {
        // Solution/suggestion phrased with "?" (e.g. "Que tal usarmos essa tampinha?") -> decision beat, NO "?" cue!
        beat = 'decision';
        shotType = 'medium';
        action = 'stand_talk';
        scaleRatio = mediumScale + 0.02;
        cameraZoomStart = 1.02;
        cameraZoomEnd = 1.06;
        pauseHoldSec = 0.28;
      } else if (waterQuestionAsked && !waterDecisionKey && isDecisionText) {
        // RULE 2: Decision turn authorizes crossing! Uses matching prop (e.g., bubbles / leaf / turtle / boat)
        waterDecisionKey = key;
        waterBridgeHint = turnBridgeHint;
        waterCrossed = true;
        beat = 'decision';
        shotType = 'medium';
        action = 'cross_water';
        allowedToCross = true;
        requiresDecisionKey = key;
        bridgeEffectHint = turnBridgeHint;
        startAnchorX = 0.28;
        targetAnchorX = 0.72;
        activeCharSlots.set(speakerId, targetAnchorX);
        direction = 'ltr';
        scaleRatio = mediumScale;
        cameraZoomStart = 1.01;
        cameraZoomEnd = 1.06;
        cameraFocusX = 0.52;
        cameraFocusY = 0.52;
        pauseHoldSec = 0.35;

        // If decision explicitly chooses turtle/leaf from 3D library, use it coherently
        if (turnBridgeHint === 'turtle') {
          useVehicle = true;
          vehicleId = 'tartaruga_amiga';
        } else if (turnBridgeHint === 'leaf') {
          useVehicle = true;
          vehicleId = 'folha_voadora';
        } else {
          // Bubbles or boat crossing uses clean custom bubble stepping (zero rocket/skate!)
          useVehicle = false;
          vehicleId = undefined;
        }
      } else if (waterQuestionAsked && !waterDecisionKey) {
        // Still waiting for the answer — hold on left bank (no premature crossing!)
        beat = 'pause';
        shotType = 'reaction';
        action = 'think_pause';
        allowedToCross = false;
        targetAnchorX = 0.30;
        startAnchorX = 0.30;
        direction = 'ltr';
        scaleRatio = mediumScale;
        pauseHoldSec = 0.4;
        useVehicle = false;
        vehicleId = undefined;
      } else if (waterDecisionKey && !waterCrossed && hasWaterInScene) {
        // Continuation after decision: cross smoothly to the right bank
        waterCrossed = true;
        beat = 'action';
        shotType = 'medium';
        action = 'cross_water';
        allowedToCross = true;
        requiresDecisionKey = waterDecisionKey;
        bridgeEffectHint = waterBridgeHint;
        startAnchorX = 0.28;
        targetAnchorX = 0.72;
        activeCharSlots.set(speakerId, targetAnchorX);
        direction = 'ltr';
        cameraFocusX = 0.52;
      } else if (useVehicle && vehicleId) {
        // Explicit, world-compatible vehicle journey
        beat = 'action';
        shotType = 'wide';
        action = 'ride_vehicle';
        startAnchorX = 0.14;
        targetAnchorX = 0.82;
        activeCharSlots.set(speakerId, targetAnchorX);
        direction = 'ltr';
        scaleRatio = wideScale;
        cameraZoomStart = 1.0;
        cameraZoomEnd = 1.05;
        cameraFocusX = 0.5;
      } else if (CELEBRATE_REGEX.test(text)) {
        beat = 'result';
        shotType = 'medium';
        action = 'celebrate';
        startAnchorX = targetAnchorX;
        scaleRatio = mediumScale + 0.02;
        cameraZoomStart = 1.03;
        cameraZoomEnd = 1.07;
      } else if (turnIndex === 0) {
        beat = 'setup';
        shotType = 'medium';
        action = 'enter_and_stop';
      } else {
        beat = turnIndex === turns.length - 1 ? 'result' : 'action';
        shotType = text.length < 75 ? 'closeup' : 'medium';
        action = keepOnEnter ? 'stand_talk' : 'enter_and_stop';
        scaleRatio = shotType === 'closeup' ? closeupScale : mediumScale;
      }

      // Compute simultaneous listener slot(s) for crystal-clear turn-taking
      // (shows up to 1 primary dialogue partner so screen never feels crowded on mobile)
      const listeners: ListenerSlot[] = [];
      const otherChar = sceneCastOrder.find((c) => c.id !== speakerId);
      if (otherChar && action !== 'ride_vehicle') {
        let listenerAnchorX: number;
        if (hasWaterInScene && !waterDecisionKey) {
          // Before decision: listener MUST ALSO wait on the left bank (never across the river!)
          listenerAnchorX = targetAnchorX >= 0.28 ? Math.max(0.12, targetAnchorX - 0.16) : 0.42;
        } else if (action === 'cross_water') {
          // During crossing: listener watches attentively from the left bank
          listenerAnchorX = 0.17;
        } else if (shotType === 'closeup') {
          // Gentle opposite-side presence behind/beside during closeups
          listenerAnchorX = targetAnchorX <= 0.5 ? 0.74 : 0.26;
        } else {
          // Classic balanced dialogue framing (~0.28 left / ~0.72 right)
          listenerAnchorX = targetAnchorX <= 0.5 ? 0.72 : 0.28;
        }
        if (Math.abs(listenerAnchorX - targetAnchorX) >= 0.139) {
          listeners.push({
            avatarId: otherChar.id,
            speakerName: otherChar.name,
            anchorX: Number(listenerAnchorX.toFixed(3)),
            scaleRatio: Number((Math.min(mediumScale, scaleRatio * 0.86)).toFixed(3)),
            facingSign: listenerAnchorX < targetAnchorX ? 1 : -1,
          });
        }
      }

      // Zero-cost depth-of-field blur & dim on focus shots (closeup / question / reaction)
      const backgroundBlurPx =
        shotType === 'closeup' ? 3.5 : beat === 'question' || beat === 'pause' ? 2.0 : 0;
      const backgroundDimAlpha =
        shotType === 'closeup' ? 0.24 : beat === 'question' || beat === 'pause' ? 0.14 : 0.06;

      plan.set(key, {
        key,
        sceneIndex,
        turnIndex,
        beat,
        shotType,
        action,
        speakerType: 'character',
        speakerId,
        speakerName: turn.speakerName,
        text,
        direction,
        startAnchorX,
        targetAnchorX,
        groundYRatio: baseGroundY,
        scaleRatio,
        listeners,
        requiresDecisionKey,
        allowedToCross,
        bridgeEffectHint,
        useVehicle,
        vehicleId,
        showMicrophone,
        showNarratorBook: false,
        cameraZoomStart,
        cameraZoomEnd,
        cameraFocusX,
        cameraFocusY,
        calmCamera: true,
        backgroundBlurPx,
        backgroundDimAlpha,
        foregroundGrounding,
        contactShadowAlpha: action === 'cross_water' && bridgeEffectHint === 'bubbles' ? 0.24 : 0.44,
        contactShadowScale: 1.0,
        pauseHoldSec,
        showQuestionCue: beat === 'question' && !allowedToCross && !isRhetoricalSuggestion,
        keepOnEnter,
        keepOnExit,
      });
    });
  });

  return plan;
};

/**
 * Lightweight, zero-API-call pre-export direction audit.
 * Flags premature actions, unjustified/incompatible vehicles, tiny scales,
 * competing overlays (mic/book), and missing character identities.
 */
export const auditStoryDirection = (
  plan: Map<string, NarrativeEvent>,
  chapters: StoryChapter[],
  storyTheme: string = '',
  avatars: Avatar[] = []
): DirectionAuditResult => {
  const issues: DirectionIssue[] = [];
  const avatarIdSet = new Set(avatars.map((a) => a.id));
  const avatarNameSet = new Set(avatars.map((a) => a.name.trim().toLowerCase()));

  let vehicleEvents = 0;
  let micEvents = 0;
  let bookEvents = 0;
  let waterCrossings = 0;
  let guardedQuestions = 0;

  const events = Array.from(plan.values());
  const seenKeys = new Set<string>();

  for (const ev of events) {
    const sceneText = chapters[ev.sceneIndex]?.text || '';
    if (ev.beat === 'question' && !ev.allowedToCross) guardedQuestions++;
    if (ev.action === 'cross_water') waterCrossings++;
    if (ev.useVehicle && ev.vehicleId) vehicleEvents++;
    if (ev.showMicrophone) micEvents++;
    if (ev.showNarratorBook) bookEvents++;

    // 1. Premature crossing/action before justifying decision
    if (ev.action === 'cross_water' && (!ev.allowedToCross || !ev.requiresDecisionKey)) {
      issues.push({
        code: 'premature_action',
        severity: 'error',
        eventKey: ev.key,
        sceneIndex: ev.sceneIndex,
        message: `Cena ${ev.sceneIndex + 1}: travessia iniciada antes da resposta/decisão na fala.`,
      });
    }
    if (ev.requiresDecisionKey && ev.requiresDecisionKey !== ev.key && !seenKeys.has(ev.requiresDecisionKey)) {
      issues.push({
        code: 'premature_action',
        severity: 'error',
        eventKey: ev.key,
        sceneIndex: ev.sceneIndex,
        message: `Cena ${ev.sceneIndex + 1}: ação depende da decisão (${ev.requiresDecisionKey}), que ainda não aconteceu.`,
      });
    }

    // 2. Unjustified or thematically incompatible vehicle
    if (ev.useVehicle && ev.vehicleId && !isVehicleAllowedInStoryWorld(ev.vehicleId, storyTheme, sceneText)) {
      issues.push({
        code: 'unjustified_vehicle',
        severity: 'error',
        eventKey: ev.key,
        sceneIndex: ev.sceneIndex,
        message: `Cena ${ev.sceneIndex + 1}: veículo "${ev.vehicleId}" incompatível com o universo da história.`,
      });
    }

    // 3. Abrupt teleport across screen without movement/transition action
    const travelDist = Math.abs(ev.targetAnchorX - ev.startAnchorX);
    if (travelDist > 0.6 && ev.action === 'stand_talk') {
      issues.push({
        code: 'missing_transition',
        severity: 'warning',
        eventKey: ev.key,
        sceneIndex: ev.sceneIndex,
        message: `Cena ${ev.sceneIndex + 1}: mudança brusca de posição sem transição animada.`,
      });
    }

    // 4. Character too small for phone readability (medium/closeup target >= 0.24)
    if (
      ev.speakerType === 'character' &&
      (ev.shotType === 'medium' || ev.shotType === 'closeup') &&
      ev.scaleRatio < 0.24
    ) {
      issues.push({
        code: 'character_too_small',
        severity: 'warning',
        eventKey: ev.key,
        sceneIndex: ev.sceneIndex,
        message: `Cena ${ev.sceneIndex + 1}: personagem pequeno demais (${Math.round(ev.scaleRatio * 100)}%) para tela de celular.`,
      });
    }

    // 5. Clutter check (microphone or book competing with scene)
    if (ev.showMicrophone && !MIC_JUSTIFIED_REGEX.test(`${ev.text} ${storyTheme}`)) {
      issues.push({
        code: 'visual_clutter',
        severity: 'warning',
        eventKey: ev.key,
        sceneIndex: ev.sceneIndex,
        message: `Cena ${ev.sceneIndex + 1}: microfone visível sem função narrativa na fala.`,
      });
    }
    if (ev.showNarratorBook && !BOOK_JUSTIFIED_REGEX.test(ev.text)) {
      issues.push({
        code: 'visual_clutter',
        severity: 'warning',
        eventKey: ev.key,
        sceneIndex: ev.sceneIndex,
        message: `Cena ${ev.sceneIndex + 1}: livro-locutor exibido sem função narrativa na fala.`,
      });
    }
    if (ev.listeners && ev.listeners.length > 0) {
      for (const listener of ev.listeners) {
        if (Math.abs(listener.anchorX - ev.targetAnchorX) < 0.139) {
          issues.push({
            code: 'visual_clutter',
            severity: 'warning',
            eventKey: ev.key,
            sceneIndex: ev.sceneIndex,
            message: `Cena ${ev.sceneIndex + 1}: ouvinte "${listener.speakerName}" muito próximo do falante (sobreposição).`,
          });
        }
      }
    }

    // 6. Identity consistency check
    if (
      ev.speakerType === 'character' &&
      avatars.length > 0 &&
      !avatarIdSet.has(ev.speakerId) &&
      !avatarNameSet.has(ev.speakerName.trim().toLowerCase())
    ) {
      issues.push({
        code: 'identity_mismatch',
        severity: 'warning',
        eventKey: ev.key,
        sceneIndex: ev.sceneIndex,
        message: `Cena ${ev.sceneIndex + 1}: personagem "${ev.speakerName}" não corresponde a um avatar salvo no elenco.`,
      });
    }

    seenKeys.add(ev.key);
  }

  return {
    ok: !issues.some((i) => i.severity === 'error'),
    issues,
    summary: {
      totalEvents: events.length,
      vehicleEvents,
      micEvents,
      bookEvents,
      waterCrossings,
      guardedQuestions,
    },
  };
};

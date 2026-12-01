import { fastDeepClone } from './cloneState';
import {
  TileShape,
  RectanglePattern,
  SavedProjectData,
  ViewSettingsState,
  FoldLine,
} from '../types';

/**
 * Canonical list of persisted project state keys across all store slices.
 * Add any new persisted project property here so Cloud Auto-Save, Cloud Save,
 * Save As, Local JSON Export/Import, Undo/Redo, and Shared Links stay in sync.
 */
export const PROJECT_STATE_KEYS = [
  // Project identity & sharing visibility
  'projectName',
  'publicShowQuantities',
  'publicShowPricing',
  'before_splat_url',
  'after_splat_url',

  // 2D wall geometry & drafting
  'wallWidth',
  'wallHeight',
  'wallVertices',
  'unit',
  'wallExtensions',
  'activeWallExtensionId',
  'wallBoundaryShape',
  'wallArchHeight',
  'wallActiveArches',
  'wallArchDepth',
  'wallAngle',
  'wallBorder',
  'foldLines',
  'layoutFoldType',
  'canvasLabels',
  'stitches',
  'anchoredRegionCenter',
  'isPainted',
  'isBlankCanvasMode',
  'activePresetId',

  // Tile, pattern & material specs
  'shape',
  'tileWidth',
  'tileHeight',
  'pattern',
  'groutWidth',
  'groutColor',
  'angle',
  'tileName',
  'tileColors',
  'colorPattern',
  'tilesPerStripe',
  'compositeColors',
  'colorVariation',
  'tileFinish',
  'offsetX',
  'offsetY',
  'mainShapeSettings',
  'activeCustomPattern',
  'uploadedSvgText',
  'patternAccentColor',
  'flatsketVerticalRows',
  'flatsketHorizontalRows',
  'basketWeaveMultiplier',
  'isPicket',
  'picketLength',
  'tileColorOverrides',
  'activeBrushColorIndex',
  'materialTexture',
  'disableColorWithTexture',
  'textureOpacity',
  'textureScale',
  'textureScaleRandom',
  'textureRotationMode',
  'textureRotationAngle',

  // Sub-areas (accents, niches, benches, cutouts, slabs)
  'subAreas',
  'activeSubAreaId',

  // Photo overlay & view settings
  'viewSettings',
  'angleDisplayMode',
  'showAccentDistances',
  'enableRealisticDepth',
  'backgroundImage',
  'isBgUnlocked',
  'bgScale',
  'bgOffsetX',
  'bgOffsetY',
  'tileOpacity',
  'bgOpacity',
  'exportPhotoBg',

  // 3D room environment & scene objects
  'roomDimensions',
  'roomColors',
  'layoutTransform',
  'sceneObjects',
  'activeObjectId',
  'floorY',
  'backWallZ',
  'leftWallX',
  'rightWallX',
  'ceilingY',

  // Quantities, notes & integrations
  'soldAsMosaic',
  'mosaicWidth',
  'mosaicHeight',
  'overage',
  'reuseCuts',
  'hasNotes',
  'notes',
  'purchasingSettings',
  'linkedSubfloorProjectId',
  'integrationData',
] as const;

export type ProjectStateKey = (typeof PROJECT_STATE_KEYS)[number];

/**
 * Ephemeral selection/UI keys that are included in saved snapshots for UX continuity
 * but should NOT by themselves trigger a background cloud auto-save when clicked.
 */
const EPHEMERAL_SELECTION_KEYS = new Set<ProjectStateKey>([
  'activeSubAreaId',
  'activeWallExtensionId',
  'activeObjectId',
  'activeBrushColorIndex',
]);

/**
 * Subset of canonical project keys watched by auto-save for meaningful design changes.
 */
export const AUTO_SAVE_WATCHED_KEYS: readonly ProjectStateKey[] = PROJECT_STATE_KEYS.filter(
  (key) => !EPHEMERAL_SELECTION_KEYS.has(key)
);

export const VALID_TILE_SHAPES: readonly TileShape[] = [
  'rectangle',
  'hexagon',
  'round',
  'diamond',
  'chevron',
  'octagon_dot',
  'octagon',
  'triangle',
  'scallop',
  'pebble',
  'star',
  'cross',
  'custom_polygon',
];

export const VALID_RECTANGLE_PATTERNS: readonly RectanglePattern[] = [
  'stack',
  'running_50',
  'third_33',
  'herringbone',
  'basket_weave',
  'versailles',
  '3d_cube',
  'star_lattice',
  'plank',
  'custom_json',
  'flatsket',
];

const VALID_WALL_BOUNDARY_SHAPES = ['rectangle', 'arch', 'oval', 'custom_arches'] as const;

export const DEFAULT_VIEW_SETTINGS: ViewSettingsState = {
  canvas: {
    showNodes: true,
    showDimensions: true,
    showAngles: true,
    showLabels: true,
    showFoldLines: true,
    showTextures: false,
  },
  pdf: {
    disableTileColor: false,
    showQuantities: true,
    showAngles: true,
    showPricesOnPdf: true,
    pdfLayoutMode: 'auto',
  },
  render: {
    enableReflection: false,
  },
};

export interface SerializeProjectOptions {
  /** Override the serialized projectName (e.g., for Save As or New Project). */
  projectNameOverride?: string;
  /** Deep-clone nested objects/arrays (recommended for undo/redo snapshots). Defaults to false. */
  deepClone?: boolean;
  /** Include lightweight render camera metadata (used by local JSON export). */
  includeRenderMetadata?: boolean;
  /** Include current 2D canvas zoom level (used by local JSON export). */
  includeZoom?: boolean;
}

export interface HydrateProjectOptions {
  /** Clamp numeric dimensions to safe bounds (recommended for untrusted file/JSON imports). */
  clampDimensions?: boolean;
  /** Fallback project name if missing from payload. */
  fallbackProjectName?: string;
}

function clampSafeDimension(val: unknown, fallback: number): number {
  const num = Number(val);
  return Number.isNaN(num) ? fallback : Math.min(2000, Math.max(0.1, num));
}

function normalizeFoldLines(foldLines: unknown, layoutFoldType: 'inward' | 'outward'): FoldLine[] {
  const defaultAngle = layoutFoldType === 'outward' ? -90 : 90;
  if (!Array.isArray(foldLines)) return [];
  return foldLines.map((f: any) => ({
    ...f,
    foldAngle: f?.foldAngle !== undefined && f?.foldAngle !== null ? f.foldAngle : defaultAngle,
  }));
}

/**
 * O(N) strict reference-equality check across watched project keys.
 * Avoids running JSON.stringify over megabytes of state on every render.
 */
export function hasProjectStateChanged(
  prevState: Record<string, any>,
  nextState: Record<string, any>,
  keys: readonly ProjectStateKey[] = AUTO_SAVE_WATCHED_KEYS
): boolean {
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (prevState[key] !== nextState[key]) {
      return true;
    }
  }
  return false;
}

/**
 * Produces a complete, canonical `version: '1.0'` project payload from the store state.
 */
export function serializeProjectState(
  state: Record<string, any>,
  options: SerializeProjectOptions = {}
): SavedProjectData {
  const {
    projectNameOverride,
    deepClone = false,
    includeRenderMetadata = false,
    includeZoom = false,
  } = options;

  const maybeClone = <T>(val: T): T => {
    if (!deepClone || val === null || typeof val !== 'object') {
      return val;
    }
    return fastDeepClone(val);
  };

  const resolvedLayoutFoldType: 'inward' | 'outward' =
    state.layoutFoldType === 'outward' ? 'outward' : 'inward';
  const tileDotColor = state.compositeColors?.secondary || state.tileDotColor || '#334155';
  const tileSpecular = state.viewSettings?.render?.enableReflection ?? false;

  const payload: SavedProjectData = {
    version: '1.0',
    projectName: projectNameOverride ?? state.projectName ?? 'Untitled Project',
    publicShowQuantities: state.publicShowQuantities ?? false,
    publicShowPricing: state.publicShowPricing ?? false,
    before_splat_url: state.before_splat_url ?? null,
    after_splat_url: state.after_splat_url ?? null,

    // 2D wall geometry & drafting
    wallWidth: state.wallWidth,
    wallHeight: state.wallHeight,
    wallVertices: maybeClone(state.wallVertices ?? []),
    unit: state.unit,
    wallExtensions: maybeClone(state.wallExtensions ?? []),
    activeWallExtensionId: state.activeWallExtensionId ?? null,
    wallBoundaryShape: state.wallBoundaryShape ?? 'rectangle',
    wallArchHeight: state.wallArchHeight ?? 0,
    wallActiveArches: maybeClone(
      state.wallActiveArches ?? { top: true, bottom: false, left: false, right: false }
    ),
    wallArchDepth: state.wallArchDepth ?? 0,
    wallAngle: state.wallAngle ?? 0,
    wallBorder: maybeClone(state.wallBorder ?? null),
    layoutFoldType: resolvedLayoutFoldType,
    foldLines: normalizeFoldLines(maybeClone(state.foldLines ?? []), resolvedLayoutFoldType),
    canvasLabels: maybeClone(state.canvasLabels ?? []),
    stitches: maybeClone(state.stitches ?? []),
    anchoredRegionCenter: maybeClone(state.anchoredRegionCenter ?? null),
    isPainted: Boolean(state.isPainted),
    isBlankCanvasMode: Boolean(state.isBlankCanvasMode),
    activePresetId: state.activePresetId ?? null,

    // Tile, pattern & material specs
    shape: state.shape,
    tileWidth: state.tileWidth,
    tileHeight: state.tileHeight,
    pattern: state.pattern,
    groutWidth: state.groutWidth,
    groutColor: state.groutColor,
    angle: state.angle,
    tileName: state.tileName,
    tileColors: maybeClone(state.tileColors ?? []),
    colorPattern: state.colorPattern,
    tilesPerStripe: state.tilesPerStripe,
    tileDotColor,
    compositeColors: maybeClone(state.compositeColors ?? { secondary: tileDotColor }),
    colorVariation: state.colorVariation,
    tileFinish: state.tileFinish || 'glossy',
    offsetX: state.offsetX,
    offsetY: state.offsetY,
    mainShapeSettings: maybeClone(state.mainShapeSettings ?? {}),
    activeCustomPattern: maybeClone(state.activeCustomPattern ?? null),
    uploadedSvgText: state.uploadedSvgText ?? null,
    patternAccentColor: state.patternAccentColor ?? '#000000',
    flatsketVerticalRows: state.flatsketVerticalRows ?? 1,
    flatsketHorizontalRows: state.flatsketHorizontalRows ?? 3,
    basketWeaveMultiplier: state.basketWeaveMultiplier ?? 2,
    isPicket: state.isPicket ?? false,
    picketLength: state.picketLength ?? 8,
    tileColorOverrides: maybeClone(state.tileColorOverrides ?? {}),
    activeBrushColorIndex: state.activeBrushColorIndex ?? 1,
    materialTexture: state.materialTexture || 'none',
    disableColorWithTexture: state.disableColorWithTexture ?? false,
    textureOpacity: state.textureOpacity ?? 0.8,
    textureScale: state.textureScale ?? 1.0,
    textureScaleRandom: state.textureScaleRandom ?? false,
    textureRotationMode: state.textureRotationMode || 'random',
    textureRotationAngle: state.textureRotationAngle ?? 0,

    // Sub-areas
    subAreas: maybeClone(state.subAreas ?? []),
    activeSubAreaId: state.activeSubAreaId ?? null,

    // Photo overlay & view settings
    viewSettings: maybeClone(state.viewSettings ?? DEFAULT_VIEW_SETTINGS),
    tileSpecular,
    angleDisplayMode: state.angleDisplayMode,
    showAccentDistances: Boolean(state.showAccentDistances),
    enableRealisticDepth: state.enableRealisticDepth ?? true,
    backgroundImage: state.backgroundImage ?? null,
    isBgUnlocked: Boolean(state.isBgUnlocked),
    bgScale: state.bgScale ?? 1,
    bgOffsetX: state.bgOffsetX ?? 0,
    bgOffsetY: state.bgOffsetY ?? 0,
    tileOpacity: state.tileOpacity ?? 1,
    bgOpacity: state.bgOpacity ?? 1,
    exportPhotoBg: Boolean(state.exportPhotoBg),

    // 3D room environment & scene objects
    roomDimensions: maybeClone(state.roomDimensions ?? null),
    roomColors: maybeClone(state.roomColors ?? null),
    layoutTransform: maybeClone(state.layoutTransform ?? null),
    sceneObjects: maybeClone(state.sceneObjects ?? {}),
    activeObjectId: state.activeObjectId ?? null,
    floorY: state.floorY,
    backWallZ: state.backWallZ,
    leftWallX: state.leftWallX,
    rightWallX: state.rightWallX,
    ceilingY: state.ceilingY,

    // Quantities, notes & integrations
    soldAsMosaic: Boolean(state.soldAsMosaic),
    mosaicWidth: state.mosaicWidth,
    mosaicHeight: state.mosaicHeight,
    overage: state.overage,
    reuseCuts: Boolean(state.reuseCuts),
    hasNotes: Boolean(state.hasNotes),
    notes: state.notes ?? '',
    purchasingSettings: maybeClone(state.purchasingSettings ?? {}),
    linkedSubfloorProjectId: state.linkedSubfloorProjectId ?? null,
    integrationData: maybeClone(state.integrationData ?? null),
  };

  if (includeZoom && state.zoom !== undefined) {
    payload.zoom = state.zoom;
  }

  if (includeRenderMetadata && Array.isArray(state.generatedRenders)) {
    payload.generatedRenders = state.generatedRenders.map((render: any) => ({
      id: render.id,
      prompt: render.prompt,
      cameraPosition: render.cameraPosition,
      cameraTarget: render.cameraTarget,
      cameraFov: render.cameraFov,
    }));
  }

  return payload;
}

/**
 * Normalizes, validates, and migrates a raw project payload (from Supabase, local JSON,
 * shared link, or preset) into a clean partial store state object ready for a single atomic `set()`.
 */
export function hydrateProjectState(
  rawPayload: unknown,
  currentState: Record<string, any> = {},
  options: HydrateProjectOptions = {}
): Record<string, any> {
  let data: any = rawPayload;
  if (typeof rawPayload === 'string') {
    try {
      data = JSON.parse(rawPayload);
    } catch (err) {
      console.error('Failed to parse project payload:', err);
      return {};
    }
  }

  if (!data || typeof data !== 'object') {
    return {};
  }

  const { clampDimensions = false, fallbackProjectName } = options;
  const numOrClamp = (val: unknown, fallback: number): number => {
    if (clampDimensions) return clampSafeDimension(val, fallback);
    const n = Number(val);
    return Number.isNaN(n) ? fallback : n;
  };

  const updates: Record<string, any> = {};

  if (data.projectName !== undefined) {
    updates.projectName = String(data.projectName);
  } else if (fallbackProjectName !== undefined) {
    updates.projectName = fallbackProjectName;
  }

  // 2D wall geometry & drafting
  if (data.wallWidth !== undefined) updates.wallWidth = numOrClamp(data.wallWidth, 120);
  if (data.wallHeight !== undefined) updates.wallHeight = numOrClamp(data.wallHeight, 96);
  if (data.wallVertices !== undefined) {
    updates.wallVertices = fastDeepClone(data.wallVertices);
  } else if (updates.wallWidth !== undefined || updates.wallHeight !== undefined) {
    const w = updates.wallWidth ?? currentState.wallWidth ?? 96;
    const h = updates.wallHeight ?? currentState.wallHeight ?? 24;
    updates.wallVertices = [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
  }
  if (data.unit !== undefined) updates.unit = data.unit === 'cm' ? 'cm' : 'in';

  if (data.wallExtensions !== undefined) updates.wallExtensions = fastDeepClone(data.wallExtensions);
  if (data.activeWallExtensionId !== undefined) updates.activeWallExtensionId = data.activeWallExtensionId;
  if (data.wallBoundaryShape !== undefined) {
    updates.wallBoundaryShape = (VALID_WALL_BOUNDARY_SHAPES as readonly string[]).includes(data.wallBoundaryShape)
      ? data.wallBoundaryShape
      : 'rectangle';
  }
  if (data.wallArchHeight !== undefined) updates.wallArchHeight = Number(data.wallArchHeight) || 0;
  if (data.wallActiveArches !== undefined) updates.wallActiveArches = fastDeepClone(data.wallActiveArches);
  if (data.wallArchDepth !== undefined) updates.wallArchDepth = Number(data.wallArchDepth) || 0;
  if (data.wallAngle !== undefined) updates.wallAngle = Number(data.wallAngle) || 0;
  if (data.wallBorder !== undefined) updates.wallBorder = fastDeepClone(data.wallBorder);

  const resolvedFoldType: 'inward' | 'outward' =
    data.layoutFoldType === 'outward'
      ? 'outward'
      : data.layoutFoldType === 'inward'
        ? 'inward'
        : currentState.layoutFoldType === 'outward'
          ? 'outward'
          : 'inward';
  if (data.layoutFoldType !== undefined) updates.layoutFoldType = resolvedFoldType;
  if (data.foldLines !== undefined) {
    updates.foldLines = normalizeFoldLines(fastDeepClone(data.foldLines), resolvedFoldType);
  }

  if (data.canvasLabels !== undefined) updates.canvasLabels = fastDeepClone(data.canvasLabels);
  if (data.stitches !== undefined) updates.stitches = fastDeepClone(data.stitches);
  if (data.anchoredRegionCenter !== undefined) updates.anchoredRegionCenter = fastDeepClone(data.anchoredRegionCenter);
  if (data.isPainted !== undefined) updates.isPainted = Boolean(data.isPainted);
  if (data.isBlankCanvasMode !== undefined) updates.isBlankCanvasMode = Boolean(data.isBlankCanvasMode);
  if (data.activePresetId !== undefined) updates.activePresetId = data.activePresetId;

  // Tile, pattern & material specs
  if (data.shape !== undefined) {
    updates.shape = (VALID_TILE_SHAPES as readonly string[]).includes(data.shape)
      ? data.shape
      : 'rectangle';
  }
  if (data.tileWidth !== undefined) updates.tileWidth = numOrClamp(data.tileWidth, 12);
  if (data.tileHeight !== undefined) updates.tileHeight = numOrClamp(data.tileHeight, 12);
  if (data.pattern !== undefined) {
    updates.pattern = (VALID_RECTANGLE_PATTERNS as readonly string[]).includes(data.pattern)
      ? data.pattern
      : 'running_50';
  }
  if (data.groutWidth !== undefined) {
    const val = Number(data.groutWidth);
    updates.groutWidth = Number.isNaN(val) ? 0.125 : Math.min(10, Math.max(0, val));
  }
  if (data.groutColor !== undefined) updates.groutColor = data.groutColor;
  if (data.angle !== undefined) updates.angle = Number(data.angle) || 0;
  if (data.tileName !== undefined) updates.tileName = data.tileName;

  if (data.tileColors !== undefined) {
    updates.tileColors = fastDeepClone(data.tileColors);
  } else if (data.tileColor !== undefined) {
    // Legacy single-color fallback
    updates.tileColors = [data.tileColor];
  }
  if (data.colorPattern !== undefined) updates.colorPattern = data.colorPattern;
  if (data.tilesPerStripe !== undefined) updates.tilesPerStripe = Number(data.tilesPerStripe) || 1;
  if (data.tileDotColor !== undefined) updates.tileDotColor = data.tileDotColor;
  if (data.compositeColors !== undefined) {
    updates.compositeColors = fastDeepClone(data.compositeColors);
  } else if (data.tileDotColor !== undefined) {
    updates.compositeColors = { secondary: data.tileDotColor };
  }
  if (data.colorVariation !== undefined) updates.colorVariation = data.colorVariation;
  if (data.tileFinish !== undefined) updates.tileFinish = data.tileFinish;
  if (data.offsetX !== undefined) {
    const ox = Number(data.offsetX);
    updates.offsetX = Number.isNaN(ox) ? 0 : ox;
  }
  if (data.offsetY !== undefined) {
    const oy = Number(data.offsetY);
    updates.offsetY = Number.isNaN(oy) ? 0 : oy;
  }
  if (data.mainShapeSettings !== undefined) updates.mainShapeSettings = fastDeepClone(data.mainShapeSettings);

  updates.activeCustomPattern =
    data.activeCustomPattern !== undefined ? fastDeepClone(data.activeCustomPattern) : null;
  if (data.uploadedSvgText !== undefined) updates.uploadedSvgText = data.uploadedSvgText;
  if (data.patternAccentColor !== undefined) updates.patternAccentColor = data.patternAccentColor || '#000000';

  if (data.flatsketVerticalRows !== undefined) updates.flatsketVerticalRows = Number(data.flatsketVerticalRows) || 1;
  if (data.flatsketHorizontalRows !== undefined) updates.flatsketHorizontalRows = Number(data.flatsketHorizontalRows) || 3;
  if (data.basketWeaveMultiplier !== undefined) updates.basketWeaveMultiplier = Number(data.basketWeaveMultiplier) || 2;
  if (data.isPicket !== undefined) updates.isPicket = Boolean(data.isPicket);
  if (data.picketLength !== undefined) updates.picketLength = Number(data.picketLength) || 8;

  updates.tileColorOverrides = data.tileColorOverrides ? fastDeepClone(data.tileColorOverrides) : {};
  updates.activeBrushColorIndex =
    data.activeBrushColorIndex !== undefined ? data.activeBrushColorIndex : 1;

  updates.materialTexture = data.materialTexture !== undefined ? data.materialTexture : 'none';
  updates.disableColorWithTexture =
    data.disableColorWithTexture !== undefined ? Boolean(data.disableColorWithTexture) : false;
  updates.textureOpacity = data.textureOpacity !== undefined ? Number(data.textureOpacity) : 0.8;
  updates.textureScale = data.textureScale !== undefined ? Number(data.textureScale) : 1.0;
  updates.textureScaleRandom =
    data.textureScaleRandom !== undefined ? Boolean(data.textureScaleRandom) : false;
  updates.textureRotationMode =
    data.textureRotationMode !== undefined ? data.textureRotationMode : 'random';
  updates.textureRotationAngle =
    data.textureRotationAngle !== undefined ? Number(data.textureRotationAngle) : 0;

  // Sub-areas
  if (data.subAreas !== undefined) updates.subAreas = fastDeepClone(data.subAreas);
  if (data.activeSubAreaId !== undefined) updates.activeSubAreaId = data.activeSubAreaId;

  // View settings (merges legacy tileSpecular / disableTileColorOnPdf / printQuantities cleanly)
  if (
    data.viewSettings !== undefined ||
    data.tileSpecular !== undefined ||
    data.disableTileColorOnPdf !== undefined ||
    data.printQuantities !== undefined
  ) {
    const baseView: ViewSettingsState = currentState.viewSettings || DEFAULT_VIEW_SETTINGS;
    const incoming = data.viewSettings || {};
    updates.viewSettings = {
      canvas: {
        ...DEFAULT_VIEW_SETTINGS.canvas,
        ...(baseView.canvas || {}),
        ...(incoming.canvas || {}),
      },
      pdf: {
        ...DEFAULT_VIEW_SETTINGS.pdf,
        ...(baseView.pdf || {}),
        ...(incoming.pdf || {}),
        ...(data.disableTileColorOnPdf !== undefined && incoming.pdf?.disableTileColor === undefined
          ? { disableTileColor: Boolean(data.disableTileColorOnPdf) }
          : {}),
        ...(data.printQuantities !== undefined && incoming.pdf?.showQuantities === undefined
          ? { showQuantities: Boolean(data.printQuantities) }
          : {}),
      },
      render: {
        ...DEFAULT_VIEW_SETTINGS.render,
        ...(baseView.render || {}),
        ...(incoming.render || {}),
        ...(data.tileSpecular !== undefined ? { enableReflection: Boolean(data.tileSpecular) } : {}),
      },
    };
  }

  if (data.angleDisplayMode !== undefined) updates.angleDisplayMode = data.angleDisplayMode;
  if (data.showAccentDistances !== undefined) updates.showAccentDistances = Boolean(data.showAccentDistances);
  if (data.enableRealisticDepth !== undefined) updates.enableRealisticDepth = Boolean(data.enableRealisticDepth);

  // Photo overlay
  if (data.backgroundImage !== undefined) updates.backgroundImage = data.backgroundImage;
  if (data.isBgUnlocked !== undefined) updates.isBgUnlocked = Boolean(data.isBgUnlocked);
  if (data.bgScale !== undefined) updates.bgScale = Number(data.bgScale) || 1;
  if (data.bgOffsetX !== undefined) updates.bgOffsetX = Number(data.bgOffsetX) || 0;
  if (data.bgOffsetY !== undefined) updates.bgOffsetY = Number(data.bgOffsetY) || 0;
  if (data.tileOpacity !== undefined) updates.tileOpacity = Number(data.tileOpacity) || 1;
  if (data.bgOpacity !== undefined) updates.bgOpacity = Number(data.bgOpacity) || 1;
  if (data.exportPhotoBg !== undefined) updates.exportPhotoBg = Boolean(data.exportPhotoBg);

  // 3D room environment & scene objects
  if (data.roomDimensions !== undefined) updates.roomDimensions = fastDeepClone(data.roomDimensions);
  if (data.roomColors !== undefined) updates.roomColors = fastDeepClone(data.roomColors);
  if (data.layoutTransform !== undefined) updates.layoutTransform = fastDeepClone(data.layoutTransform);

  if (data.sceneObjects !== undefined) {
    updates.sceneObjects = fastDeepClone(data.sceneObjects);
  } else if (data.layoutTransform !== undefined) {
    // Legacy layoutTransform -> sceneObjects migration
    updates.sceneObjects = {
      'main-tile-layout': {
        id: 'main-tile-layout',
        type: 'tile_layout',
        position: data.layoutTransform.position || [0, 0, 0],
        rotation: [0, 0, 0],
        attachedPlane: data.layoutTransform.attachedPlane || 'back',
        metadata: {
          mountAnchor: data.layoutTransform.mountAnchor || 'back',
        },
      },
    };
  }

  if (data.activeObjectId !== undefined) {
    updates.activeObjectId = data.activeObjectId;
  } else if (data.layoutTransform !== undefined) {
    updates.activeObjectId = 'main-tile-layout';
  }

  if (data.floorY !== undefined) updates.floorY = data.floorY;
  if (data.backWallZ !== undefined) updates.backWallZ = data.backWallZ;
  if (data.leftWallX !== undefined) updates.leftWallX = data.leftWallX;
  if (data.rightWallX !== undefined) updates.rightWallX = data.rightWallX;
  if (data.ceilingY !== undefined) updates.ceilingY = data.ceilingY;

  // Quantities, notes & integrations
  if (data.soldAsMosaic !== undefined) updates.soldAsMosaic = Boolean(data.soldAsMosaic);
  if (data.mosaicWidth !== undefined) updates.mosaicWidth = numOrClamp(data.mosaicWidth, 12);
  if (data.mosaicHeight !== undefined) updates.mosaicHeight = numOrClamp(data.mosaicHeight, 12);
  if (data.overage !== undefined) updates.overage = Number(data.overage) || 10;
  updates.reuseCuts = data.reuseCuts !== undefined ? Boolean(data.reuseCuts) : false;
  if (data.hasNotes !== undefined) updates.hasNotes = Boolean(data.hasNotes);
  if (data.notes !== undefined) updates.notes = String(data.notes || '');
  updates.purchasingSettings =
    data.purchasingSettings !== undefined ? fastDeepClone(data.purchasingSettings) : {};

  if (data.linkedSubfloorProjectId !== undefined) {
    updates.linkedSubfloorProjectId = data.linkedSubfloorProjectId;
  }
  if (data.integrationData !== undefined) {
    updates.integrationData = fastDeepClone(data.integrationData);
  }
  if (data.before_splat_url !== undefined) updates.before_splat_url = data.before_splat_url;
  if (data.after_splat_url !== undefined) updates.after_splat_url = data.after_splat_url;

  updates.publicShowQuantities =
    data.publicShowQuantities !== undefined ? Boolean(data.publicShowQuantities) : false;
  updates.publicShowPricing =
    data.publicShowPricing !== undefined ? Boolean(data.publicShowPricing) : false;

  return updates;
}

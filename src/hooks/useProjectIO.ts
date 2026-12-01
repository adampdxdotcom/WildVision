import React, { useRef } from 'react';
import { useAppStore } from '../store/useAppStore';
import { useAuthStore } from '../store/useAuthStore';
import { calculateCenteredOffsets } from '../utils/geometry';
import {
  DEFAULT_VIEW_SETTINGS,
  serializeProjectState,
  hydrateProjectState,
} from '../utils/projectSerializer';

const MAX_PROJECT_FILE_BYTES = 5 * 1024 * 1024;

export const useProjectIO = (resetHistory: (snapshot: any) => void) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSaveProject = () => {
    const state = useAppStore.getState();
    const projectData = serializeProjectState(state, {
      includeRenderMetadata: true,
      includeZoom: true,
    });

    const jsonString = JSON.stringify(projectData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = (state.projectName || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'project';
    link.href = url;
    link.download = `${safeName}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    useAppStore.getState().setIsCanvasDirty(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const showToast = useAuthStore.getState().showToast;

    if (file.size > MAX_PROJECT_FILE_BYTES) {
      showToast('The file is too large. Selected files must be smaller than 5 megabytes.', 'error');
      e.target.value = '';
      return;
    }

    useAppStore.setState({ isProjectLoading: true });

    const reader = new FileReader();
    reader.onload = (event) => {
      // Allow the loading overlay to paint before parsing and hydrating state
      requestAnimationFrame(() => {
        setTimeout(() => {
          try {
            const text = ((event.target?.result as string) || '').trim();
            if (!text) {
              throw new Error('Project file is empty.');
            }
            const data = JSON.parse(text);
            if (!data || typeof data !== 'object') {
              throw new Error('Invalid project payload.');
            }

            const currentState = useAppStore.getState();
            const hydrated = hydrateProjectState(data, currentState, {
              clampDimensions: true,
            });

            // Single atomic store update avoids cascading re-renders across ~60 fields
            useAppStore.setState({
              ...hydrated,
              isSaveFileLoaded: true,
              generatedRenders: Array.isArray(data.generatedRenders) ? data.generatedRenders : [],
              fitWorkspaceTrigger: currentState.fitWorkspaceTrigger + 1,
              isCanvasDirty: false,
            });

            if (hydrated.linkedSubfloorProjectId !== undefined && hydrated.linkedSubfloorProjectId !== null) {
              useAppStore.getState().fetchSubfloorProducts(hydrated.linkedSubfloorProjectId);
            }

            resetHistory(serializeProjectState(useAppStore.getState(), { deepClone: true }));
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('wildvision:forceCanvasRedraw'));
            }
            showToast('Project successfully loaded!', 'success');
          } catch (err) {
            console.warn('Failed to parse layout file:', err);
            showToast('Failed to parse project file. The file may be corrupt or invalid.', 'error');
          } finally {
            useAppStore.setState({ isProjectLoading: false });
            e.target.value = '';
          }
        }, 50);
      });
    };

    reader.onerror = () => {
      useAppStore.setState({ isProjectLoading: false });
      e.target.value = '';
      showToast('Failed to read the selected project file.', 'error');
    };

    reader.readAsText(file);
  };

  const handleLoadCustomPreset = (data: any) => {
    if (!data || typeof data !== 'object') return;

    const currentState = useAppStore.getState();
    const hydrated = hydrateProjectState(data, currentState, {
      clampDimensions: true,
    });

    useAppStore.setState({
      ...hydrated,
      tileColorOverrides: {},
      activeBrushColorIndex: 1,
      linkedSubfloorProjectId: null,
      subfloorProducts: [],
      integrationData: null,
      generatedRenders: Array.isArray(data.generatedRenders) ? data.generatedRenders : [],
      fitWorkspaceTrigger: currentState.fitWorkspaceTrigger + 1,
      isCanvasDirty: false,
    });

    resetHistory(serializeProjectState(useAppStore.getState(), { deepClone: true }));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wildvision:forceCanvasRedraw'));
    }
  };

  const handleNewProjectReset = () => {
    const currentState = useAppStore.getState();
    if (currentState.backgroundImage && currentState.backgroundImage.startsWith('blob:')) {
      URL.revokeObjectURL(currentState.backgroundImage);
    }

    const centered = calculateCenteredOffsets(96, 24, 'rectangle', 6, 3, 0.125, 'running_50');

    useAppStore.setState({
      projectName: 'Kitchen Accent Backsplash',
      wallWidth: 96,
      wallHeight: 24,
      wallVertices: [
        { x: 0, y: 0 },
        { x: 96, y: 0 },
        { x: 96, y: 24 },
        { x: 0, y: 24 },
      ],
      selectedVertexIndices: [],
      unit: 'in',
      shape: 'rectangle',
      tileWidth: 6,
      tileHeight: 3,
      pattern: 'running_50',
      basketWeaveMultiplier: 2,
      flatsketVerticalRows: 1,
      flatsketHorizontalRows: 3,
      isPicket: false,
      picketLength: 8,
      tileFinish: 'glossy',
      groutWidth: 0.125,
      angle: 0,
      tileName: 'White Gloss Ceramic Subway',
      tileColors: ['#f1f5f9'],
      colorPattern: 'single',
      tilesPerStripe: 1,
      groutColor: '#64748b',
      viewSettings: {
        canvas: { ...DEFAULT_VIEW_SETTINGS.canvas },
        pdf: { ...DEFAULT_VIEW_SETTINGS.pdf },
        render: { ...DEFAULT_VIEW_SETTINGS.render },
      },
      offsetX: centered.x,
      offsetY: centered.y,
      subAreas: [],
      activeSubAreaId: null,
      wallExtensions: [],
      activeWallExtensionId: null,
      activeCustomPattern: null,
      tileColorOverrides: {},
      activeBrushColorIndex: 1,
      foldLines: [],
      layoutFoldType: 'inward',
      canvasLabels: [],
      stitches: [],
      anchoredRegionCenter: null,
      roomDimensions: { width: 120, height: 96, depth: 120 },
      roomColors: { base: '#f8fafc', overrides: { floor: '#94a3b8' } },
      layoutTransform: { position: [0, 0, 0], attachedPlane: 'back', mountAnchor: 'back' },
      sceneObjects: {
        'main-tile-layout': {
          id: 'main-tile-layout',
          type: 'tile_layout',
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          attachedPlane: 'back',
          metadata: {
            mountAnchor: 'back',
          },
        },
      },
      activeObjectId: 'main-tile-layout',
      isPainted: true,
      isBlankCanvasMode: false,
      activePresetId: 'subway-backsplash',
      soldAsMosaic: false,
      mosaicWidth: 12,
      mosaicHeight: 12,
      overage: 10,
      reuseCuts: false,
      backgroundImage: null,
      isBgUnlocked: false,
      bgOffsetX: 0,
      bgOffsetY: 0,
      bgScale: 1,
      bgOpacity: 1,
      tileOpacity: 1,
      exportPhotoBg: true,
      showAccentDistances: false,
      wallBoundaryShape: 'rectangle',
      wallArchHeight: 0,
      wallActiveArches: { top: true, bottom: false, left: false, right: false },
      wallArchDepth: 0,
      wallAngle: 0,
      wallBorder: {
        enabled: false,
        tileName: 'Border Tile',
        tileWidth: 4,
        tileHeight: 2,
        cornerJoint: 'straight',
        color: '#1e293b',
      },
      liveCameraPosition: null,
      liveCameraTarget: null,
      materialTexture: 'none',
      disableColorWithTexture: false,
      textureOpacity: 0.8,
      textureScale: 1.0,
      textureScaleRandom: false,
      textureRotationMode: 'random',
      textureRotationAngle: 0,
      purchasingSettings: {},
      linkedSubfloorProjectId: null,
      subfloorProducts: [],
      integrationData: null,
      fitWorkspaceTrigger: currentState.fitWorkspaceTrigger + 1,
      isCanvasDirty: false,
    });

    resetHistory(serializeProjectState(useAppStore.getState(), { deepClone: true }));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wildvision:forceCanvasRedraw'));
    }
  };

  return {
    handleSaveProject,
    handleFileChange,
    handleLoadCustomPreset,
    handleNewProjectReset,
    fileInputRef,
  };
};

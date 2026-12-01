import { useEffect, useState, useRef } from 'react';
import { useAppStore } from '../store/useAppStore';
import { useAuthStore } from '../store/useAuthStore';
import { supabase } from '../utils/supabaseClient';
import { logger } from '../utils/logger';
import {
  hasProjectStateChanged,
  serializeProjectState,
} from '../utils/projectSerializer';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const AUTO_SAVE_DEBOUNCE_MS = 3000;

export const useCloudAutoSave = () => {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Subscribe only to the minimal guard fields so design edits do not re-render App
  const user = useAuthStore((state) => state.user);
  const currentProjectId = useAppStore((state) => state.currentProjectId);
  const isAutoSaveEnabled = useAppStore((state) => state.isAutoSaveEnabled);
  const isLockedByAnotherTab = useAppStore((state) => state.isLockedByAnotherTab);

  useEffect(() => {
    const clearPendingTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    if (!user || !currentProjectId || !isAutoSaveEnabled || isLockedByAnotherTab) {
      clearPendingTimer();
      setSaveStatus('idle');
      return;
    }

    const canAutoSave = (state: ReturnType<typeof useAppStore.getState>): boolean => {
      const activeUser = useAuthStore.getState().user;
      if (!activeUser) return false;
      if (!state.currentProjectId || state.currentProjectId !== currentProjectId) return false;
      if (!state.isAutoSaveEnabled || state.isLockedByAnotherTab) return false;
      if (state.isReadOnly || state.isPublicViewer) return false;

      // Auto-Save Delegation: In multiplayer, ONLY the owner saves background states to avoid save storms
      const isMultiplayer = Object.keys(state.onlineUsers || {}).length > 0;
      const isOwner = state.currentProjectPermission === 'owner';
      if (isMultiplayer && !isOwner) return false;

      return true;
    };

    const unsubscribe = useAppStore.subscribe((state, prevState) => {
      // Never auto-save while loading or immediately upon switching projects
      if (
        state.currentProjectId !== prevState.currentProjectId ||
        state.isProjectLoading ||
        prevState.isProjectLoading
      ) {
        clearPendingTimer();
        setSaveStatus('idle');
        return;
      }

      if (!canAutoSave(state)) {
        clearPendingTimer();
        setSaveStatus('idle');
        return;
      }

      // Fast O(N) strict reference comparison across canonical project keys
      if (!hasProjectStateChanged(prevState, state)) {
        return;
      }

      const targetProjectId = state.currentProjectId;
      setSaveStatus('saving');
      clearPendingTimer();

      timerRef.current = setTimeout(async () => {
        timerRef.current = null;

        const freshState = useAppStore.getState();
        if (!canAutoSave(freshState) || freshState.currentProjectId !== targetProjectId) {
          setSaveStatus('idle');
          return;
        }

        try {
          const fallbackProjectName =
            freshState.currentProjectName || freshState.projectName || 'Untitled Project';
          const payload = serializeProjectState(freshState, {
            projectNameOverride: fallbackProjectName,
          });

          const { error } = await supabase
            .from('projects')
            .update({
              state_payload: payload,
              name: fallbackProjectName,
              updated_at: new Date().toISOString(),
            })
            .eq('id', targetProjectId);

          // Ignore stale completion if the user switched projects mid-request
          if (useAppStore.getState().currentProjectId !== targetProjectId) {
            return;
          }

          if (error) {
            console.error('Supabase auto-save (update) error:', error);
            setSaveStatus('error');
            logger.error('Failed to save project to cloud', { error: error.message });
            freshState.setCloudSyncError(true);
          } else {
            setSaveStatus('saved');
            useAppStore.getState().setIsCanvasDirty(false);
            logger.info('Project saved to cloud', { projectId: targetProjectId });
            freshState.setCloudSyncError(false);

            // Dispatch wildvision:exportGlb event immediately after successful database save
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('wildvision:exportGlb', { detail: { projectId: targetProjectId } })
              );
            }
          }
        } catch (err: any) {
          console.error('Unexpected auto-save error:', err);
          setSaveStatus('error');
          logger.error('Failed to save project to cloud', { error: err?.message || String(err) });
          useAppStore.getState().setCloudSyncError(true);
        }
      }, AUTO_SAVE_DEBOUNCE_MS);
    });

    return () => {
      unsubscribe();
      clearPendingTimer();
    };
  }, [user, currentProjectId, isAutoSaveEnabled, isLockedByAnotherTab]);

  return { saveStatus };
};

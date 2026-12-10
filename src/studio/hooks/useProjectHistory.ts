import { useCallback, useRef, useState } from 'react';
import { updateRecordingSessionProject } from '../../core/storage';
import { EditProject, HistoryStack } from '../../shared/edit-project';

export interface UseProjectHistoryResult {
  project: EditProject | null;
  canUndo: boolean;
  canRedo: boolean;
  lastUndoLabel: string | undefined;
  lastRedoLabel: string | undefined;
  resetProject: (initial: EditProject | null) => void;
  commitProject: (updater: (prev: EditProject) => EditProject, actionLabel?: string) => void;
  handleUndo: () => void;
  handleRedo: () => void;
}

export function useProjectHistory(
  activeSessionId: string | null,
  flashStatus: (msg: string, durationMs?: number) => void
): UseProjectHistoryResult {
  const [project, setProject] = useState<EditProject | null>(null);
  const [undoLabels, setUndoLabels] = useState<string[]>([]);
  const [redoLabels, setRedoLabels] = useState<string[]>([]);
  const historyRef = useRef<HistoryStack<EditProject> | null>(null);

  const resetProject = useCallback((initial: EditProject | null) => {
    historyRef.current = initial ? new HistoryStack(initial) : null;
    setProject(initial);
    setUndoLabels([]);
    setRedoLabels([]);
  }, []);

  const commitProject = useCallback(
    (updater: (prev: EditProject) => EditProject, actionLabel = '编辑工程') => {
      setProject((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        if (historyRef.current) {
          historyRef.current.push(next);
        } else {
          historyRef.current = new HistoryStack(next);
        }
        if (activeSessionId) {
          updateRecordingSessionProject(activeSessionId, next).catch(() => {});
        }
        return next;
      });
      setUndoLabels((prev) => [...prev.slice(-39), actionLabel]);
      setRedoLabels([]);
    },
    [activeSessionId]
  );

  const handleUndo = useCallback(() => {
    if (!historyRef.current?.canUndo) return;
    const prev = historyRef.current.undo();
    setProject(prev);
    setUndoLabels((labels) => {
      const last = labels[labels.length - 1];
      if (last) {
        setRedoLabels((r) => [...r, last]);
        flashStatus(`已撤销：${last}`, 2000);
      }
      return labels.slice(0, -1);
    });
    if (activeSessionId) {
      updateRecordingSessionProject(activeSessionId, prev).catch(() => {});
    }
  }, [activeSessionId, flashStatus]);

  const handleRedo = useCallback(() => {
    if (!historyRef.current?.canRedo) return;
    const next = historyRef.current.redo();
    setProject(next);
    setRedoLabels((labels) => {
      const last = labels[labels.length - 1];
      if (last) {
        setUndoLabels((u) => [...u, last]);
        flashStatus(`已重做：${last}`, 2000);
      }
      return labels.slice(0, -1);
    });
    if (activeSessionId) {
      updateRecordingSessionProject(activeSessionId, next).catch(() => {});
    }
  }, [activeSessionId, flashStatus]);

  return {
    project,
    canUndo: Boolean(historyRef.current?.canUndo),
    canRedo: Boolean(historyRef.current?.canRedo),
    lastUndoLabel: undoLabels[undoLabels.length - 1],
    lastRedoLabel: redoLabels[redoLabels.length - 1],
    resetProject,
    commitProject,
    handleUndo,
    handleRedo,
  };
}

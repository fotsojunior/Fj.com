import { useEffect, useRef } from 'react';

interface BackEntry {
  id: number;
  close: () => void;
}

let nextEntryId = 1;
const backStack: BackEntry[] = [];
const listeners = new Set<() => void>();

function emitStackChange() {
  for (const listener of listeners) {
    listener();
  }
}

export function getBackStackCount(): number {
  return backStack.length;
}

export function subscribeBackStack(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function consumeTopBackHandler(): boolean {
  const top = backStack[backStack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

export function useBackHandler(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const id = nextEntryId++;
    backStack.push({
      id,
      close: () => onCloseRef.current(),
    });
    emitStackChange();

    return () => {
      const idx = backStack.findIndex((entry) => entry.id === id);
      if (idx !== -1) {
        backStack.splice(idx, 1);
        emitStackChange();
      }
    };
  }, [isOpen]);
}

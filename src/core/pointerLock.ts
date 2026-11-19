/**
 * Pointer-Lock anfordern. Neuere Browser liefern ein Promise, ältere void.
 * Fehler (z. B. Cooldown nach ESC) werden abgefangen und als false gemeldet.
 */
export function requestLock(el: HTMLElement): Promise<boolean> {
  try {
    const result = (el.requestPointerLock as () => unknown).call(el);
    if (result && typeof (result as Promise<void>).then === 'function') {
      return (result as Promise<void>).then(
        () => true,
        () => false,
      );
    }
    return Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
}

export function releaseLock(): void {
  if (document.pointerLockElement) document.exitPointerLock();
}

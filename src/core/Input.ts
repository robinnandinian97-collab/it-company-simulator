/**
 * Tastatur- und Maus-Eingabe. Speichert gehaltene Tasten (KeyboardEvent.code),
 * frisch gedrückte Tasten pro Frame und akkumulierte Mausbewegung bei Pointer-Lock.
 */
export class Input {
  private held = new Set<string>();
  private pressed = new Set<string>();
  private dx = 0;
  private dy = 0;
  private wheel = 0;

  constructor(private readonly lockTarget: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.clear);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('wheel', this.onWheel, { passive: true });
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.lockTarget;
  }

  isDown(code: string): boolean {
    return this.held.has(code);
  }

  /** true, wenn die Taste seit dem letzten Frame neu gedrückt wurde. */
  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  consumeMouse(): { dx: number; dy: number } {
    const result = { dx: this.dx, dy: this.dy };
    this.dx = 0;
    this.dy = 0;
    return result;
  }

  /** Mausrad seit dem letzten Abruf (Stufen, positiv = zurück/heraus) – nur bei Pointer-Lock */
  consumeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  endFrame(): void {
    this.pressed.clear();
  }

  clear = (): void => {
    this.held.clear();
    this.pressed.clear();
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.clear);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('wheel', this.onWheel);
  }

  private isTyping(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.isTyping(e)) return;
    if (this.pointerLocked && (e.code === 'Space' || e.code.startsWith('Arrow'))) e.preventDefault();
    if (!e.repeat) this.pressed.add(e.code);
    this.held.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.held.delete(e.code);
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.pointerLocked) return;
    this.wheel += Math.sign(e.deltaY);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked) return;
    // Ausreißer (bekannter Browser-Bug bei Pointer-Lock) verwerfen
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    this.dx += e.movementX;
    this.dy += e.movementY;
  };
}

/** On-screen driving controls. */
import type { Input } from '../core/Input';

export class TouchControls {
  readonly el: HTMLDivElement;
  private driving = false;
  private signal = 0;

  constructor(
    private readonly root: HTMLElement,
    readonly input: Input,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'touch';
    this.el.innerHTML = `
      <div class="steering">
        <button class="pad" data-a="signalLeft" aria-label="左转向灯" aria-pressed="false">◀ 左灯</button>
        <button class="pad" data-a="signalRight" aria-label="右转向灯" aria-pressed="false">右灯 ▶</button>
        <div class="pad steer">◀　转向　▶</div>
      </div>
      <div class="pedals">
        <button class="pad nos" aria-label="氮气加速">N₂</button>
        <button class="pad gas">油门</button>
        <button class="pad brk">刹车</button>
      </div>
      <div class="actions">
        <button class="pad" data-a="camera">视角</button>
        <button class="pad" data-a="reset">复位</button>
        <button class="pad" data-a="pause">暂停</button>
      </div>`;
    root.appendChild(this.el);
    for (const action of ['camera', 'reset', 'pause', 'signalLeft', 'signalRight'] as const) {
      const button = this.el.querySelector<HTMLButtonElement>(`[data-a="${action}"]`)!;
      // A second finger (e.g. while holding the gas) gets pointer events but no click.
      button.addEventListener('pointerdown', (e) => {
        if (e.button === 0) input.trigger(action);
      });
      button.addEventListener('click', (e) => {
        if (e.detail === 0) input.trigger(action);
      });
    }
    const steer = this.el.querySelector('.steer') as HTMLElement;
    const setSteer = (e: PointerEvent) => {
      const r = steer.getBoundingClientRect();
      input.touch.steer = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
    };
    steer.addEventListener('pointerdown', (e) => {
      steer.setPointerCapture(e.pointerId);
      setSteer(e);
    });
    steer.addEventListener('pointermove', (e) => {
      if (steer.hasPointerCapture(e.pointerId)) setSteer(e);
    });
    steer.addEventListener('lostpointercapture', () => (input.touch.steer = 0));
    const hold = (sel: string, set: (held: boolean) => void) => {
      const el = this.el.querySelector(sel) as HTMLElement;
      el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        set(true);
      });
      el.addEventListener('lostpointercapture', () => set(false));
    };
    hold('.gas', (held) => (input.touch.throttle = Number(held)));
    hold('.brk', (held) => (input.touch.brake = Number(held)));
    hold('.nos', (held) => (input.touch.nitro = held));
    input.usingTouch = window.matchMedia('(pointer: coarse)').matches;
    window.addEventListener('blur', () => this.release());
    window.addEventListener(
      'touchstart',
      () => {
        input.usingTouch = true;
        this.show(this.driving);
      },
      { once: true, passive: true },
    );
  }

  private release() {
    this.input.touch = { throttle: 0, brake: 0, steer: 0, nitro: false };
  }

  updateSignal(signal: -1 | 0 | 1) {
    if (this.signal === signal) return;
    this.signal = signal;
    this.el.querySelector('[data-a="signalLeft"]')!.setAttribute('aria-pressed', String(signal === -1));
    this.el.querySelector('[data-a="signalRight"]')!.setAttribute('aria-pressed', String(signal === 1));
  }

  show(on: boolean) {
    this.driving = on;
    this.root.classList.toggle('touch-active', on && this.input.usingTouch);
    if (!on) this.release();
  }
}

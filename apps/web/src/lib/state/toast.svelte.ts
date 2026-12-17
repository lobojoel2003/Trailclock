export interface Toast {
  id: number;
  message: string;
  kind: 'ok' | 'info' | 'warn' | 'bad';
  action?: { label: string; run: () => void | Promise<void> };
}

class Toasts {
  items = $state<Toast[]>([]);
  private next = 1;

  show(message: string, opts: { kind?: Toast['kind']; action?: Toast['action']; ms?: number } = {}): number {
    const id = this.next++;
    this.items = [...this.items.slice(-2), { id, message, kind: opts.kind ?? 'ok', action: opts.action }];
    setTimeout(() => this.dismiss(id), opts.ms ?? (opts.action ? 8_000 : 4_000));
    return id;
  }

  dismiss(id: number): void {
    this.items = this.items.filter((t) => t.id !== id);
  }
}

export const toasts = new Toasts();

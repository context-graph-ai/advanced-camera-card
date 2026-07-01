import type { LitElement } from 'lit';
import { vi } from 'vitest';

export const createVigilControllerHost = (): LitElement =>
  ({
    requestUpdate: vi.fn(),
  }) as unknown as LitElement;

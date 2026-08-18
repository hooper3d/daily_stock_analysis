import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../ThemeProvider';
import { ThemeToggle } from '../ThemeToggle';

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

beforeEach(() => {
  window.localStorage.clear();
});

describe('ThemeToggle', () => {
  it('opens the theme menu with only light and dark modes', async () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: '切换主题' }));

    expect(await screen.findByRole('menu', { name: '主题模式' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: '浅色' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: '深色' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('menuitemradio', { name: '跟随系统' })).not.toBeInTheDocument();
  });

  it('directly switches from the resolved system theme and updates its icon', async () => {
    const { container } = render(
      <ThemeProvider>
        <ThemeToggle directToggle />
      </ThemeProvider>
    );

    expect(container.querySelector('.lucide-moon')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '切换主题' }));

    await waitFor(() => expect(window.localStorage.getItem('theme')).toBe('light'));
    expect(container.querySelector('.lucide-sun')).toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

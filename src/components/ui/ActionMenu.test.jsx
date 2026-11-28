import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ActionMenu from './ActionMenu.jsx';

const MENU_HEIGHT = 160;
const MENU_WIDTH = 176;

function placeButton(button, top) {
  button.getBoundingClientRect = () => ({
    top,
    bottom: top + 32,
    left: 900,
    right: 932,
    width: 32,
    height: 32,
  });
}

function renderMenu() {
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ActionMenu
        actions={[
          { label: 'Edit', onClick: vi.fn() },
          { label: 'View Bill', onClick: vi.fn() },
          { label: 'Print Bill', onClick: vi.fn() },
          { label: 'Print Thermal', onClick: vi.fn() },
        ]}
      />
    </MemoryRouter>
  );
  return screen.getByTitle('Actions');
}

describe('ActionMenu', () => {
  let scrollHeight;
  let offsetWidth;

  beforeEach(() => {
    window.innerWidth = 1024;
    window.innerHeight = 768;
    scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
      .mockImplementation(function getHeight() {
        return this.getAttribute('role') === 'menu' ? MENU_HEIGHT : 0;
      });
    offsetWidth = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function getWidth() {
        return this.getAttribute('role') === 'menu' ? MENU_WIDTH : 0;
      });
  });

  afterEach(() => {
    scrollHeight.mockRestore();
    offsetWidth.mockRestore();
  });

  it('opens below the button when there is room', async () => {
    const user = userEvent.setup();
    const button = renderMenu();
    placeButton(button, 100);

    await user.click(button);

    const menu = screen.getByRole('menu');
    expect(menu.style.top).toBe('136px');
    expect(menu.style.visibility).not.toBe('hidden');
  });

  it('opens above the button near the bottom of the screen instead of running off it', async () => {
    const user = userEvent.setup();
    const button = renderMenu();
    placeButton(button, 700);

    await user.click(button);

    const menu = screen.getByRole('menu');
    expect(menu.style.top).toBe(`${700 - 4 - MENU_HEIGHT}px`);
    expect(Number.parseFloat(menu.style.top) + MENU_HEIGHT).toBeLessThanOrEqual(window.innerHeight);
  });

  it('keeps the menu inside the right edge of the screen', async () => {
    const user = userEvent.setup();
    const button = renderMenu();
    button.getBoundingClientRect = () => ({ top: 100, bottom: 132, left: 1010, right: 1042, width: 32, height: 32 });

    await user.click(button);

    const left = Number.parseFloat(screen.getByRole('menu').style.left);
    expect(left + MENU_WIDTH).toBeLessThanOrEqual(window.innerWidth);
  });
});

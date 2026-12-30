import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import useSubmitOnce from './useSubmitOnce';

function SaveForm({ onSave }) {
  const [runOnce, busy] = useSubmitOnce();
  const handleSubmit = (event) => {
    event.preventDefault();
    return runOnce(onSave);
  };
  return (
    <form onSubmit={handleSubmit}>
      <button type="submit">{busy ? 'Saving' : 'Save'}</button>
    </form>
  );
}

describe('useSubmitOnce', () => {
  it('saves once when Save is clicked twice before the first save ends', async () => {
    let finish;
    const onSave = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    render(<SaveForm onSave={onSave} />);
    const button = screen.getByRole('button');

    // Both clicks land in the same moment, before React redraws.
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    fireEvent.click(button);

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe('Saving');
    await act(async () => { finish(); });
    expect(button.textContent).toBe('Save');

    fireEvent.click(button);
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('lets the next save start after one fails', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('ok');
    let run;
    function Probe() {
      [run] = useSubmitOnce();
      return null;
    }
    render(<Probe />);
    await expect(act(() => run(onSave))).rejects.toThrow('offline');
    await act(async () => { expect(await run(onSave)).toBe('ok'); });
    expect(onSave).toHaveBeenCalledTimes(2);
  });
});

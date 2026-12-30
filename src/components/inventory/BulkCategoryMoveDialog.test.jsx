import { describe, expect, it, vi } from 'vitest';
import { moveProductsToCategory } from './BulkCategoryMoveDialog.jsx';

describe('moveProductsToCategory', () => {
  it('saves the category on every item and reports the ones that failed', async () => {
    const update = vi.fn(async (id) => {
      if (id === 'b') throw new Error('nope');
      return { id };
    });
    const progress = [];
    const result = await moveProductsToCategory(['a', 'b', 'c', 'd'], 'cat-1', {
      update,
      onProgress: (done) => progress.push(done),
    });
    expect(update).toHaveBeenCalledTimes(4);
    expect(update).toHaveBeenCalledWith('a', { categoryId: 'cat-1' });
    expect(result.moved.sort()).toEqual(['a', 'c', 'd']);
    expect(result.failed).toEqual(['b']);
    expect(progress.at(-1)).toBe(4);
  });

  it('sends no more than three saves at a time', async () => {
    let running = 0;
    let most = 0;
    const update = vi.fn(async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
    });
    await moveProductsToCategory(['1', '2', '3', '4', '5', '6', '7'], 'c', { update });
    expect(most).toBe(3);
    expect(update).toHaveBeenCalledTimes(7);
  });
});

describe('BulkCategoryMoveDialog', () => {
  it('shows categories as an indented tree and moves the items into the one picked', async () => {
    const { render, screen, fireEvent, waitFor } = await import('@testing-library/react');
    const { I18nProvider } = await import('@/lib/i18n.jsx');
    const { api } = await import('@/lib/api');
    const { default: BulkCategoryMoveDialog } = await import('./BulkCategoryMoveDialog.jsx');
    vi.spyOn(api, 'listCategories').mockResolvedValue({
      items: [
        { id: 'c2', name: 'Phones', parentId: 'c1' },
        { id: 'c1', name: 'Electronics', parentId: null },
        { id: 'c3', name: 'Grocery', parentId: null },
      ],
      total: 3,
    });
    const update = vi.spyOn(api, 'updateProduct').mockResolvedValue({});
    const onDone = vi.fn();

    render(
      <I18nProvider>
        <BulkCategoryMoveDialog isOpen productIds={['p1', 'p2']} onClose={() => {}} onDone={onDone} />
      </I18nProvider>,
    );

    const phones = await screen.findByText('Phones');
    const options = screen.getAllByRole('option').map((node) => node.textContent);
    expect(options).toEqual(['Electronics', '└Phones', 'Grocery']);
    expect(phones.closest('button').style.paddingLeft).toBe('2.25rem');

    fireEvent.click(phones.closest('button'));
    fireEvent.click(screen.getByText('Move 2 items'));
    fireEvent.click(screen.getByText(/Mov/, { selector: '#bulk-category-move' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledWith('p1', { categoryId: 'c2' });
    expect(onDone.mock.calls[0][0].category.name).toBe('Phones');
  });
});

import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import ProductSpecsSection from './ProductSpecsSection.jsx';
import VariantsEditor from './VariantsEditor.jsx';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import { buildOnlineFields, makeEmptyOnline } from '@/lib/inventory/onlineProduct.js';

let latest = null;
function SpecsHarness({ suggestedSpecs = [], error = '' }) {
  const [online, setOnline] = useState(makeEmptyOnline);
  latest = online;
  return (
    <ProductSpecsSection
      specifications={online.specifications}
      tags={online.tags}
      onChange={(patch) => setOnline((previous) => ({ ...previous, ...patch }))}
      suggestedSpecs={suggestedSpecs}
      error={error}
    />
  );
}

describe('ProductSpecsSection', () => {
  it('adds a suggested detail, takes its value and sends it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SpecsHarness suggestedSpecs={['Fabric', 'Fit']} />);

    await user.click(screen.getByRole('button', { name: 'Fabric' }));
    expect(screen.queryByRole('button', { name: 'Fabric' })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Fabric' }), 'Cotton');

    expect(buildOnlineFields(latest).specifications).toEqual([{ name: 'Fabric', value: 'Cotton' }]);
  });

  it('turns Enter and commas into tags, once each', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SpecsHarness />);
    const input = screen.getByLabelText('Tags');

    await user.type(input, 'summer{Enter}Kurti,SUMMER,');
    expect(latest.tags).toEqual(['summer', 'Kurti']);
    await user.click(screen.getByRole('button', { name: 'Remove tag summer' }));
    expect(latest.tags).toEqual(['Kurti']);
  });

  it('has wording in English and Nepali, with no raw keys', () => {
    for (const locale of ['en', 'ne']) {
      localStorage.setItem('locale', locale);
      const { container, unmount } = renderWithProviders(
        <>
          <SpecsHarness suggestedSpecs={['Fabric']} error="duplicate" />
          <VariantsHarness suggestedOptions={['Size']} />
        </>,
      );
      expect(container.textContent).not.toMatch(/inventory.(specs|variants)./);
      // Nepali has its own wording, not the English fallback.
      if (locale === 'ne') {
        expect(container.textContent).toContain('विवरण र ट्याग');
        expect(container.textContent).toContain('एउटै विवरण दुई पटक छ');
        expect(container.textContent).not.toContain('Suggested:');
      }
      unmount();
    }
    localStorage.removeItem('locale');
  });

  it('shows the error it is given', () => {
    renderWithProviders(<SpecsHarness error="incomplete" />);
    expect(screen.getByRole('alert').textContent).toMatch(/name and a value/);
  });
});

function VariantsHarness({ suggestedOptions }) {
  const [names, setNames] = useState(['']);
  latest = names;
  return (
    <VariantsEditor
      optionNames={names}
      onOptionNamesChange={setNames}
      rows={[]}
      onRowsChange={() => {}}
      suggestedOptions={suggestedOptions}
    />
  );
}

describe('VariantsEditor suggestions', () => {
  it('fills the empty option first, then adds more', async () => {
    const user = userEvent.setup();
    renderWithProviders(<VariantsHarness suggestedOptions={['Colour', 'Storage', 'RAM']} />);

    await user.click(screen.getByRole('button', { name: 'Storage' }));
    expect(latest).toEqual(['Storage']);
    await user.click(screen.getByRole('button', { name: 'Colour' }));
    expect(latest).toEqual(['Storage', 'Colour']);
  });

  it('shows no suggestions when none are given (shops not selling online)', () => {
    renderWithProviders(<VariantsHarness />);
    expect(screen.queryByText('Suggested:')).toBeNull();
  });
});

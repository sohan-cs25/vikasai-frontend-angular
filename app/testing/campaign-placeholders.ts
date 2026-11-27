import { fireEvent, screen, within } from '@testing-library/angular';

/** The default test template (test_template_01): an image header and {{1}} in the body. */
export const HEADER_ROW = 'Header image link';
export const BODY_ROW = '{{1}} in the body';
export const FAKE_MEDIA_LINK = 'https://media.example.test/heat.jpg';

/** Maps both placeholders in the Add from audience dialog: a fixed link and the name. */
export async function mapDefaultPlaceholders(dialog: HTMLElement): Promise<void> {
  const header = await within(dialog).findByRole('group', { name: HEADER_ROW }, { timeout: 5000 });
  fireEvent.click(within(header).getByRole('radio', { name: 'Same link for everyone' }));
  fireEvent.input(await within(header).findByRole('textbox', { name: 'Link' }), {
    target: { value: FAKE_MEDIA_LINK },
  });
  const body = within(dialog).getByRole('group', { name: BODY_ROW });
  fireEvent.click(within(body).getByRole('radio', { name: 'From contact field' }));
  await within(body).findByRole('combobox', { name: 'Contact field' });
}

/** A choice from a mat-select (its panel opens in the overlay). */
export async function chooseOption(combobox: HTMLElement, option: string | RegExp) {
  const panel = await vi.waitFor(() => {
    if (combobox.getAttribute('aria-expanded') !== 'true') fireEvent.click(combobox);
    const found = document.getElementById(combobox.getAttribute('aria-controls') ?? '');
    if (!found) throw new Error('The list did not open');
    return found;
  });
  fireEvent.click(await within(panel).findByRole('option', { name: option }));
  void screen;
}

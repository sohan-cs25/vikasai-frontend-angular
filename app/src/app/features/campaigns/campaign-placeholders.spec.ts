// covers: FE-CMP-8 (placeholder mapping in Add from audience, attribute keys), FE-CMP-9
// (example CSV, Paste list placeholder columns), AC-FE-CMP-7
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { AddFromAudienceRequest } from '../../api/generated/models/add-from-audience-request';
import type { AddRecipientsRequest } from '../../api/generated/models/add-recipients-request';
import {
  BODY_ROW,
  FAKE_MEDIA_LINK,
  HEADER_ROW,
  chooseOption,
  mapDefaultPlaceholders,
} from '../../../../testing/campaign-placeholders';
import {
  FAKE_PAGE_CAMPAIGN_ID,
  fakeCampaignIn,
  fakeParameterSpec,
  fakeTemplate,
  fakeTemplateVersion,
} from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { seedCampaigns } from '../../../../testing/msw/handlers/campaigns';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { seedRecipients } from '../../../../testing/msw/handlers/recipients';
import { seedTemplates } from '../../../../testing/msw/handlers/templates';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { mappingRows } from '../../core/template-parameters';
import { MAP_EVERY_PLACEHOLDER } from './add-from-audience.dialog';
import {
  csvColumn,
  exampleCsv,
  rowOfParameterField,
  toParameterMapping,
  toRecipientParameters,
} from './campaign-placeholders';
import { EXAMPLE_CSV_NAME } from './upload-csv.dialog';

const PAGE = `/campaigns/${FAKE_PAGE_CAMPAIGN_ID}?tab=recipients`;
const FROM_AUDIENCE = `/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/recipients/from-audience`;
const WAIT = { timeout: 5000 };

const ROWS = mappingRows(
  fakeParameterSpec([
    { type: 'HEADER', format: 'IMAGE' },
    { type: 'BODY', text: 'Hello {{1}}, rain in {{2}}' },
    {
      type: 'BUTTONS',
      buttons: [{ type: 'URL', text: 'Open', url: 'https://example.test/{{1}}' }],
    },
  ]),
)!;

async function openDialog(
  button: 'Add from audience' | 'Upload CSV' | 'Paste list',
  permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES,
): Promise<HTMLElement> {
  const campaign = fakeCampaignIn('draft');
  seedCampaigns(campaign);
  seedRecipients(campaign.id, []);
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: PAGE, permissions });
  await screen.findByRole('heading', { level: 1, name: campaign.name });
  fireEvent.click(await screen.findByRole('button', { name: button }));
  return screen.findByRole('dialog');
}

async function chooseAudience(dialog: HTMLElement): Promise<void> {
  await chooseOption(
    await within(dialog).findByRole('combobox', { name: 'Audience' }),
    'Test audience 01',
  );
}

function recordFromAudience(): AddFromAudienceRequest[] {
  const bodies: AddFromAudienceRequest[] = [];
  server.use(
    http.post(apiPath(FROM_AUDIENCE), async ({ request }) => {
      bodies.push((await request.clone().json()) as AddFromAudienceRequest);
      return undefined;
    }),
  );
  return bodies;
}

describe('Campaign placeholders (FE-CMP-8, FE-CMP-9)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('the rules', () => {
    it('names the CSV columns as the backend reads them', () => {
      expect(ROWS.map(csvColumn)).toEqual(['header_link', 'body_1', 'body_2', 'button_0']);
    });

    it('the example CSV has every column and one row of instructions, no sample data', () => {
      expect(exampleCsv(ROWS)).toBe(
        'phone,name,header_link,body_1,body_2,button_0\r\n' +
          '+91 followed by the 10-digit number,Name (optional),https link to the header image file,' +
          'Value for {{1}} in the body,Value for {{2}} in the body,End of the link for button 1\r\n',
      );
    });

    it('writes {value} or {field} per placeholder, and pasted values by section', () => {
      expect(
        toParameterMapping(ROWS.slice(0, 2), {
          header__link: {
            source: 'value',
            value: ` ${FAKE_MEDIA_LINK} `,
            field: 'display_name',
            attribute: '',
          },
          body__1: { source: 'field', value: '', field: 'attribute', attribute: 'district' },
        }),
      ).toEqual({
        header: { link: { value: FAKE_MEDIA_LINK } },
        body: { '1': { field: 'attributes.district' } },
      });
      expect(
        toRecipientParameters(ROWS, { body__1: ' Meena ', body__2: '', button_0: 'x' }),
      ).toEqual({
        body: { '1': 'Meena' },
      });
      expect(toRecipientParameters(ROWS, {})).toBeUndefined();
      expect(rowOfParameterField('parameters.body.1.field')).toBe('body__1');
      expect(rowOfParameterField('audience_id')).toBeNull();
    });
  });

  describe('Add from audience (FE-CMP-8)', () => {
    // covers: AC-FE-CMP-7
    it('sends one source per placeholder: a fixed link and a suggested attribute key', async () => {
      const bodies = recordFromAudience();
      const dialog = await openDialog('Add from audience');
      await chooseAudience(dialog);
      await mapDefaultPlaceholders(dialog);
      const body = within(dialog).getByRole('group', { name: BODY_ROW });
      await chooseOption(
        within(body).getByRole('combobox', { name: 'Contact field' }),
        'Attribute…',
      );
      const key = await within(body).findByRole('combobox', { name: 'Attribute key' });
      fireEvent.focusIn(key);
      fireEvent.input(key, { target: { value: 'dis' } });
      fireEvent.click(await screen.findByRole('option', { name: 'district' }, WAIT));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]).toEqual({
        audience_id: '00000000-0000-4000-8000-0000000000f1',
        parameters: {
          header: { link: { value: FAKE_MEDIA_LINK } },
          body: { '1': { field: 'attributes.district' } },
        },
      });
    }, 15_000);

    it('Add is refused until every placeholder is mapped, and says which', async () => {
      const dialog = await openDialog('Add from audience');
      await chooseAudience(dialog);
      await within(dialog).findByRole('group', { name: HEADER_ROW }, WAIT);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      expect(await within(dialog).findByText(`Map ${BODY_ROW}.`)).toBeTruthy();
      expect(within(dialog).getByText(`Map ${HEADER_ROW}.`)).toBeTruthy();
      expect(within(dialog).getByText(MAP_EVERY_PLACEHOLDER)).toBeTruthy();
      expect(requestsTo('POST', `/api/v1${FROM_AUDIENCE}`)).toHaveLength(0);
    });

    it('a fixed media link must be https before sending', async () => {
      const dialog = await openDialog('Add from audience');
      await chooseAudience(dialog);
      await mapDefaultPlaceholders(dialog);
      const header = within(dialog).getByRole('group', { name: HEADER_ROW });
      fireEvent.input(within(header).getByRole('textbox', { name: 'Link' }), {
        target: { value: 'http://media.example.test/heat.jpg' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      expect(
        await within(header).findByText('The link must be a full https:// link.'),
      ).toBeTruthy();
      expect(requestsTo('POST', `/api/v1${FROM_AUDIENCE}`)).toHaveLength(0);
    });

    it('without contacts.read the key is typed and no attribute keys are requested', async () => {
      const bodies = recordFromAudience();
      const dialog = await openDialog(
        'Add from audience',
        ALL_PERMISSION_CODES.filter((c) => c !== 'contacts.read'),
      );
      await chooseAudience(dialog);
      await mapDefaultPlaceholders(dialog);
      const body = within(dialog).getByRole('group', { name: BODY_ROW });
      await chooseOption(
        within(body).getByRole('combobox', { name: 'Contact field' }),
        'Attribute…',
      );
      fireEvent.input(await within(body).findByRole('combobox', { name: 'Attribute key' }), {
        target: { value: 'village' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]!.parameters!.body).toEqual({ '1': { field: 'attributes.village' } });
      expect(requestsUnder('/api/v1/contacts/attribute-keys')).toHaveLength(0);
    });

    it('a template without placeholders sends no parameters', async () => {
      seedTemplates([
        fakeTemplate({ current_version: fakeTemplateVersion([{ type: 'BODY', text: 'Hi' }]) }),
      ]);
      const bodies = recordFromAudience();
      const dialog = await openDialog('Add from audience');
      await chooseAudience(dialog);
      expect(
        await within(dialog).findByText('The template has no placeholders to fill.', {}, WAIT),
      ).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]).toEqual({ audience_id: '00000000-0000-4000-8000-0000000000f1' });
    });

    it("shows the backend's error on a placeholder in its row", async () => {
      server.use(
        http.post(apiPath(FROM_AUDIENCE), () =>
          errorResponse(400, 'validation_error', 'x', {
            details: [
              {
                field: 'parameters.body.1.field',
                code: 'x',
                message: 'This contact field is not valid.',
              },
            ],
          }),
        ),
      );
      const dialog = await openDialog('Add from audience');
      await chooseAudience(dialog);
      await mapDefaultPlaceholders(dialog);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      const body = within(dialog).getByRole('group', { name: BODY_ROW });
      expect(
        await within(body).findByText('This contact field is not valid.', {}, WAIT),
      ).toBeTruthy();
    });
  });

  describe('Upload CSV and Paste list (FE-CMP-9)', () => {
    it("lists the template's columns and downloads the example file", async () => {
      const created: Blob[] = [];
      const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
      const original = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
      urlApi.createObjectURL = (blob: Blob) => {
        created.push(blob);
        return 'blob:example';
      };
      urlApi.revokeObjectURL = () => undefined;
      const clicked: HTMLAnchorElement[] = [];
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        clicked.push(this);
      });
      try {
        const dialog = await openDialog('Upload CSV');
        const columns = await within(dialog).findByText(/This template's columns:/, {}, WAIT);
        expect(columns.textContent?.replace(/\s+/g, ' ').trim()).toBe(
          "This template's columns: header_link, body_1.",
        );
        fireEvent.click(within(dialog).getByRole('button', { name: 'Download example CSV' }));
        expect(clicked[0]!.download).toBe(EXAMPLE_CSV_NAME);
        expect(await created[0]!.text()).toBe(
          'phone,name,header_link,body_1\r\n' +
            '+91 followed by the 10-digit number,Name (optional),https link to the header image file,' +
            'Value for {{1}} in the body\r\n',
        );
      } finally {
        click.mockRestore();
        urlApi.createObjectURL = original.create;
        urlApi.revokeObjectURL = original.revoke;
      }
    });

    it('Paste list has a column per placeholder and sends the values', async () => {
      const bodies: AddRecipientsRequest[] = [];
      server.use(
        http.post(
          apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/recipients`),
          async ({ request }) => {
            bodies.push((await request.clone().json()) as AddRecipientsRequest);
            return undefined;
          },
        ),
      );
      const dialog = await openDialog('Paste list');
      const value = await within(dialog).findByRole(
        'textbox',
        { name: `${BODY_ROW}, row 1` },
        WAIT,
      );
      expect(within(dialog).getByRole('columnheader', { name: HEADER_ROW })).toBeTruthy();
      fireEvent.input(within(dialog).getByRole('textbox', { name: 'Phone, row 1' }), {
        target: { value: '+15550100031' },
      });
      fireEvent.input(value, { target: { value: 'Meena' } });
      fireEvent.input(within(dialog).getByRole('textbox', { name: `${HEADER_ROW}, row 1` }), {
        target: { value: FAKE_MEDIA_LINK },
      });
      // A row added later has the columns too.
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add row' }));
      expect(within(dialog).getByRole('textbox', { name: `${BODY_ROW}, row 4` })).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]!.recipients).toEqual([
        {
          phone: '+15550100031',
          name: null,
          parameters: { header: { link: FAKE_MEDIA_LINK }, body: { '1': 'Meena' } },
        },
      ]);
    });
  });
});

import { test } from '../fixtures/roleTest';
import { TemplatesPage, InstrumentType } from '../pages/TemplatesPage';

const instrumentTypes: InstrumentType[] = ['RetroSign GRX', 'LTL3500'];

const togglesByType: Record<InstrumentType, Record<string, boolean>> = {
  'RetroSign GRX': { 'Single Shot': true, 'Pass/Fail Check': true, 'Take Picture': false },
  'LTL3500': { 'Auto Macro Picture': true },
};

for (const instrumentType of instrumentTypes) {
  test(`Operator Template CRUD for ${instrumentType}`, async ({ sharedPage }) => {
    test.setTimeout(60_000);

    const templates = new TemplatesPage(sharedPage);

    // Keep the name within the field's 30-character limit
    const prefix = instrumentType === 'RetroSign GRX' ? 'GRX' : 'LTL';
    const templateName = `Test ${prefix} ${Date.now()}`.slice(0, 30);

    await templates.open(instrumentType);

    await templates.createTemplate({
      name: templateName,
      toggles: togglesByType[instrumentType],
    });

    await templates.deleteTemplate(templateName);
  });
}
import path from 'path';
import { test, expect } from '../fixtures/roleTest';
import { ReportTemplatesPage, ReportInstrumentType } from '../pages/ReportTemplatesPage';

const instrumentTypes: ReportInstrumentType[] = ['RetroSign GRX', 'LTL3500'];

// Real Word template exported from the app: contains {{field.Notes}},
// {{field.Rd}}, {{field.Rl}} and {{field.Warning}} placeholders.
const fixtureFile = path.resolve(__dirname, '../fixtures/report-template.docx');
const uploadedTemplateName = path.basename(fixtureFile);

for (const instrumentType of instrumentTypes) {
  test(`Report Template upload for ${instrumentType}`, async ({ sharedPage }) => {
    test.setTimeout(90_000);

    const reportTemplates = new ReportTemplatesPage(sharedPage);
    await reportTemplates.open(instrumentType);

    const saveMessage = await reportTemplates.uploadTemplate(fixtureFile, 'Measurement Time');
    expect(saveMessage?.toLowerCase()).toContain('saved');

    const editMessage = await reportTemplates.editTemplate(uploadedTemplateName);
    expect(editMessage?.toLowerCase()).toContain('updated');

    const downloadResult = await reportTemplates.downloadTemplate(uploadedTemplateName);
    expect(downloadResult.message?.toLowerCase()).toContain('download');

    const deleteMessage = await reportTemplates.deleteTemplate(uploadedTemplateName);
    expect(deleteMessage).not.toBe('');

    const permanentDeleteMessage = await reportTemplates.permanentlyDeleteTemplate(uploadedTemplateName);
    expect(permanentDeleteMessage).not.toBe('');
  });
}

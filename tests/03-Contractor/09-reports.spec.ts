import fs from 'fs';
import path from 'path';
import { test, expect } from '../fixtures/roleTest';
import { ReportTemplatesPage, ReportInstrumentType } from '../pages/ReportTemplatesPage';
import { ReportsPage } from '../pages/ReportsPage';

const instrumentTypes: ReportInstrumentType[] = ['RetroSign GRX', 'LTL3500'];

// Real Word template exported from the app: contains {{field.Notes}},
// {{field.Rd}}, {{field.Rl}} and {{field.Warning}} placeholders (all mapped
// to "Measurement Time" during upload) plus one manual, non-template-mapped
// field ("Operator Name") filled in at report-creation time. Same fixture
// Engineer's 08-reportTemplates.spec.ts uses.
const sourceFixture = path.resolve(__dirname, '../fixtures/report-template.docx');

for (const instrumentType of instrumentTypes) {
  test(`Report creation, approval and cleanup for ${instrumentType}`, async ({ sharedPage }) => {
    test.setTimeout(120_000);

    // Upload the fixture under a uniquely-named copy rather than its own
    // name. ReportTemplatesPage finds rows purely by visible name, and this
    // environment already has other templates literally named
    // "report-template.docx" (pre-existing test data, plus whatever
    // Engineer's own report-template test leaves behind) — reusing that
    // exact name risks this test's delete step matching the wrong row.
    const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const templateName = `report-template-${uniqueId}.docx`;
    const uploadPath = path.resolve(__dirname, `../fixtures/${templateName}`);
    fs.copyFileSync(sourceFixture, uploadPath);

    try {
      // 1. Create the report template for this instrument type.
      const reportTemplates = new ReportTemplatesPage(sharedPage);
      await reportTemplates.open(instrumentType);

      const uploadMessage = await reportTemplates.uploadTemplate(uploadPath, 'Measurement Time');
      expect(uploadMessage?.toLowerCase()).toContain('saved');

      // 2. In "All Reports", create a new report from that template.
      const reports = new ReportsPage(sharedPage);
      await reports.open(instrumentType);

      const reportName = `QA Report ${uniqueId}`;
      const createMessage = await reports.createReport({
        templateName,
        seriesName: 'Default Series',
        manualFields: { 'Operator Name': 'Automated Test Operator' },
        reportName,
      });
      expect(createMessage?.toLowerCase()).toContain('created');

      // 3. Open the report and approve it via "Skip & Approve".
      await reports.openReport(reportName);
      const approveMessage = await reports.approveReport();
      expect(approveMessage?.toLowerCase()).toContain('approved');

      // 4. Share the approved report with a random external (yopmail) address
      // before deleting it.
      const shareEmail = `qa-share-${uniqueId}@yopmail.com`;
      const shareMessage = await reports.shareReport(shareEmail);
      expect(shareMessage?.toLowerCase()).toContain('shared');

      // 5. Delete the (now shared, approved) report.
      const deleteReportMessage = await reports.deleteReport();
      expect(deleteReportMessage?.toLowerCase()).toContain('delet');

      // 6. Back in the template section, delete the report template too.
      // deleteReport() leaves the page on the Reports list, not Report
      // templates — and both pages have their own "Search" box, so without
      // navigating back first, deleteTemplate()'s search would silently
      // type into the Reports list's search box instead and never find the
      // template's row (confirmed live: this is what actually happened).
      await reportTemplates.open(instrumentType);
      const deleteTemplateMessage = await reportTemplates.deleteTemplate(templateName);
      expect(deleteTemplateMessage).not.toBe('');
    } finally {
      fs.rmSync(uploadPath, { force: true });
    }
  });
}

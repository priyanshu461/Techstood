import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export interface InvoiceReceiptData {
  invoiceNumber: string;
  studentName: string;
  studentEmail?: string;
  courseTitle: string;
  amountPaid: number;
  validityLabel: string;
  purchasedDate: string;
  expiresDate?: string | null;
  paymentStatus?: string;
  platformName?: string;
}

const escapeHtml = (input: string): string =>
  input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const buildInvoiceHtml = (data: InvoiceReceiptData): string => {
  const brand = escapeHtml(data.platformName || 'TechStood Learning');
  const student = escapeHtml(data.studentName || 'Student');
  const email = escapeHtml(data.studentEmail || '');
  const course = escapeHtml(data.courseTitle || 'TechStood Batch');
  const inv = escapeHtml(data.invoiceNumber);
  const status = escapeHtml(data.paymentStatus || 'PAID');
  const amount = Number.isFinite(data.amountPaid) ? data.amountPaid : 0;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Invoice ${inv} - ${brand}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background:#f8fafc; color:#0f172a; margin:0; padding:32px; }
  .card { max-width:740px; margin:0 auto; background:#fff; border:1px solid #e2e8f0; border-radius:16px; overflow:hidden; box-shadow:0 10px 30px rgba(15,23,42,.06); }
  .head { background:#0f172a; color:#fff; padding:24px 32px; display:flex; justify-content:space-between; align-items:center; }
  .head h1 { margin:0; font-size:22px; letter-spacing:.5px; }
  .head span { font-size:12px; color:#fbbf24; font-weight:700; text-transform:uppercase; }
  .badge { background:#059669; color:#fff; padding:6px 14px; border-radius:999px; font-size:12px; font-weight:800; }
  .body { padding:28px 32px; }
  .grid { display:flex; justify-content:space-between; gap:24px; margin-bottom:24px; flex-wrap:wrap; }
  .label { font-size:11px; text-transform:uppercase; color:#64748b; font-weight:700; margin-bottom:4px; }
  .val { font-size:14px; font-weight:700; color:#0f172a; }
  table { width:100%; border-collapse:collapse; margin-top:12px; }
  th { text-align:left; font-size:11px; text-transform:uppercase; color:#64748b; border-bottom:2px solid #e2e8f0; padding:10px 0; }
  td { padding:14px 0; border-bottom:1px solid #f1f5f9; font-size:14px; }
  .total { text-align:right; margin-top:20px; font-size:18px; font-weight:800; color:#0f172a; }
  .foot { padding:18px 32px; background:#f8fafc; border-top:1px solid #e2e8f0; font-size:12px; color:#64748b; display:flex; justify-content:space-between; }
  @media print { body { background:#fff; padding:0; } .card { box-shadow:none; border:none; } }
</style>
</head>
<body>
  <div class="card">
    <div class="head">
      <div>
        <span>Official Payment Receipt</span>
        <h1>${brand}</h1>
      </div>
      <div class="badge">${status}</div>
    </div>
    <div class="body">
      <div class="grid">
        <div>
          <div class="label">Billed To</div>
          <div class="val">${student}</div>
          ${email ? `<div style="font-size:12px;color:#475569;margin-top:2px;">${email}</div>` : ''}
        </div>
        <div style="text-align:right;">
          <div class="label">Invoice Number</div>
          <div class="val">${inv}</div>
          <div class="label" style="margin-top:10px;">Purchase Date</div>
          <div class="val">${escapeHtml(data.purchasedDate)}</div>
        </div>
      </div>
      <table>
        <thead>
          <tr><th>Course / Batch</th><th>Validity</th><th style="text-align:right;">Amount</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${course}</strong></td>
            <td>${escapeHtml(data.validityLabel)}${data.expiresDate ? `<br/><small style="color:#64748b;">Valid till ${escapeHtml(data.expiresDate)}</small>` : ''}</td>
            <td style="text-align:right;font-weight:700;">₹${amount.toLocaleString('en-IN')}</td>
          </tr>
        </tbody>
      </table>
      <div class="total">Total Paid: ₹${amount.toLocaleString('en-IN')}</div>
    </div>
    <div class="foot">
      <span>This is a computer-generated receipt and requires no physical signature.</span>
      <span>${brand}</span>
    </div>
  </div>
</body>
</html>`;
};

export const downloadOrShareInvoice = async (
  data: InvoiceReceiptData,
): Promise<void> => {
  const html = buildInvoiceHtml(data);
  const safeInv = data.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_');

  if (Platform.OS === 'web') {
    const win = typeof window !== 'undefined' ? window.open('', '_blank') : null;
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      setTimeout(() => win.print(), 300);
      return;
    }
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TechStood_Invoice_${safeInv}.html`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  const fileUri = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}TechStood_Invoice_${safeInv}.html`;
  await FileSystem.writeAsStringAsync(fileUri, html, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'text/html',
      dialogTitle: `Save or Print Invoice ${data.invoiceNumber}`,
    });
  }
};

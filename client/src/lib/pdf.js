import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateTime, formatDurationHuman, formatMoney } from './format';

export function downloadInvoicePdf(invoice) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const currency = invoice.currency || '$';
  const restaurantName = invoice.restaurant_name || 'Saffron & Hearth Bistro';

  doc.setFontSize(20);
  doc.setTextColor(28, 25, 23);
  doc.text(restaurantName, 40, 52);

  doc.setFontSize(10);
  doc.setTextColor(120, 113, 108);
  doc.text('OFFICIAL DINING INVOICE', 40, 70);

  doc.setFontSize(11);
  doc.setTextColor(28, 25, 23);
  doc.text(`Invoice #: ${invoice.invoice_number}`, 40, 102);
  doc.text(`Table #: Table ${invoice.table_number}`, 40, 118);
  doc.text(`Issued: ${formatDateTime(invoice.created_at)}`, 40, 134);

  if (invoice.started_at) {
    const duration = formatDurationHuman(invoice.started_at, invoice.ended_at || invoice.created_at);
    doc.text(`Dining Duration: ${duration}`, 350, 102);
    doc.text(`Orders Placed: ${invoice.order_times?.length || 1}`, 350, 118);
  }

  const rows = (invoice.items || []).map((item) => [
    `Round ${item.round || 1}`,
    item.name,
    String(item.quantity),
    formatMoney(item.unit_price, currency),
    formatMoney(item.line_total, currency),
  ]);

  autoTable(doc, {
    startY: 156,
    head: [['Round', 'Dish', 'Qty', 'Unit Price', 'Line Total']],
    body: rows,
    theme: 'striped',
    headStyles: { fillColor: [217, 119, 6], textColor: 255 },
    styles: { fontSize: 10, cellPadding: 8 },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
  });

  const finalY = (doc.lastAutoTable?.finalY || 240) + 24;
  const rightX = 555;

  doc.setFontSize(11);
  doc.setTextColor(87, 83, 78);
  doc.text(`Subtotal:`, 390, finalY);
  doc.text(formatMoney(invoice.subtotal, currency), rightX, finalY, { align: 'right' });

  doc.text(`Tax (${invoice.tax_percent ?? 5}%):`, 390, finalY + 20);
  doc.text(formatMoney(invoice.tax, currency), rightX, finalY + 20, { align: 'right' });

  doc.setDrawColor(214, 211, 209);
  doc.line(390, finalY + 30, rightX, finalY + 30);

  doc.setFontSize(14);
  doc.setTextColor(28, 25, 23);
  doc.text(`Grand Total:`, 390, finalY + 50);
  doc.text(formatMoney(invoice.total, currency), rightX, finalY + 50, { align: 'right' });

  doc.setFontSize(9);
  doc.setTextColor(120, 113, 108);
  doc.text('Thank you for dining with us!', 40, finalY + 90);

  doc.save(`${invoice.invoice_number}.pdf`);
}

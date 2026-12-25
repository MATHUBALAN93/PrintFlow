import ExcelJS from 'exceljs';
import * as reportRepository from '../repositories/report.repository';
import type { ExcelReportQuery } from '../schemas/report.schema';

export async function buildOrdersExcelBuffer(orders: Array<{
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  createdAt: Date;
  completedAt: Date | null;
  customer: { fullName: string; email: string; phone: string };
  documents: Array<{ originalFileName: string; selectedPageCount: number; copies: number }>;
  activeQuotation: { totalAmountPaise: number } | null;
}>): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'PrintFlow';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Orders Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'Order ID', key: 'orderNumber', width: 22 },
    { header: 'Customer Name', key: 'customerName', width: 24 },
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Phone Number', key: 'phone', width: 18 },
    { header: 'Document Names', key: 'documentNames', width: 38 },
    { header: 'Page Count', key: 'pageCount', width: 14 },
    { header: 'Total Copies', key: 'totalCopies', width: 14 },
    { header: 'Quotation Amount (INR)', key: 'quotationAmountInr', width: 22 },
    { header: 'Payment Status', key: 'paymentStatus', width: 18 },
    { header: 'Printing Status', key: 'printingStatus', width: 20 },
    { header: 'Order Creation Date', key: 'createdAt', width: 22 },
    { header: 'Completion Date', key: 'completedAt', width: 22 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

  for (const order of orders) {
    const pageCount = order.documents.reduce((sum, d) => sum + d.selectedPageCount, 0);
    const totalCopies = order.documents.reduce((sum, d) => sum + d.copies, 0);
    const documentNames = order.documents.map((d) => d.originalFileName).join(', ');
    const quotationAmountInr =
      order.activeQuotation !== null
        ? Number((order.activeQuotation.totalAmountPaise / 100).toFixed(2))
        : null;

    const row = sheet.addRow({
      orderNumber: order.orderNumber,
      customerName: order.customer.fullName,
      email: order.customer.email,
      phone: order.customer.phone,
      documentNames,
      pageCount,
      totalCopies,
      quotationAmountInr,
      paymentStatus: order.paymentStatus,
      printingStatus: order.orderStatus,
      createdAt: order.createdAt,
      completedAt: order.completedAt ?? '',
    });

    const amountCell = row.getCell('quotationAmountInr');
    if (quotationAmountInr !== null) {
      amountCell.numFmt = '₹#,##0.00';
    }
    row.getCell('createdAt').numFmt = 'yyyy-mm-dd hh:mm';
    if (order.completedAt) {
      row.getCell('completedAt').numFmt = 'yyyy-mm-dd hh:mm';
    }
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function generateOrdersExcelReport(shopId: string, query: ExcelReportQuery) {
  const orders = await reportRepository.findOrdersForExcelReport(shopId, query);
  const buffer = await buildOrdersExcelBuffer(orders);
  const dateStamp = new Date().toISOString().slice(0, 10);
  return {
    buffer,
    fileName: `printflow-orders-${dateStamp}.xlsx`,
    rowCount: orders.length,
  };
}

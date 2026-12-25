export type EmailTemplateKey =
  | 'ORDER_RECEIVED'
  | 'QUOTATION_GENERATED'
  | 'PAYMENT_RECEIVED'
  | 'ORDER_ACCEPTED_UNDER_PROCESS'
  | 'PRINTING_STARTED'
  | 'ORDER_READY_FOR_PICKUP'
  | 'ORDER_CANCELLED'
  | 'REFUND_INFORMATION';

export interface EmailTemplateContext {
  shop: {
    name: string;
    email: string;
    phone: string;
    address: string;
    businessHours: string;
    pickupInstructions: string;
  };
  customerName: string;
  orderNumber: string;
  trackingUrl?: string;
  documentCount?: number;
  totalEstimatedPages?: number;
  quotationVersion?: number;
  totalAmountPaise?: number;
  validUntil?: Date | string;
  gatewayPaymentId?: string;
  cancellationReason?: string;
  refundId?: string;
  refundReason?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInrFromPaise(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

function formatTimestamp(val: Date | string): string {
  const d = typeof val === 'string' ? new Date(val) : val;
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

function wrapLayout(params: {
  shop: EmailTemplateContext['shop'];
  heading: string;
  orderNumber: string;
  customerName: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): string {
  const ctaBlock =
    params.ctaUrl && params.ctaLabel
      ? `<p style="margin:24px 0 8px 0;">
           <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background-color:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 20px;border-radius:6px;">
             ${escapeHtml(params.ctaLabel)}
           </a>
         </p>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
          <tr>
            <td style="background-color:#0f172a;color:#ffffff;padding:20px 24px;">
              <div style="font-size:18px;font-weight:700;letter-spacing:-0.01em;">${escapeHtml(params.shop.name)}</div>
              <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">Order ID: ${escapeHtml(params.orderNumber)}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;font-size:14px;line-height:1.6;color:#334155;">
              <h2 style="margin:0 0 12px 0;font-size:18px;color:#0f172a;">${escapeHtml(params.heading)}</h2>
              <p style="margin:0 0 14px 0;">Hello ${escapeHtml(params.customerName)},</p>
              ${params.bodyHtml}
              ${ctaBlock}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f1f5f9;padding:18px 24px;border-top:1px solid #e2e8f0;font-size:12px;color:#475569;line-height:1.5;">
              <strong style="color:#0f172a;">${escapeHtml(params.shop.name)}</strong><br />
              ${escapeHtml(params.shop.address)}<br />
              Hours: ${escapeHtml(params.shop.businessHours)}<br />
              Phone: ${escapeHtml(params.shop.phone)} • Email: ${escapeHtml(params.shop.email)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderEmailTemplate(
  key: EmailTemplateKey,
  ctx: EmailTemplateContext
): { subject: string; html: string } {
  const orderRef = escapeHtml(ctx.orderNumber);

  switch (key) {
    case 'ORDER_RECEIVED': {
      const subject = `[${ctx.shop.name}] Order Received — ${ctx.orderNumber}`;
      const bodyHtml = `
        <p style="margin:0 0 12px 0;">
          Thank you for placing your printing order with us. We have received your documents and our team will review them shortly to prepare your quotation.
        </p>
        <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px 16px;margin:12px 0;">
          <strong>Order ID:</strong> ${orderRef}<br />
          ${ctx.documentCount !== undefined ? `<strong>Documents:</strong> ${ctx.documentCount} PDF(s)<br />` : ''}
          ${ctx.totalEstimatedPages !== undefined ? `<strong>Estimated Printable Pages:</strong> ${ctx.totalEstimatedPages}` : ''}
        </div>
        <p style="margin:0;">You can track your order status at any time using your private tracking link below.</p>
      `;
      return {
        subject,
        html: wrapLayout({
          shop: ctx.shop,
          heading: 'Order Received',
          orderNumber: ctx.orderNumber,
          customerName: ctx.customerName,
          bodyHtml,
          ctaLabel: ctx.trackingUrl ? 'Track Your Order' : undefined,
          ctaUrl: ctx.trackingUrl,
        }),
      };
    }

    case 'QUOTATION_GENERATED': {
      const amount =
        ctx.totalAmountPaise !== undefined ? formatInrFromPaise(ctx.totalAmountPaise) : 'Ready';
      const subject = `[${ctx.shop.name}] Quotation Ready (${amount}) — ${ctx.orderNumber}`;
      const bodyHtml = `
        <p style="margin:0 0 12px 0;">
          We have reviewed your documents and prepared your verified printing quotation${ctx.quotationVersion ? ` (Version ${ctx.quotationVersion})` : ''}.
        </p>
        <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px 16px;margin:12px 0;">
          <strong>Order ID:</strong> ${orderRef}<br />
          <strong>Total Payable:</strong> ${escapeHtml(amount)}<br />
          ${ctx.validUntil ? `<strong>Valid Until:</strong> ${escapeHtml(formatTimestamp(ctx.validUntil))}` : ''}
        </div>
        <p style="margin:0;">Please open your order link below to review the breakdown and complete your payment securely via Razorpay.</p>
      `;
      return {
        subject,
        html: wrapLayout({
          shop: ctx.shop,
          heading: 'Quotation Generated',
          orderNumber: ctx.orderNumber,
          customerName: ctx.customerName,
          bodyHtml,
          ctaLabel: ctx.trackingUrl ? 'View Quotation & Pay Online' : undefined,
          ctaUrl: ctx.trackingUrl,
        }),
      };
    }

    case 'PAYMENT_RECEIVED': {
      const amount =
        ctx.totalAmountPaise !== undefined ? formatInrFromPaise(ctx.totalAmountPaise) : '';
      const subject = `[${ctx.shop.name}] Payment Received — ${ctx.orderNumber}`;
      const bodyHtml = `
        <p style="margin:0 0 12px 0;">
          We have received and verified your payment. Your print order is now confirmed!
        </p>
        <div style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;padding:12px 16px;margin:12px 0;color:#065f46;">
          <strong>Order ID:</strong> ${orderRef}<br />
          ${amount ? `<strong>Amount Paid:</strong> ${escapeHtml(amount)}<br />` : ''}
          ${ctx.gatewayPaymentId ? `<strong>Transaction ID:</strong> ${escapeHtml(ctx.gatewayPaymentId)}` : ''}
        </div>
        <p style="margin:0;">We will notify you when printing begins and when your documents are ready for pickup.</p>
      `;
      return {
        subject,
        html: wrapLayout({
          shop: ctx.shop,
          heading: 'Payment Confirmed',
          orderNumber: ctx.orderNumber,
          customerName: ctx.customerName,
          bodyHtml,
          ctaLabel: ctx.trackingUrl ? 'View Order Status' : undefined,
          ctaUrl: ctx.trackingUrl,
        }),
      };
    }

    case 'ORDER_ACCEPTED_UNDER_PROCESS': {
      const subject = `[${ctx.shop.name}] Order Accepted & Under Review — ${ctx.orderNumber}`;
      const bodyHtml = `
        <p style="margin:0 0 12px 0;">
          Your print order <strong>${orderRef}</strong> has been accepted by our team and is currently under process.
        </p>
        <p style="margin:0;">We will keep you updated as soon as your quotation or print status progresses.</p>
      `;
      return {
        subject,
        html: wrapLayout({
          shop: ctx.shop,
          heading: 'Order Accepted & Under Process',
          orderNumber: ctx.orderNumber,
          customerName: ctx.customerName,
          bodyHtml,
          ctaLabel: ctx.trackingUrl ? 'Track Order Progress' : undefined,
          ctaUrl: ctx.trackingUrl,
        }),
      };
    }

    case 'PRINTING_STARTED': {
      const subject = `[${ctx.shop.name}] Printing Started — ${ctx.orderNumber}`;
      const bodyHtml = `
        <p style="margin:0 0 12px 0;">
          Good news! Our shop has started printing your documents for order <strong>${orderRef}</strong>.
        </p>
        <p style="margin:0;">You will receive another email as soon as your printouts and binding are complete and ready for collection.</p>
      `;
      return {
        subject,
        html: wrapLayout({
          shop: ctx.shop,
          heading: 'Printing Started',
          orderNumber: ctx.orderNumber,
          customerName: ctx.customerName,
          bodyHtml,
          ctaLabel: ctx.trackingUrl ? 'Track Order Progress' : undefined,
          ctaUrl: ctx.trackingUrl,
        }),
      };
    }

    case 'ORDER_READY_FOR_PICKUP': {
      const subject = `[${ctx.shop.name}] Ready for Pickup — ${ctx.orderNumber}`;
      const bodyHtml = `
        <div style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;padding:14px 16px;margin:0 0 14px 0;color:#065f46;font-weight:600;">
          Your print order is ready! You can collect your documents from our shop during business hours.
        </div>
        <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px 16px;margin:12px 0;">
          <strong>Order ID:</strong> ${orderRef}<br />
          <strong>Pickup Instructions:</strong> ${escapeHtml(ctx.shop.pickupInstructions)}<br />
          <strong>Address:</strong> ${escapeHtml(ctx.shop.address)}<br />
          <strong>Business Hours:</strong> ${escapeHtml(ctx.shop.businessHours)}
        </div>
      `;
      return {
        subject,
        html: wrapLayout({
          shop: ctx.shop,
          heading: 'Your Print Order Is Ready for Pickup',
          orderNumber: ctx.orderNumber,
          customerName: ctx.customerName,
          bodyHtml,
          ctaLabel: ctx.trackingUrl ? 'View Order Details' : undefined,
          ctaUrl: ctx.trackingUrl,
        }),
      };
    }

    case 'ORDER_CANCELLED': {
      const subject = `[${ctx.shop.name}] Order Cancelled — ${ctx.orderNumber}`;
      const bodyHtml = `
        <p style="margin:0 0 12px 0;">
          Your print order <strong>${orderRef}</strong> has been cancelled.
        </p>
        ${
          ctx.cancellationReason
            ? `<div style="background-color:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:12px 16px;margin:12px 0;color:#991b1b;">
                 <strong>Reason:</strong> ${escapeHtml(ctx.cancellationReason)}
               </div>`
            : ''
        }
        <p style="margin:0;">If you made a payment for this order or have any questions, please contact us using the shop details below.</p>
      `;
      return {
        subject,
        html: wrapLayout({
          shop: ctx.shop,
          heading: 'Order Cancelled',
          orderNumber: ctx.orderNumber,
          customerName: ctx.customerName,
          bodyHtml,
          ctaLabel: ctx.trackingUrl ? 'View Order Details' : undefined,
          ctaUrl: ctx.trackingUrl,
        }),
      };
    }

    case 'REFUND_INFORMATION': {
      const amount =
        ctx.totalAmountPaise !== undefined ? formatInrFromPaise(ctx.totalAmountPaise) : '';
      const subject = `[${ctx.shop.name}] Refund Update — ${ctx.orderNumber}`;
      const bodyHtml = `
        <p style="margin:0 0 12px 0;">
          Here is an update regarding a payment refund for order <strong>${orderRef}</strong>.
        </p>
        <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px 16px;margin:12px 0;">
          <strong>Order ID:</strong> ${orderRef}<br />
          ${amount ? `<strong>Amount:</strong> ${escapeHtml(amount)}<br />` : ''}
          ${ctx.refundId ? `<strong>Refund Reference:</strong> ${escapeHtml(ctx.refundId)}<br />` : ''}
          ${ctx.refundReason ? `<strong>Details:</strong> ${escapeHtml(ctx.refundReason)}` : ''}
        </div>
        <p style="margin:0;">Refunds typically reflect in your original payment method within 5–7 business days.</p>
      `;
      return {
        subject,
        html: wrapLayout({
          shop: ctx.shop,
          heading: 'Refund Information',
          orderNumber: ctx.orderNumber,
          customerName: ctx.customerName,
          bodyHtml,
          ctaLabel: ctx.trackingUrl ? 'View Order Status' : undefined,
          ctaUrl: ctx.trackingUrl,
        }),
      };
    }
  }
}

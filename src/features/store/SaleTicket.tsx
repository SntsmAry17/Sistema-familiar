import { formatMoney, formatQuantity } from '../../lib/inventory';
import { PAYMENT_METHOD_LABELS } from '../../lib/pos';
import type { SaleDetail } from '../../types';

export function SaleTicket({ sale }: { sale: SaleDetail }) {
  return (
    <article className="sale-ticket" aria-label={`Ticket de venta ${sale.sale_number}`}>
      <header>
        <strong>Ticket #{sale.sale_number}</strong>
        <span>{new Date(sale.completed_at).toLocaleString('es-SV')}</span>
      </header>
      <div className="ticket-lines">
        {sale.items.map((item) => (
          <div key={item.id} className="ticket-line">
            <span>{item.product_name}</span>
            <small>{formatQuantity(item.quantity)} × {item.presentation_name}</small>
            <strong>{formatMoney(item.line_total)}</strong>
          </div>
        ))}
      </div>
      <dl className="ticket-totals">
        <div><dt>Total</dt><dd>{formatMoney(sale.total_amount)}</dd></div>
        <div><dt>Recibido</dt><dd>{formatMoney(sale.received_amount)}</dd></div>
        <div><dt>Cambio</dt><dd>{formatMoney(sale.change_amount)}</dd></div>
        {sale.balance_due > 0 ? <div><dt>Pendiente</dt><dd>{formatMoney(sale.balance_due)}</dd></div> : null}
      </dl>
      {sale.customer ? <p>Cliente: {sale.customer.name}</p> : null}
      <div className="ticket-payments">
        {sale.payments.map((payment) => (
          <span key={payment.id}>{PAYMENT_METHOD_LABELS[payment.method]}: {formatMoney(payment.amount)}</span>
        ))}
      </div>
    </article>
  );
}

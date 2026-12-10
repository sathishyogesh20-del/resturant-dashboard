import { db } from '../db/index.js';

export function getSettings() {
  return db
    .prepare('SELECT restaurant_name, tax_percent, currency FROM settings WHERE id = 1')
    .get();
}

export function getTablesOverview() {
  const tables = db
    .prepare(`
      SELECT
        t.id,
        t.number,
        t.status,
        s.id AS active_session_id,
        s.started_at AS session_started_at,
        (
          SELECT COUNT(*)
          FROM orders o
          WHERE o.session_id = s.id
        ) AS order_count,
        (
          SELECT COUNT(*)
          FROM orders o
          WHERE o.session_id = s.id AND o.status != 'served'
        ) AS active_order_count,
        (
          SELECT MIN(o.placed_at)
          FROM orders o
          WHERE o.session_id = s.id AND o.status != 'served'
        ) AS earliest_active_order_at
      FROM tables t
      LEFT JOIN sessions s ON s.table_id = t.id AND s.status = 'active'
      ORDER BY t.number ASC
    `)
    .all();

  return tables;
}

export function attachItemsToOrders(orders) {
  if (!orders.length) return [];
  const orderIds = orders.map((o) => o.id);
  const placeholders = orderIds.map(() => '?').join(',');
  const items = db
    .prepare(`
      SELECT
        id,
        order_id,
        menu_item_id,
        name_snapshot,
        price_snapshot,
        prep_minutes_snapshot,
        quantity
      FROM order_items
      WHERE order_id IN (${placeholders})
      ORDER BY id ASC
    `)
    .all(...orderIds);

  const itemsByOrder = new Map();
  for (const item of items) {
    if (!itemsByOrder.has(item.order_id)) {
      itemsByOrder.set(item.order_id, []);
    }
    itemsByOrder.get(item.order_id).push(item);
  }

  return orders.map((order, index) => {
    const orderItems = itemsByOrder.get(order.id) || [];
    const estimatedPrepMinutes = orderItems.reduce(
      (max, item) => Math.max(max, item.prep_minutes_snapshot || 10),
      0
    );
    return {
      ...order,
      round: order.round ?? index + 1,
      items: orderItems,
      estimated_prep_minutes: estimatedPrepMinutes,
    };
  });
}

export function getSessionOrders(sessionId) {
  const orders = db
    .prepare(`
      SELECT
        o.id,
        o.session_id,
        o.status,
        o.note,
        o.placed_at,
        o.received_at,
        o.preparing_at,
        o.ready_at,
        o.served_at
      FROM orders o
      WHERE o.session_id = ?
      ORDER BY o.id ASC
    `)
    .all(sessionId);

  return attachItemsToOrders(orders);
}

export function getOrderById(orderId) {
  const order = db
    .prepare(`
      SELECT
        o.id,
        o.session_id,
        o.status,
        o.note,
        o.placed_at,
        o.received_at,
        o.preparing_at,
        o.ready_at,
        o.served_at,
        t.number AS table_number
      FROM orders o
      JOIN sessions s ON s.id = o.session_id
      JOIN tables t ON t.id = s.table_id
      WHERE o.id = ?
    `)
    .get(orderId);

  if (!order) return null;

  // Determine round number within its session
  const roundRow = db
    .prepare('SELECT COUNT(*) AS round FROM orders WHERE session_id = ? AND id <= ?')
    .get(order.session_id, order.id);

  const [hydrated] = attachItemsToOrders([{ ...order, round: roundRow.round }]);
  return hydrated;
}

export function formatInvoiceRow(row) {
  if (!row) return null;
  let items = [];
  try {
    items = JSON.parse(row.items_json);
  } catch {
    items = [];
  }

  const orderTimes = db
    .prepare(`
      SELECT id, status, placed_at, preparing_at, ready_at, served_at
      FROM orders
      WHERE session_id = ?
      ORDER BY id ASC
    `)
    .all(row.session_id);

  return {
    id: row.id,
    invoice_number: row.invoice_number,
    session_id: row.session_id,
    table_number: row.table_number,
    subtotal: row.subtotal,
    tax: row.tax,
    tax_percent: row.tax_percent,
    total: row.total,
    created_at: row.created_at,
    started_at: row.started_at || null,
    ended_at: row.ended_at || row.created_at,
    restaurant_name: row.restaurant_name || getSettings().restaurant_name,
    currency: row.currency || getSettings().currency,
    items,
    order_times: orderTimes,
  };
}

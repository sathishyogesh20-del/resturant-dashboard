import { pool } from '../db/index.js';

// `exec` is either the shared pool or a transaction client (anything with .query)

export async function getSettings(exec = pool) {
  const { rows } = await exec.query(
    'SELECT restaurant_name, tax_percent, currency FROM settings WHERE id = 1'
  );
  return rows[0];
}

export async function getTablesOverview(exec = pool) {
  const { rows } = await exec.query(`
    SELECT
      t.id,
      t.number,
      t.status,
      s.id AS active_session_id,
      s.started_at AS session_started_at,
      (SELECT COUNT(*) FROM orders o WHERE o.session_id = s.id) AS order_count,
      (SELECT COUNT(*) FROM orders o WHERE o.session_id = s.id AND o.status != 'served') AS active_order_count,
      (SELECT MIN(o.placed_at) FROM orders o WHERE o.session_id = s.id AND o.status != 'served') AS earliest_active_order_at
    FROM tables t
    LEFT JOIN sessions s ON s.table_id = t.id AND s.status = 'active'
    ORDER BY t.number ASC
  `);
  return rows;
}

export async function attachItemsToOrders(orders, exec = pool) {
  if (!orders.length) return [];
  const orderIds = orders.map((o) => o.id);
  const { rows: items } = await exec.query(
    `SELECT id, order_id, menu_item_id, name_snapshot, price_snapshot, prep_minutes_snapshot, quantity
     FROM order_items
     WHERE order_id = ANY($1::int[])
     ORDER BY id ASC`,
    [orderIds]
  );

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

export async function getSessionOrders(sessionId, exec = pool) {
  const { rows: orders } = await exec.query(
    `SELECT o.id, o.session_id, o.status, o.note, o.placed_at, o.received_at,
            o.preparing_at, o.ready_at, o.served_at
     FROM orders o
     WHERE o.session_id = $1
     ORDER BY o.id ASC`,
    [sessionId]
  );
  return attachItemsToOrders(orders, exec);
}

export async function getOrderById(orderId, exec = pool) {
  const { rows } = await exec.query(
    `SELECT o.id, o.session_id, o.status, o.note, o.placed_at, o.received_at,
            o.preparing_at, o.ready_at, o.served_at, t.number AS table_number
     FROM orders o
     JOIN sessions s ON s.id = o.session_id
     JOIN tables t ON t.id = s.table_id
     WHERE o.id = $1`,
    [orderId]
  );
  const order = rows[0];
  if (!order) return null;

  // Round number of this order within its session
  const { rows: roundRows } = await exec.query(
    'SELECT COUNT(*) AS round FROM orders WHERE session_id = $1 AND id <= $2',
    [order.session_id, order.id]
  );

  const [hydrated] = await attachItemsToOrders([{ ...order, round: roundRows[0].round }], exec);
  return hydrated;
}

/**
 * Convert invoice DB rows (joined with sessions.started_at / ended_at) into the
 * API shape. Batched: one query for all order timings, one for settings.
 */
export async function formatInvoiceRows(rows, exec = pool) {
  if (!rows.length) return [];
  const settings = await getSettings(exec);

  const sessionIds = [...new Set(rows.map((r) => r.session_id))];
  const { rows: orderRows } = await exec.query(
    `SELECT id, session_id, status, placed_at, preparing_at, ready_at, served_at
     FROM orders
     WHERE session_id = ANY($1::text[])
     ORDER BY id ASC`,
    [sessionIds]
  );
  const timesBySession = new Map();
  for (const o of orderRows) {
    if (!timesBySession.has(o.session_id)) timesBySession.set(o.session_id, []);
    const { session_id: _omit, ...rest } = o;
    timesBySession.get(o.session_id).push(rest);
  }

  return rows.map((row) => {
    let items = [];
    try {
      items = JSON.parse(row.items_json);
    } catch {
      items = [];
    }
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
      restaurant_name: row.restaurant_name || settings.restaurant_name,
      currency: row.currency || settings.currency,
      items,
      order_times: timesBySession.get(row.session_id) || [],
    };
  });
}

export async function formatInvoiceRow(row, exec = pool) {
  if (!row) return null;
  const [invoice] = await formatInvoiceRows([row], exec);
  return invoice;
}

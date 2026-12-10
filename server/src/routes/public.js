import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/index.js';
import { getIO } from '../sockets/index.js';
import {
  formatInvoiceRow,
  getOrderById,
  getSessionOrders,
  getSettings,
  getTablesOverview,
} from '../services/dataHelpers.js';
import { roundMoney, sanitizeText } from '../utils/sanitize.js';

const router = express.Router();

router.get('/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

router.get('/settings', (_req, res) => {
  res.json({ settings: getSettings() });
});

router.get('/tables', (_req, res) => {
  res.json({ tables: getTablesOverview() });
});

router.get('/menu', (_req, res) => {
  const items = db
    .prepare(
      `SELECT id, name, description, category, price, image, prep_minutes, available, created_at, updated_at
       FROM menu_items
       ORDER BY category ASC, name ASC`
    )
    .all();
  res.json({ items });
});

router.post('/tables/:number/session', (req, res) => {
  const tableNumber = Number(req.params.number);
  if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 10) {
    return res.status(400).json({ error: 'Table number must be between 1 and 10.' });
  }

  const existingSessionId = sanitizeText(req.body?.sessionId || '', 100);

  const startSessionTx = db.transaction(() => {
    const table = db.prepare('SELECT id, number, status FROM tables WHERE number = ?').get(tableNumber);
    if (!table) {
      return { error: 'Table not found.', status: 404 };
    }

    const activeSession = db
      .prepare("SELECT * FROM sessions WHERE table_id = ? AND status = 'active'")
      .get(table.id);

    if (activeSession) {
      if (existingSessionId && existingSessionId === activeSession.id) {
        return {
          status: 200,
          created: false,
          session: activeSession,
          table,
          orders: getSessionOrders(activeSession.id),
        };
      }
      return {
        error: `Table ${tableNumber} is currently occupied.`,
        status: 409,
      };
    }

    const now = new Date().toISOString();
    const sessionId = uuidv4();
    db.prepare(
      "INSERT INTO sessions (id, table_id, started_at, status) VALUES (?, ?, ?, 'active')"
    ).run(sessionId, table.id, now);

    db.prepare("UPDATE tables SET status = 'occupied' WHERE id = ?").run(table.id);

    const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
    const updatedTable = db.prepare('SELECT id, number, status FROM tables WHERE id = ?').get(table.id);

    return {
      status: 201,
      created: true,
      session,
      table: updatedTable,
      orders: [],
    };
  });

  const result = startSessionTx();
  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  if (result.created) {
    getIO().emit('table:status-changed', {
      tableNumber: result.table.number,
      status: 'occupied',
      sessionId: result.session.id,
      startedAt: result.session.started_at,
    });
  }

  return res.status(result.status).json({
    session: result.session,
    table: result.table,
    orders: result.orders,
  });
});

router.get('/sessions/:sessionId', (req, res) => {
  const sessionId = sanitizeText(req.params.sessionId, 100);
  if (!sessionId) {
    return res.status(400).json({ error: 'Invalid session ID.' });
  }

  const session = db
    .prepare(`
      SELECT s.*, t.number AS table_number, t.status AS table_status
      FROM sessions s
      JOIN tables t ON t.id = s.table_id
      WHERE s.id = ?
    `)
    .get(sessionId);

  if (!session) {
    return res.status(404).json({ error: 'Session not found.' });
  }

  const orders = getSessionOrders(sessionId);
  let invoice = null;
  if (session.status === 'completed') {
    const invRow = db
      .prepare(`
        SELECT i.*, s.started_at, s.ended_at
        FROM invoices i
        JOIN sessions s ON s.id = i.session_id
        WHERE i.session_id = ?
      `)
      .get(sessionId);
    invoice = formatInvoiceRow(invRow);
  }

  return res.json({
    session,
    table: { id: session.table_id, number: session.table_number, status: session.table_status },
    orders,
    invoice,
  });
});

router.post('/sessions/:sessionId/orders', (req, res) => {
  const sessionId = sanitizeText(req.params.sessionId, 100);
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
  const note = sanitizeText(req.body?.note || '', 300);

  if (!rawItems.length) {
    return res.status(400).json({ error: 'Order must contain at least one item.' });
  }

  // Validate and merge duplicate menuItemIds in the same order payload
  const qtyByItemId = new Map();
  for (const entry of rawItems) {
    const menuItemId = Number(entry?.menuItemId);
    const quantity = Number(entry?.quantity);
    if (!Number.isInteger(menuItemId) || menuItemId <= 0) {
      return res.status(400).json({ error: 'Invalid menu item ID.' });
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      return res.status(400).json({ error: 'Item quantity must be between 1 and 50.' });
    }
    qtyByItemId.set(menuItemId, (qtyByItemId.get(menuItemId) || 0) + quantity);
  }

  const createOrderTx = db.transaction(() => {
    const session = db
      .prepare(`
        SELECT s.*, t.number AS table_number
        FROM sessions s
        JOIN tables t ON t.id = s.table_id
        WHERE s.id = ?
      `)
      .get(sessionId);

    if (!session) {
      return { error: 'Session not found.', status: 404 };
    }
    if (session.status !== 'active') {
      return { error: 'This table session has already ended.', status: 409 };
    }

    const menuItemIds = Array.from(qtyByItemId.keys());
    const placeholders = menuItemIds.map(() => '?').join(',');
    const menuRows = db
      .prepare(`SELECT * FROM menu_items WHERE id IN (${placeholders})`)
      .all(...menuItemIds);

    if (menuRows.length !== menuItemIds.length) {
      return { error: 'One or more selected dishes no longer exist.', status: 400 };
    }

    const menuMap = new Map(menuRows.map((m) => [m.id, m]));
    for (const id of menuItemIds) {
      const dish = menuMap.get(id);
      if (!dish.available) {
        return { error: `"${dish.name}" is currently unavailable.`, status: 400 };
      }
    }

    const now = new Date().toISOString();
    const orderInfo = db
      .prepare(
        `INSERT INTO orders (session_id, status, note, placed_at, received_at)
         VALUES (?, 'new', ?, ?, ?)`
      )
      .run(sessionId, note, now, now);

    const insertItem = db.prepare(`
      INSERT INTO order_items
        (order_id, menu_item_id, name_snapshot, price_snapshot, prep_minutes_snapshot, quantity)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const [id, quantity] of qtyByItemId.entries()) {
      const dish = menuMap.get(id);
      insertItem.run(orderInfo.lastInsertRowid, dish.id, dish.name, dish.price, dish.prep_minutes, quantity);
    }

    return { status: 201, orderId: orderInfo.lastInsertRowid, sessionId, tableNumber: session.table_number };
  });

  const result = createOrderTx();
  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  const order = getOrderById(result.orderId);
  const io = getIO();
  io.to('admin').emit('order:new', order);
  io.to(`session:${result.sessionId}`).emit('order:new', order);

  return res.status(201).json({ order });
});

router.post('/sessions/:sessionId/finish', (req, res) => {
  const sessionId = sanitizeText(req.params.sessionId, 100);

  const finishTx = db.transaction(() => {
    const session = db
      .prepare(`
        SELECT s.*, t.number AS table_number
        FROM sessions s
        JOIN tables t ON t.id = s.table_id
        WHERE s.id = ?
      `)
      .get(sessionId);

    if (!session) {
      return { error: 'Session not found.', status: 404 };
    }

    if (session.status === 'completed') {
      const existingInvoice = db
        .prepare(`
          SELECT i.*, s.started_at, s.ended_at
          FROM invoices i
          JOIN sessions s ON s.id = i.session_id
          WHERE i.session_id = ?
        `)
        .get(sessionId);
      if (existingInvoice) {
        return { status: 200, alreadyFinished: true, invoice: formatInvoiceRow(existingInvoice) };
      }
      return { error: 'Session already completed.', status: 409 };
    }

    const orders = getSessionOrders(sessionId);
    if (!orders.length) {
      return { error: 'Please place at least one order before finishing.', status: 400 };
    }

    const settings = getSettings();
    const itemized = [];
    let subtotalRaw = 0;

    for (const order of orders) {
      for (const item of order.items) {
        const lineTotal = roundMoney(item.price_snapshot * item.quantity);
        subtotalRaw += lineTotal;
        itemized.push({
          order_id: order.id,
          round: order.round,
          placed_at: order.placed_at,
          name: item.name_snapshot,
          quantity: item.quantity,
          unit_price: item.price_snapshot,
          line_total: lineTotal,
        });
      }
    }

    const subtotal = roundMoney(subtotalRaw);
    const taxPercent = Number(settings.tax_percent) || 0;
    const tax = roundMoney(subtotal * (taxPercent / 100));
    const total = roundMoney(subtotal + tax);
    const now = new Date().toISOString();

    const dateStamp = now.slice(0, 10).replace(/-/g, '');
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM invoices').get();
    const seq = String(countRow.count + 1).padStart(4, '0');
    const invoiceNumber = `INV-${dateStamp}-${seq}-${Math.floor(100 + Math.random() * 900)}`;

    const invInsert = db
      .prepare(`
        INSERT INTO invoices
          (invoice_number, session_id, table_number, subtotal, tax, tax_percent, total, created_at, items_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        invoiceNumber,
        sessionId,
        session.table_number,
        subtotal,
        tax,
        taxPercent,
        total,
        now,
        JSON.stringify(itemized)
      );

    db.prepare("UPDATE sessions SET status = 'completed', ended_at = ? WHERE id = ?").run(now, sessionId);
    db.prepare("UPDATE tables SET status = 'available' WHERE id = ?").run(session.table_id);

    const invRow = db
      .prepare(`
        SELECT i.*, s.started_at, s.ended_at
        FROM invoices i
        JOIN sessions s ON s.id = i.session_id
        WHERE i.id = ?
      `)
      .get(invInsert.lastInsertRowid);

    return {
      status: 201,
      alreadyFinished: false,
      tableNumber: session.table_number,
      invoice: formatInvoiceRow(invRow),
    };
  });

  const result = finishTx();
  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }

  if (!result.alreadyFinished) {
    const io = getIO();
    io.emit('table:status-changed', {
      tableNumber: result.tableNumber,
      status: 'available',
      sessionId: null,
    });
    io.to('admin').emit('invoice:created', result.invoice);
    io.to(`session:${sessionId}`).emit('session:finished', {
      sessionId,
      invoice: result.invoice,
    });
  }

  return res.status(result.status).json({ invoice: result.invoice });
});

export default router;

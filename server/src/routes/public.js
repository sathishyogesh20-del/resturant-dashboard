import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { pool, withTransaction } from '../db/index.js';
import { getIO } from '../sockets/index.js';
import {
  formatInvoiceRow,
  getOrderById,
  getSessionOrders,
  getSettings,
  getTablesOverview,
} from '../services/dataHelpers.js';
import { roundMoney, sanitizeText } from '../utils/sanitize.js';
import { h } from '../utils/asyncHandler.js';

const router = express.Router();

router.get('/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

router.get(
  '/settings',
  h(async (_req, res) => {
    res.json({ settings: await getSettings() });
  })
);

router.get(
  '/tables',
  h(async (_req, res) => {
    res.json({ tables: await getTablesOverview() });
  })
);

router.get(
  '/menu',
  h(async (_req, res) => {
    const { rows: items } = await pool.query(
      `SELECT id, name, description, category, price, image, prep_minutes, available, created_at, updated_at
       FROM menu_items
       ORDER BY category ASC, name ASC`
    );
    res.json({ items });
  })
);

router.post(
  '/tables/:number/session',
  h(async (req, res) => {
    const tableNumber = Number(req.params.number);
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 10) {
      return res.status(400).json({ error: 'Table number must be between 1 and 10.' });
    }

    const existingSessionId = sanitizeText(req.body?.sessionId || '', 100);

    const result = await withTransaction(async (c) => {
      // Lock the table row so two customers cannot grab the same table at once
      const { rows: tableRows } = await c.query(
        'SELECT id, number, status FROM tables WHERE number = $1 FOR UPDATE',
        [tableNumber]
      );
      const table = tableRows[0];
      if (!table) {
        return { error: 'Table not found.', status: 404 };
      }

      const { rows: activeRows } = await c.query(
        "SELECT * FROM sessions WHERE table_id = $1 AND status = 'active'",
        [table.id]
      );
      const activeSession = activeRows[0];

      if (activeSession) {
        if (existingSessionId && existingSessionId === activeSession.id) {
          return {
            status: 200,
            created: false,
            session: activeSession,
            table,
            orders: await getSessionOrders(activeSession.id, c),
          };
        }
        return { error: `Table ${tableNumber} is currently occupied.`, status: 409 };
      }

      const now = new Date().toISOString();
      const sessionId = uuidv4();
      const { rows: sessionRows } = await c.query(
        "INSERT INTO sessions (id, table_id, started_at, status) VALUES ($1, $2, $3, 'active') RETURNING *",
        [sessionId, table.id, now]
      );
      const { rows: tableRowsUpdated } = await c.query(
        "UPDATE tables SET status = 'occupied' WHERE id = $1 RETURNING id, number, status",
        [table.id]
      );

      return {
        status: 201,
        created: true,
        session: sessionRows[0],
        table: tableRowsUpdated[0],
        orders: [],
      };
    });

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
  })
);

router.get(
  '/sessions/:sessionId',
  h(async (req, res) => {
    const sessionId = sanitizeText(req.params.sessionId, 100);
    if (!sessionId) {
      return res.status(400).json({ error: 'Invalid session ID.' });
    }

    const { rows } = await pool.query(
      `SELECT s.*, t.number AS table_number, t.status AS table_status
       FROM sessions s
       JOIN tables t ON t.id = s.table_id
       WHERE s.id = $1`,
      [sessionId]
    );
    const session = rows[0];

    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }

    const orders = await getSessionOrders(sessionId);
    let invoice = null;
    if (session.status === 'completed') {
      const { rows: invRows } = await pool.query(
        `SELECT i.*, s.started_at, s.ended_at
         FROM invoices i
         JOIN sessions s ON s.id = i.session_id
         WHERE i.session_id = $1`,
        [sessionId]
      );
      invoice = await formatInvoiceRow(invRows[0]);
    }

    return res.json({
      session,
      table: { id: session.table_id, number: session.table_number, status: session.table_status },
      orders,
      invoice,
    });
  })
);

router.post(
  '/sessions/:sessionId/orders',
  h(async (req, res) => {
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

    const result = await withTransaction(async (c) => {
      // Lock the session so an order cannot slip in while the customer is finishing
      const { rows: sessionRows } = await c.query(
        `SELECT s.*, t.number AS table_number
         FROM sessions s
         JOIN tables t ON t.id = s.table_id
         WHERE s.id = $1
         FOR UPDATE OF s`,
        [sessionId]
      );
      const session = sessionRows[0];

      if (!session) {
        return { error: 'Session not found.', status: 404 };
      }
      if (session.status !== 'active') {
        return { error: 'This table session has already ended.', status: 409 };
      }

      const menuItemIds = Array.from(qtyByItemId.keys());
      const { rows: menuRows } = await c.query(
        'SELECT * FROM menu_items WHERE id = ANY($1::int[])',
        [menuItemIds]
      );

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
      const { rows: orderRows } = await c.query(
        `INSERT INTO orders (session_id, status, note, placed_at, received_at)
         VALUES ($1, 'new', $2, $3, $3)
         RETURNING id`,
        [sessionId, note, now]
      );
      const orderId = orderRows[0].id;

      for (const [id, quantity] of qtyByItemId.entries()) {
        const dish = menuMap.get(id);
        await c.query(
          `INSERT INTO order_items
             (order_id, menu_item_id, name_snapshot, price_snapshot, prep_minutes_snapshot, quantity)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [orderId, dish.id, dish.name, dish.price, dish.prep_minutes, quantity]
        );
      }

      return { status: 201, orderId, sessionId, tableNumber: session.table_number };
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }

    const order = await getOrderById(result.orderId);
    const io = getIO();
    io.to('admin').emit('order:new', order);
    io.to(`session:${result.sessionId}`).emit('order:new', order);

    return res.status(201).json({ order });
  })
);

router.post(
  '/sessions/:sessionId/finish',
  h(async (req, res) => {
    const sessionId = sanitizeText(req.params.sessionId, 100);

    const result = await withTransaction(async (c) => {
      const { rows: sessionRows } = await c.query(
        `SELECT s.*, t.number AS table_number
         FROM sessions s
         JOIN tables t ON t.id = s.table_id
         WHERE s.id = $1
         FOR UPDATE OF s`,
        [sessionId]
      );
      const session = sessionRows[0];

      if (!session) {
        return { error: 'Session not found.', status: 404 };
      }

      if (session.status === 'completed') {
        const { rows: existingRows } = await c.query(
          `SELECT i.*, s.started_at, s.ended_at
           FROM invoices i
           JOIN sessions s ON s.id = i.session_id
           WHERE i.session_id = $1`,
          [sessionId]
        );
        if (existingRows[0]) {
          return { status: 200, alreadyFinished: true, invoice: await formatInvoiceRow(existingRows[0], c) };
        }
        return { error: 'Session already completed.', status: 409 };
      }

      const orders = await getSessionOrders(sessionId, c);
      if (!orders.length) {
        return { error: 'Please place at least one order before finishing.', status: 400 };
      }

      const settings = await getSettings(c);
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
      const { rows: seqRows } = await c.query("SELECT nextval('invoice_seq') AS seq");
      const seq = String(seqRows[0].seq).padStart(4, '0');
      const invoiceNumber = `INV-${dateStamp}-${seq}-${Math.floor(100 + Math.random() * 900)}`;

      const { rows: invInsert } = await c.query(
        `INSERT INTO invoices
           (invoice_number, session_id, table_number, subtotal, tax, tax_percent, total, created_at, items_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          invoiceNumber,
          sessionId,
          session.table_number,
          subtotal,
          tax,
          taxPercent,
          total,
          now,
          JSON.stringify(itemized),
        ]
      );

      await c.query("UPDATE sessions SET status = 'completed', ended_at = $1 WHERE id = $2", [now, sessionId]);
      await c.query("UPDATE tables SET status = 'available' WHERE id = $1", [session.table_id]);

      const { rows: invRows } = await c.query(
        `SELECT i.*, s.started_at, s.ended_at
         FROM invoices i
         JOIN sessions s ON s.id = i.session_id
         WHERE i.id = $1`,
        [invInsert[0].id]
      );

      return {
        status: 201,
        alreadyFinished: false,
        tableNumber: session.table_number,
        invoice: await formatInvoiceRow(invRows[0], c),
      };
    });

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
  })
);

export default router;

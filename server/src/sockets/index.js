import { Server } from 'socket.io';
import { env } from '../config/env.js';

let ioInstance = null;

/**
 * Initialize Socket.IO server and handle room subscriptions for tables/sessions/admin.
 */
export function initSocket(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: env.clientOrigin,
      credentials: true,
    },
  });

  ioInstance.on('connection', (socket) => {
    socket.on('join:session', (sessionId) => {
      if (typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length < 100) {
        socket.join(`session:${sessionId}`);
      }
    });

    socket.on('join:table', (tableNumber) => {
      const num = Number(tableNumber);
      if (Number.isInteger(num) && num >= 1 && num <= 10) {
        socket.join(`table:${num}`);
      }
    });

    socket.on('join:admin', () => {
      socket.join('admin');
    });
  });

  return ioInstance;
}

export function getIO() {
  if (!ioInstance) {
    throw new Error('Socket.IO has not been initialized');
  }
  return ioInstance;
}

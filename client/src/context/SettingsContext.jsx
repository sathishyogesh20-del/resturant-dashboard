import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useSocket } from './SocketContext';

const defaultSettings = {
  restaurant_name: 'Saffron & Hearth Bistro',
  tax_percent: 5,
  currency: '$',
};

const SettingsContext = createContext({
  settings: defaultSettings,
  setSettings: () => {},
});

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(defaultSettings);
  const { socket } = useSocket();

  useEffect(() => {
    apiRequest('/api/settings')
      .then((res) => {
        if (res?.settings) setSettings(res.settings);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onUpdated = (payload) => {
      if (payload?.settings) setSettings(payload.settings);
    };
    socket.on('settings:updated', onUpdated);
    return () => {
      socket.off('settings:updated', onUpdated);
    };
  }, [socket]);

  return (
    <SettingsContext.Provider value={{ settings, setSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}

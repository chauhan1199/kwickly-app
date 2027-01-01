import React, { createContext, useState, useContext, useEffect, useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import notificationService from '../services/notificationService';
import { useAuth } from './AuthContext';
import useSocket from '../hooks/useSocket';
import { openChat } from '../utils/openChat';
import NotificationBanner from '../components/NotificationBanner';

const NotificationContext = createContext({ unreadCount: 0, refreshUnread: () => {}, liveTick: 0 });

// Events after which a list of bookings or orders on the screen is out of date
const LIST_EVENTS = [
  'NEW_QUOTE', 'JOB_STATUS_CHANGED', 'JOB_STARTED', 'JOB_COMPLETED', 'JOB_PAID',
  'JOB_DISPUTED', 'DISPUTE_RESOLVED', 'ORDER_STATUS',
];

export const NotificationProvider = ({ children }) => {
  const { userToken, userRole, user } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  // Goes up by one shortly after such an event; HomeScreen and MyBookingsScreen reload on it
  const [liveTick, setLiveTick] = useState(0);
  const tickTimerRef = useRef(null);
  const [notice, setNotice] = useState(null);
  const hideNotice = useCallback(() => setNotice(null), []);
  const intervalRef = useRef(null);
  const appStateRef = useRef(AppState.currentState);

  const refreshUnread = useCallback(async () => {
    if (!userToken) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await notificationService.getUnreadCount();
      if (res.data?.status === 'success') {
        setUnreadCount(res.data.data.unreadCount || 0);
      }
    } catch {
      // silently ignore (e.g. no auth)
    }
  }, [userToken]);

  useSocket({
    role: userRole,
    userId: user?._id,
    onEvent: (event, data) => {
      if (LIST_EVENTS.includes(event)) {
        // One action sends several events at once: reload once for all of them
        clearTimeout(tickTimerRef.current);
        tickTimerRef.current = setTimeout(() => setLiveTick(t => t + 1), 400);
      }
      if (event === 'NEW_MESSAGE') {
        const from = data?.senderId?._id || data?.senderId || 'admin';
        if (String(openChat.partnerId) === String(from)) return;
        setNotice({
          title: data?.senderId?.name || 'Kwickly Support',
          message: data?.text || 'Sent you a photo',
        });
      } else if (event === 'NEW_NOTIFICATION') {
        setUnreadCount(prev => prev + 1);
        if (data.targetRole && data.targetRole !== 'ALL' && data.targetRole.replace('SHOP_OWNER', 'SHOP') !== userRole) {
          return;
        }
        setNotice({
          title: data.title || 'New Notification',
          message: data.message || 'You have a new notification.',
        });
      } else if (['WALLET_UPDATE', 'WALLET_CREDITED', 'WALLET_DEBITED', 'WALLET_UPDATED'].includes(event)) {
        setUnreadCount(prev => prev + 1);
        refreshUnread();
      }
    }
  });

  useEffect(() => () => clearTimeout(tickTimerRef.current), []);

  // Poll every 5 minutes when app is active
  useEffect(() => {
    if (!userToken) {
      setUnreadCount(0);
      return;
    }

    refreshUnread(); // immediate fetch

    intervalRef.current = setInterval(refreshUnread, 300000);

    const sub = AppState.addEventListener('change', (nextState) => {
      if (appStateRef.current.match(/inactive|background/) && nextState === 'active') {
        refreshUnread(); // refetch when app comes foreground
      }
      appStateRef.current = nextState;
    });

    return () => {
      clearInterval(intervalRef.current);
      sub.remove();
    };
  }, [userToken, refreshUnread]);

  return (
    <NotificationContext.Provider value={{ unreadCount, refreshUnread, liveTick }}>
      {children}
      <NotificationBanner notice={notice} onHide={hideNotice} />
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => useContext(NotificationContext);

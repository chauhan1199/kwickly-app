import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, StyleSheet, StatusBar, FlatList, 
  KeyboardAvoidingView, ScrollView, Linking, AppState
} from 'react-native';
import Modal from '../../components/ui/Modal';
import { Text } from '../../components/ui/Text';
import IsoIcon from '../../components/iso/IsoIcon';
import IsoScene from '../../components/iso/IsoScene';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { SkeletonScreen } from '../../components/ui/Skeleton';
import { TextInput } from '../../components/ui/TextField';
import LinearGradient from 'react-native-linear-gradient';
import Clipboard from '@react-native-clipboard/clipboard';
import { addressLine } from '../../utils/helpers';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import AppBar from '../../components/AppBar';
import CustomAlert from '../../components/ui/CustomAlert';
import { shopService } from '../../services/shopService';
import { walletService } from '../../services/walletService';
import { customerService } from '../../services/customerService';
import AddressMapModal from '../../components/AddressMapModal';
import {
  GooglePayIcon, PhonePeIcon, PaytmIcon, BhimIcon, CredIcon
} from '../../components/ui/UpiBrandIcons';
import {
  Minus, Plus, Trash2, MapPin, CreditCard,
  Tag, Clock, ChevronRight, Check, X, Truck, Zap, Shield, Smartphone, QrCode, ArrowRight, ExternalLink, Copy, CheckCircle2, ChevronDown, ChevronUp
} from 'lucide-react-native';
import ProductImage from '../../components/ui/ProductImage';
import { isValidUtr, utrValidationError } from '../../utils/upiValidation';
import { nativeUpiService } from '../../services/nativeUpiService';
import UpiPaymentWaitingModal from '../../components/UpiPaymentWaitingModal';

// ₹107.80, but ₹107 instead of ₹107.00
const rupees = (n) => Number(n || 0).toFixed(2).replace(/\.00$/, '');

const CartScreen = ({ route, navigation }) => {
  const insets = useSafeAreaInsets();
  const { theme, isDarkMode } = useTheme();
  const { user, fetchUser } = useAuth();
  const {
    cart, loading, itemCount, subtotal, deliveryCharge, promoDiscount, promoCode,
    platformFee, gstAmount, total, promoNotice,
    shopConfig, freeDeliveryAbove, minOrderAmount,
    fetchCart, updateItem, removeItem, clearCart, validatePromo, removePromo
  } = useCart();
  const styles = createStyles(theme, isDarkMode);

  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [promoInput, setPromoInput] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [slots, setSlots] = useState([]);
  const [showSlotModal, setShowSlotModal] = useState(false);
  const [orderSuccessModal, setOrderSuccessModal] = useState(null);
  // Address whose map pin must be set before ordering (no coordinates saved)
  const [pinAddress, setPinAddress] = useState(null);

  // CustomAlert Modal State
  const [alertConfig, setAlertConfig] = useState({
    visible: false,
    title: '',
    message: '',
    type: 'info',
    confirmText: 'OK',
    cancelText: 'Cancel',
    showCancel: false,
    onConfirm: () => setAlertConfig(prev => ({ ...prev, visible: false })),
    onCancel: () => setAlertConfig(prev => ({ ...prev, visible: false })),
  });

  const showAlert = ({
    type = 'info',
    title = '',
    message = '',
    confirmText = 'OK',
    cancelText = 'Cancel',
    showCancel = false,
    onConfirm = null,
    onCancel = null
  }) => {
    setAlertConfig({
      visible: true,
      title,
      message,
      type,
      confirmText,
      cancelText,
      showCancel,
      onConfirm: () => {
        setAlertConfig(prev => ({ ...prev, visible: false }));
        if (onConfirm) onConfirm();
      },
      onCancel: () => {
        setAlertConfig(prev => ({ ...prev, visible: false }));
        if (onCancel) onCancel();
      }
    });
  };

  // UPI Modal State
  const [showUpiModal, setShowUpiModal] = useState(false);
  const [showWaitingModal, setShowWaitingModal] = useState(false);
  const [currentOrder, setCurrentOrder] = useState(null);
  const [pendingOrderData, setPendingOrderData] = useState(null);
  const [upiOrderData, setUpiOrderData] = useState(null);
  const [customUpiId, setCustomUpiId] = useState('');
  const [upiVerifying, setUpiVerifying] = useState(false);
  const [selectedUpiApp, setSelectedUpiApp] = useState('generic');
  const [copiedVpa, setCopiedVpa] = useState(false);
  const [upiTxnId, setUpiTxnId] = useState('');
  // The order is finalized (success sheet + cart cleared) exactly once per order
  const finalizedOrderRef = useRef(null);
  // Last UTR the user submitted for the current order (shown instead of a fake reference)
  const lastUtrRef = useRef(null);

  const [selectedDate, setSelectedDate] = useState(0); // 0 = Today, 1 = Tomorrow, 2 = Day After

  // Pure helper: checks if a slot has passed for a given day offset (0 = today)
  const isSlotPassed = useCallback((slot, dayOffset = 0) => {
    if (dayOffset > 0) return false;
    if (!slot?.slotClose) return false;
    const [h, m] = slot.slotClose.split(':').map(Number);
    if (isNaN(h)) return false;
    const now = new Date();
    return (now.getHours() * 60 + (now.getMinutes() || 0)) >= (h * 60 + (m || 0));
  }, []);

  const getDateTabLabel = (offset) => {
    if (offset === 0) return 'Today';
    if (offset === 1) return 'Tomorrow';
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
  };

  const getDateLabel = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    if (offset === 0) return `Today (${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})`;
    if (offset === 1) return `Tomorrow (${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})`;
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  };

  const getFullDateString = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    // The phone's own date: toISOString() is UTC and gives yesterday until 5:30 am in India
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  };

  const loadDeliverySlots = useCallback(async () => {
    try {
      const shopId = cart?.shopId?._id ?? cart?.shopId;
      if (!shopId) return;
      const res = await shopService.getShopById(shopId);
      const shopData = res.data?.data || res.data;
      const rawSlots = shopData?.deliveryConfig?.deliverySlots || shopData?.deliverySlots || [];
      let formatted = [];
      if (Array.isArray(rawSlots) && rawSlots.length > 0) {
        formatted = rawSlots.map(s => {
          const slotLabel = (s.label || '').trim();
          const timeRange = s.slotOpen && s.slotClose ? `${s.slotOpen} - ${s.slotClose}` : '';
          const display = slotLabel && timeRange ? `${slotLabel} (${timeRange})` : (slotLabel || timeRange || 'Standard');
          return {
            label: display,
            slotOpen: s.slotOpen,
            slotClose: s.slotClose,
            time: display
          };
        });
      } else {
        const now = new Date();
        const eta = new Date(now.getTime() + 45 * 60000);
        formatted = [
          { label: `Instant Delivery (By ${eta.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`, time: 'Instant Delivery' },
          { label: 'Morning Slot (10:00 AM - 1:00 PM)', slotClose: '13:00', time: 'Morning (10:00 - 13:00)' },
          { label: 'Evening Slot (5:00 PM - 8:00 PM)', slotClose: '20:00', time: 'Evening (17:00 - 20:00)' }
        ];
      }
      setSlots(formatted);

      setSelectedSlot(prevSlot => {
        // Keep already picked slot if user selected one
        if (prevSlot && prevSlot.label) return prevSlot;

        // Pick first slot that hasn't passed today
        const firstAvailable = formatted.find(s => !isSlotPassed(s, 0));
        if (firstAvailable) {
          setSelectedDate(0);
          return {
            ...firstAvailable,
            dateOffset: 0,
            date: getFullDateString(0),
            dateLabel: 'Today'
          };
        } else {
          // If all slots passed today, default to tomorrow
          setSelectedDate(1);
          return {
            ...formatted[0],
            dateOffset: 1,
            date: getFullDateString(1),
            dateLabel: 'Tomorrow'
          };
        }
      });
    } catch (e) {
      console.warn('Could not load delivery slots:', e);
    }
  }, [cart?.shopId, isSlotPassed]);

  useEffect(() => { fetchCart(); }, [fetchCart]);
  // The wallet balance shown here comes from the auth profile, which other screens
  // (job payment, refunds) don't refresh, so reload it when the cart opens.
  useEffect(() => { if (fetchUser) fetchUser().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (cart?.shopId) {
      loadDeliverySlots();
    }
  }, [cart?.shopId, loadDeliverySlots]);

  const handleApplyPromo = async () => {
    if (!promoInput.trim()) return;
    setPromoLoading(true);
    const result = await validatePromo(promoInput.trim(), subtotal);
    setPromoLoading(false);
    if (result.success) {
      showAlert({
        type: 'success',
        title: 'Promo Applied!',
        message: `You saved ₹${result.discount} with coupon code ${promoInput.trim().toUpperCase()}.`
      });
      setPromoInput('');
    } else {
      showAlert({
        type: 'error',
        title: 'Invalid Promo',
        message: result.message || 'The promo code entered is invalid or expired.'
      });
    }
  };

  const handlePlaceOrder = async () => {
    if (!cart || !cart.items?.length) return;
    const shopId = typeof cart.shopId === 'object' ? (cart.shopId._id || cart.shopId.id) : cart.shopId;

    if (total < 1) {
      return showAlert({
        type: 'warning',
        title: 'Minimum Order',
        message: 'Your order must be at least ₹1.'
      });
    }

    if (minOrderAmount > 0 && subtotal < minOrderAmount) {
      return showAlert({
        type: 'warning',
        title: 'Minimum Order Required',
        message: `The minimum order amount for this shop is ₹${minOrderAmount}. Please add items worth ₹${rupees(minOrderAmount - subtotal)} more to checkout.`,
        confirmText: 'Add More Items',
        onConfirm: () => navigation?.navigate('Shop', { screen: 'ShopMain' })
      });
    }

    const defaultAddress = user?.addresses?.find(a => a.isPrimary) || user?.addresses?.[0];
    if (!defaultAddress) {
      return showAlert({
        type: 'warning',
        title: 'Delivery Address Required',
        message: 'Please add or select a delivery address to place your order.',
        confirmText: 'Add Address',
        showCancel: true,
        cancelText: 'Cancel',
        onConfirm: () => navigation.navigate('SavedAddresses')
      });
    }

    if (paymentMethod === 'WALLET' && (user?.wallet?.balance || 0) < total) {
      return showAlert({
        type: 'warning',
        title: 'Insufficient Balance',
        message: `Your wallet balance is ₹${user?.wallet?.balance || 0}. Please top up your wallet or pay via UPI.`,
        confirmText: 'Top Up Wallet',
        showCancel: true,
        cancelText: 'Pay via UPI',
        onConfirm: () => navigation.navigate('WalletTopup'),
        onCancel: () => setPaymentMethod('UPI')
      });
    }

    if (selectedSlot && (selectedSlot.dateOffset === 0 || selectedSlot.date === getFullDateString(0)) && isSlotPassed(selectedSlot, 0)) {
      return showAlert({
        type: 'warning',
        title: 'Slot Unavailable',
        message: `The slot "${selectedSlot.label}" has already passed for today. Please select an upcoming slot or choose Tomorrow.`,
        confirmText: 'Select Slot',
        onConfirm: () => {
          setSelectedDate(1);
          setShowSlotModal(true);
        }
      });
    }

    // The server needs the real delivery point (it checks the shop's delivery
    // radius), so an address without a map pin must be pinned first.
    const rawCoords = defaultAddress.location?.coordinates;
    const hasCoords = Array.isArray(rawCoords) && rawCoords.length === 2 &&
      rawCoords.every(c => c !== null && c !== '' && !isNaN(Number(c))) &&
      !(Number(rawCoords[0]) === 0 && Number(rawCoords[1]) === 0);
    if (!hasCoords) {
      return showAlert({
        type: 'warning',
        title: 'Pin Your Delivery Location',
        message: `"${defaultAddress.label || 'Your address'}" has no map location. Please pin it on the map so we can check the shop delivers there.`,
        confirmText: 'Pin on Map',
        showCancel: true,
        cancelText: 'Cancel',
        onConfirm: () => setPinAddress(defaultAddress)
      });
    }
    const validCoords = [Number(rawCoords[0]), Number(rawCoords[1])];

    setIsProcessing(true);
    try {

      const fullAddressStr = `${defaultAddress.label || 'Home'}: ${addressLine(defaultAddress)}`.trim();

      const orderPayload = {
        shopId,
        items: cart.items.map(i => ({
          productId: i.productId?._id ?? i.productId,
          name: i.name || 'Product',
          price: Number(i.price) || 0,
          qty: Number(i.qty) || 1
        })),
        deliveryAddress: fullAddressStr,
        deliveryLocation: {
          type: 'Point',
          coordinates: validCoords
        },
        deliverySlot: {
          date: selectedSlot?.date || getFullDateString(selectedDate),
          time: selectedSlot?.label || selectedSlot?.time || 'Standard Delivery',
          label: `${selectedSlot?.dateLabel || getDateLabel(selectedDate)}: ${selectedSlot?.label || 'Standard'}`
        },
        promoCode: promoCode || undefined
      };

      // Case 1: If Wallet payment -> place order directly on backend with WALLET
      if (paymentMethod === 'WALLET') {
        const res = await shopService.placeOrder({ ...orderPayload, paymentMethod: 'WALLET' });
        if (res.data?.status !== 'success') {
          throw new Error(res.data?.message || 'Failed to place order');
        }

        const order = res.data.data;
        setCurrentOrder(order);
        await clearCart();
        if (fetchUser) await fetchUser();
        setOrderSuccessModal({
          orderNumber: order.orderNumber || `#${order._id?.slice(-6).toUpperCase()}`,
          orderId: order._id,
          total: Number(total).toFixed(2),
          method: 'Wallet',
          isPaid: true,
          utr: null,
          slot: selectedSlot ? `${selectedSlot.dateLabel || 'Today'} • ${selectedSlot.label}` : 'Standard Delivery'
        });
        return;
      }

      // Case 2: Cash on Delivery (COD) -> verify cap and place order directly
      if (paymentMethod === 'COD') {
        if (total > 1500) {
          showAlert({
            type: 'warning',
            title: 'COD Limit Exceeded',
            message: 'Cash on Delivery is available for orders up to ₹1,500 only. Please choose UPI or Wallet.'
          });
          return;
        }
        const res = await shopService.placeOrder({ ...orderPayload, paymentMethod: 'COD' });
        if (res.data?.status !== 'success') {
          throw new Error(res.data?.message || 'Failed to place order');
        }

        const order = res.data.data;
        setCurrentOrder(order);
        await clearCart();
        if (fetchUser) await fetchUser();
        setOrderSuccessModal({
          orderNumber: order.orderNumber || `#${order._id?.slice(-6).toUpperCase()}`,
          orderId: order._id,
          total: Number(total).toFixed(2),
          method: 'Cash on Delivery',
          isPaid: false,
          utr: null,
          slot: selectedSlot ? `${selectedSlot.dateLabel || 'Today'} • ${selectedSlot.label}` : 'Standard Delivery'
        });
        return;
      }

      // Case 2: UPI -> create the order first (payment PENDING: hidden from the shop
      // and swept if never paid), then pay against its orderId so the UTR and any
      // bank-credit match attach to this exact order. The cart is kept until paid.
      setPendingOrderData(orderPayload);
      finalizedOrderRef.current = null;
      lastUtrRef.current = null;
      const orderRes = await shopService.placeOrder({ ...orderPayload, paymentMethod: 'UPI' });
      if (orderRes.data?.status !== 'success') {
        throw new Error(orderRes.data?.message || 'Failed to create order');
      }
      const pendingOrder = orderRes.data.data;
      setCurrentOrder(pendingOrder);
      const payAmount = Number(pendingOrder?.total ?? total);
      const payRes = await walletService.createPaymentOrder({
        amount: payAmount,
        orderId: pendingOrder?._id,
        purpose: 'shop_order',
        paymentMethod: 'UPI'
      });
      const payData = payRes?.data?.data || {};
      const platformUpi = (payData.upiVpa || '').trim();
      const platformPayee = (payData.payeeName || 'Kwickly Admin').trim().replace(/\s+/g, ' ');
      const paymentOrderId = payData.razorpayOrderId || payData.upiOrderId || `upi_${Date.now()}`;
      const amtStr = payAmount.toFixed(2);
      const shortTr = `KWIK${String(shopId || Date.now()).slice(-6)}${Math.random().toString(36).slice(-4)}`.replace(/[^a-zA-Z0-9]/g, '').substring(0, 30);

      if (!platformUpi) {
        throw new Error('Admin UPI ID is currently not configured. Please choose Wallet or contact support.');
      }

      setUpiOrderData({
        razorpayOrderId: paymentOrderId,
        upiOrderId: paymentOrderId,
        upiVpa: platformUpi,
        payeeName: platformPayee,
        upiIntentUri: payData.upiIntentUri || `upi://pay?pa=${platformUpi}&pn=${encodeURIComponent(platformPayee)}&am=${amtStr}&cu=INR&tn=${encodeURIComponent('Order Payment')}&tr=${shortTr}`,
        amount: payAmount,
        orderId: pendingOrder?._id
      });
      setShowUpiModal(true);

    } catch (e) {
      const serverMsg = e?.response?.data?.message || e.message || 'Failed to initiate order checkout. Please check your connection and try again.';
      const outsideArea = /delivery area|outside.*radius|radius/i.test(serverMsg);
      showAlert({
        type: outsideArea ? 'warning' : 'error',
        title: outsideArea ? 'Outside Delivery Area' : 'Order Error',
        message: serverMsg,
        ...(outsideArea ? {
          confirmText: 'Change Address',
          showCancel: true,
          cancelText: 'Close',
          onConfirm: () => navigation.navigate('SavedAddresses')
        } : {})
      });
    } finally {
      setIsProcessing(false);
    }
  };

  // Explicit cancel: the user did not pay. Cancels the untouched payment intent
  // and the pending order (stock restored server-side); the cart is kept.
  const handleCancelPayment = async () => {
    setShowUpiModal(false);
    setShowWaitingModal(false);
    if (upiOrderData?.razorpayOrderId) {
      try {
        await walletService.cancelPayment({
          razorpayOrderId: upiOrderData.razorpayOrderId,
          reason: 'Cancelled by user before payment'
        });
      } catch (e) {}
    }
    if (upiOrderData?.orderId && !lastUtrRef.current) {
      try { await shopService.cancelOrder(upiOrderData.orderId); } catch (e) {}
    }
    setPendingOrderData(null);
    showAlert({
      type: 'info',
      title: 'Payment Cancelled',
      message: 'Your payment was cancelled. Your items are still safely saved in your cart.'
    });
  };

  // Closing the waiting sheet (or its auto-close after success) never cancels anything.
  const handleCloseWaiting = () => {
    setShowWaitingModal(false);
    if (upiOrderData?.orderId && !finalizedOrderRef.current) {
      showAlert({
        type: 'info',
        title: 'Payment not confirmed yet',
        message: 'If you already paid, open Wallet and tap "Check this payment" to enter the UTR number.'
      });
    }
  };

  // Shows the result for the current order exactly once. isPaid is true only when
  // the server matched a bank credit; otherwise the order waits for confirmation.
  const finalizeUpiOrder = async ({ utr = null, isPaid = false } = {}) => {
    const order = currentOrder;
    const key = order?._id || upiOrderData?.orderId;
    if (!key || finalizedOrderRef.current === key) return;
    finalizedOrderRef.current = key;

    setShowUpiModal(false);
    setShowWaitingModal(false);
    setUpiTxnId('');
    setPendingOrderData(null);
    try { await clearCart(); } catch (e) {}
    if (fetchUser) { try { await fetchUser(); } catch (e) {} }

    setOrderSuccessModal({
      orderNumber: order?.orderNumber || `#${String(key).slice(-6).toUpperCase()}`,
      orderId: key,
      total: Number(order?.total ?? total).toFixed(2),
      method: 'UPI',
      isPaid,
      utr: utr || null,
      slot: selectedSlot ? `${selectedSlot.dateLabel || 'Today'} • ${selectedSlot.label}` : 'Standard Delivery'
    });
  };

  const handleManualUtrVerification = async (utr, extraMeta = {}) => {
    const cleanUtr = (utr || '').trim();
    if (!cleanUtr || !isValidUtr(cleanUtr)) {
      throw new Error('Please enter the valid 12-digit UPI Reference Number.');
    }

    setUpiVerifying(true);
    try {
      const verifyRes = await walletService.verifyPayment({
        razorpayOrderId: upiOrderData?.razorpayOrderId,
        orderId: upiOrderData?.orderId || currentOrder?._id,
        upiTransactionId: cleanUtr,
        utrNumber: cleanUtr,
        amount: upiOrderData?.amount || total,
        purpose: 'shop_order',
        ...extraMeta
      });

      const data = verifyRes?.data?.data || {};
      if (verifyRes?.data?.status !== 'success') {
        return verifyRes?.data || verifyRes;
      }
      if (!data.orderId) {
        // The order was closed while the customer was paying: the server sends the money to the wallet
        setShowUpiModal(false);
        setShowWaitingModal(false);
        setPendingOrderData(null);
        if (fetchUser) { try { await fetchUser(); } catch (e) {} }
        showAlert({
          type: 'warning',
          title: 'Order closed',
          message: data.status === 'COMPLETED'
            ? 'This order was closed before your payment came in. The money is in your wallet, so you can order again.'
            : 'This order was closed before your payment came in. The money goes to your wallet once the bank confirms it.'
        });
        return { handled: true, verified: false, data };
      }
      lastUtrRef.current = cleanUtr;
      // PAID only when the server matched a bank credit; PENDING_VERIFICATION means
      // "payment received, waiting for confirmation" — the order exists but is not paid.
      await finalizeUpiOrder({ utr: cleanUtr, isPaid: data.status === 'PAID' });
      return { handled: true, verified: data.status === 'PAID', data };
    } finally {
      setUpiVerifying(false);
    }
  };

  // Server confirmed this order's payment (socket ORDER_STATUS PAID for this order)
  const handlePaymentSuccess = async (data = null) => {
    await finalizeUpiOrder({ utr: data?.utr || lastUtrRef.current, isPaid: true });
  };

  const handleOpenUpiApp = async (appScheme = null) => {
    const chosen = appScheme || selectedUpiApp || 'generic';
    setSelectedUpiApp(chosen);
    setShowUpiModal(false);

    try {
      const result = await nativeUpiService.startUpiPayment({
        vpa: upiOrderData?.upiVpa,
        name: upiOrderData?.payeeName || 'Kwickly Admin',
        amount: upiOrderData?.amount || total,
        txnRef: upiOrderData?.razorpayOrderId,
        note: 'Order Payment',
        appKey: chosen,
      });

      console.log('[CartUPI] Native result:', JSON.stringify(result));

      // 1. If native intent captured UTR directly
      const utr = (result?.approvalRefNo || '').trim();
      if (utr && /^\d{12}$/.test(utr) && isValidUtr(utr)) {
        try {
          const verifyData = await handleManualUtrVerification(utr, {
            isIntentVerified: true,
            intentStatus: result?.status || 'SUCCESS',
            responseCode: result?.responseCode || '00',
            rawResponse: result?.rawResponse || '',
            txnId: result?.txnId || ''
          });
          if (verifyData?.handled || verifyData?.verified) return;
        } catch (e) {
          console.warn('[CartUPI] Direct intent verify error:', e);
        }
      }

      // 2. Open Waiting Modal for automated real-time SMS / clipboard detection
      setShowWaitingModal(true);
    } catch (err) {
      console.warn('[CartUPI] Launch notice:', err?.message);
      setShowWaitingModal(true);
    }
  };

  const handleCopyVpa = () => {
    if (upiOrderData?.upiVpa) {
      Clipboard.setString(upiOrderData.upiVpa);
      setCopiedVpa(true);
      setTimeout(() => setCopiedVpa(false), 2500);
    }
  };

  const defaultAddress = user?.addresses?.find(a => a.isPrimary) || user?.addresses?.[0];
  const deliveryAddressStr = defaultAddress
    ? `${defaultAddress.label || 'Home'}: ${addressLine(defaultAddress)}`
    : 'No address saved';

  // Says why when the shop has no more stock or the request failed
  const changeCart = async (change) => {
    const res = await change;
    if (res && !res.success) showAlert({ type: 'warning', title: 'Cart not updated', message: res.message || 'Please try again.' });
  };

  const renderCartItem = ({ item }) => (
    <View style={styles.itemCard}>
      <View style={styles.itemEmoji}>
        <ProductImage
          imageUrl={item.imageUrl}
          name={item.name}
          style={{ width: '100%', height: '100%', borderRadius: 12 }}
          resizeMode="contain"
          iconSize={20}
          isDarkMode={isDarkMode}
        />
      </View>
      <View style={styles.itemInfo}>
        <Text style={styles.itemName} numberOfLines={2}>{item.name}</Text>
        <Text style={styles.itemPrice}>₹{item.price} × {item.qty}</Text>
      </View>
      <View style={styles.itemActions}>
        <View style={styles.qtyRow}>
          <TouchableOpacity style={styles.qtyBtn} onPress={() => changeCart(updateItem(item._id, item.qty - 1))}>
            <Minus size={14} color={theme.colors.text} />
          </TouchableOpacity>
          <Text style={styles.qtyNum}>{item.qty}</Text>
          <TouchableOpacity style={styles.qtyBtn} onPress={() => changeCart(updateItem(item._id, item.qty + 1))}>
            <Plus size={14} color={theme.colors.text} />
          </TouchableOpacity>
        </View>
        <Text style={styles.itemSubtotal}>₹{rupees(item.price * item.qty)}</Text>
        <TouchableOpacity onPress={() => changeCart(removeItem(item._id))} style={styles.removeBtn}>
          <Trash2 size={14} color="#ef4444" />
        </TouchableOpacity>
      </View>
    </View>
  );

  if (loading && !cart && !orderSuccessModal) {
    return (
      <View style={styles.container}>
        <SkeletonScreen />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent={true} />
      
      {/* CUSTOM HEADER */}
      <LinearGradient
        colors={['#6C47FF', '#8B6FFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ paddingBottom: 20, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, position: 'relative', overflow: 'hidden' }}
      >
        <View pointerEvents="none" style={{ position: 'absolute', top: -50, right: -30, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.08)' }} />
        <View pointerEvents="none" style={{ position: 'absolute', bottom: -60, left: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.05)' }} />

        <AppBar 
          showBack={true} 
          title="My Cart" 
          subtitle={`${itemCount} ${itemCount === 1 ? 'item' : 'items'}`} 
          transparent={true} 
          showLogo={false} 
        />
      </LinearGradient>

      {!cart || !cart.items?.length ? (
        <View style={styles.emptyState}>
          <IsoScene name="bag" size={200} pieces="coins" />
          <Text style={styles.emptyTitle}>Your cart is empty</Text>
          <Text style={styles.emptyDesc}>Add items from a nearby shop to get started</Text>
          <TouchableOpacity style={styles.browseBtn} onPress={() => navigation?.navigate('Shop', { screen: 'ShopMain' })}>
            <Text style={styles.browseBtnText}>Browse Shops</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <FlatList
            data={cart.items}
            keyExtractor={i => i._id}
            renderItem={renderCartItem}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={
              <View style={styles.shopBadge}>
                <Text style={styles.shopBadgeText}>
                  Ordering from: {typeof cart.shopId === 'object' ? cart.shopId.name : 'Shop'}
                </Text>
              </View>
            }
            ListFooterComponent={
              <View>
                {/* Free Delivery Progress Banner */}
                {freeDeliveryAbove > 0 && (
                  subtotal < freeDeliveryAbove ? (
                    <View style={styles.deliveryProgressCard}>
                      <View style={styles.deliveryProgressHeader}>
                        <Truck size={16} color={theme.colors.primary} />
                        <Text style={styles.deliveryProgressText}>
                          Add <Text style={{ fontWeight: '800', color: theme.colors.primary }}>₹{rupees(freeDeliveryAbove - subtotal)}</Text> more for <Text style={{ fontWeight: '800', color: '#059669' }}>FREE Delivery</Text>
                        </Text>
                      </View>
                      <View style={styles.progressBarTrack}>
                        <View style={[styles.progressBarFill, { width: `${Math.min(100, Math.round((subtotal / freeDeliveryAbove) * 100))}%` }]} />
                      </View>
                    </View>
                  ) : (
                    <View style={styles.freeDeliveryUnlockedCard}>
                      <Check size={16} color="#059669" />
                      <Text style={styles.freeDeliveryUnlockedText}>
                        Congratulations! You unlocked <Text style={{ fontWeight: '800' }}>FREE Delivery</Text>
                      </Text>
                    </View>
                  )
                )}

                {/* Min Order Notice */}
                {minOrderAmount > 0 && subtotal < minOrderAmount && (
                  <View style={styles.minOrderNoticeCard}>
                    <IsoIcon name="bag" size={26} style={{ marginRight: 8 }} />
                    <Text style={styles.minOrderNoticeText}>
                      Min order for this shop is <Text style={{ fontWeight: '800' }}>₹{minOrderAmount}</Text>. Add ₹{rupees(minOrderAmount - subtotal)} more to checkout.
                    </Text>
                  </View>
                )}

                {/* Delivery Slot */}
                {slots.length > 0 && (
                  <TouchableOpacity
                    style={styles.slotCard}
                    onPress={() => {
                      if (selectedSlot?.dateOffset !== undefined) {
                        setSelectedDate(selectedSlot.dateOffset);
                      }
                      setShowSlotModal(true);
                    }}
                  >
                    <Clock size={18} color={theme.colors.primary} />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={styles.slotLabel}>Delivery Slot</Text>
                      <Text style={styles.slotValue}>
                        {selectedSlot ? `${selectedSlot.dateLabel || 'Today'} • ${selectedSlot.label}` : 'Select delivery time'}
                      </Text>
                    </View>
                    <ChevronRight size={18} color={theme.colors.textDim} />
                  </TouchableOpacity>
                )}

                {/* Promo Code */}
                <View style={styles.promoCard}>
                  <Tag size={18} color={theme.colors.primary} />
                  <TextInput
                    style={styles.promoInput}
                    placeholder="Enter promo code"
                    value={promoInput}
                    onChangeText={setPromoInput}
                    autoCapitalize="characters"
                    editable={!promoCode}
                  />
                  {promoCode ? (
                    <TouchableOpacity onPress={removePromo} style={styles.promoRemove}>
                      <X size={16} color="#ef4444" />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[styles.promoApplyBtn, promoLoading && { opacity: 0.5 }]}
                      onPress={handleApplyPromo}
                      disabled={promoLoading}
                    >
                      <Text style={styles.promoApplyText}>
                        {promoLoading ? '...' : 'Apply'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
                {promoNotice ? (
                  <View style={styles.promoSuccess}>
                    <X size={14} color="#ef4444" />
                    <Text style={[styles.promoSuccessText, { color: '#ef4444' }]}>{promoNotice}</Text>
                  </View>
                ) : null}
                {promoCode && (
                  <View style={styles.promoSuccess}>
                    <Check size={14} color="#059669" />
                    <Text style={styles.promoSuccessText}>
                      Code <Text raw style={{ fontWeight: '800' }}>{promoCode}</Text> applied! You save ₹{rupees(promoDiscount)}
                    </Text>
                  </View>
                )}

                {/* Bill Details */}
                <View style={styles.billBox}>
                  <Text style={styles.billTitle}>Bill Details</Text>
                  <View style={styles.billRow}>
                    <Text style={styles.billKey}>Items Total</Text>
                    <Text style={styles.billVal}>₹{rupees(subtotal)}</Text>
                  </View>
                  {promoDiscount > 0 && (
                    <View style={styles.billRow}>
                      <Text style={styles.billKey}>Promo / Shop Discount</Text>
                      <Text style={[styles.billVal, { color: '#059669' }]}>-₹{rupees(promoDiscount)}</Text>
                    </View>
                  )}
                  <View style={styles.billRow}>
                    <Text style={styles.billKey}>Delivery Fee</Text>
                    <Text style={[styles.billVal, deliveryCharge === 0 && { color: '#059669' }]}>
                      {deliveryCharge === 0 ? 'FREE' : `₹${deliveryCharge}`}
                    </Text>
                  </View>
                  {platformFee > 0 && (
                    <View style={styles.billRow}>
                      <Text style={styles.billKey}>Kwickly Platform Fee</Text>
                      <Text style={styles.billVal}>₹{platformFee.toFixed(2)}</Text>
                    </View>
                  )}
                  {gstAmount > 0 && (
                    <View style={styles.billRow}>
                      <Text style={styles.billKey}>GST on Platform Fee (18%)</Text>
                      <Text style={styles.billVal}>₹{gstAmount.toFixed(2)}</Text>
                    </View>
                  )}
                  <View style={[styles.billRow, styles.billTotalRow]}>
                    <Text style={styles.billTotalKey}>To Pay</Text>
                    <Text style={styles.billTotalVal}>₹{total.toFixed(2)}</Text>
                  </View>
                </View>

                {/* Address Bar */}
                <TouchableOpacity style={styles.addressBar} onPress={() => navigation.navigate('SavedAddresses')}>
                  <MapPin size={16} color={theme.colors.primary} />
                  <Text style={styles.addressText} numberOfLines={3}>
                    {defaultAddress ? `Delivering to: ${deliveryAddressStr}` : 'Add delivery address'}
                  </Text>
                  <ChevronRight size={16} color={theme.colors.textDim} />
                </TouchableOpacity>

                {/* Payment Method - UPI Focused */}
                <View style={styles.paymentSection}>
                  <Text style={styles.paymentTitle}>Select Payment Method</Text>
                  <View style={styles.paymentRow}>
                    {[
                      { key: 'UPI', icon: 'phone', label: 'UPI Payment', sub: 'GPay, PhonePe, Paytm' },
                      { key: 'WALLET', icon: 'wallet', label: 'Wallet', sub: `₹${Number(user?.wallet?.balance || 0).toFixed(2)}` },
                      { key: 'COD', icon: 'cash', label: 'Cash on Delivery', sub: total > 1500 ? 'Max ₹1.5k' : 'Pay at door' },
                    ].map(m => {
                      const isCodBlocked = m.key === 'COD' && total > 1500;
                      return (
                        <TouchableOpacity
                          key={m.key}
                          style={[
                            styles.methodCard,
                            paymentMethod === m.key && styles.methodCardActive,
                            isCodBlocked && { opacity: 0.45 }
                          ]}
                          onPress={() => {
                            if (isCodBlocked) {
                              showAlert({
                                type: 'info',
                                title: 'COD Limit',
                                message: 'Cash on Delivery is available for orders up to ₹1,500 only. For higher values, please pay via UPI or Wallet.'
                              });
                              return;
                            }
                            setPaymentMethod(m.key);
                          }}
                          activeOpacity={0.8}
                        >
                          <IsoIcon name={m.icon} size={38} style={{ marginBottom: 6 }} />
                          <Text style={styles.methodLabel} numberOfLines={2}>{m.label}</Text>
                          <Text style={[styles.methodSub, isCodBlocked && { color: '#EF4444' }]} numberOfLines={2}>{m.sub}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Trust Badges */}
                <View style={styles.trustRow}>
                  <View style={styles.trustBadge}>
                    <Shield size={14} color="#059669" />
                    <Text style={styles.trustText}>Secure UPI Payment</Text>
                  </View>
                  <View style={styles.trustBadge}>
                    <Truck size={14} color="#059669" />
                    <Text style={styles.trustText}>Fast Delivery</Text>
                  </View>
                  <View style={styles.trustBadge}>
                    <Zap size={14} color="#059669" />
                    <Text style={styles.trustText}>Live Tracking</Text>
                  </View>
                </View>
              </View>
            }
          />

          {/* Checkout Button */}
          <View style={[styles.footer, { paddingBottom: 16 }]}>
            <View>
              <Text style={styles.totalLabel}>Grand Total</Text>
              <Text style={styles.totalValue}>₹{rupees(total)}</Text>
            </View>
            <TouchableOpacity
              style={[styles.checkoutBtn, isProcessing && { opacity: 0.6 }]}
              disabled={isProcessing}
              onPress={handlePlaceOrder}
            >
              {paymentMethod === 'UPI' ? <Zap size={18} color="#FFFFFF" /> : <CreditCard size={18} color="#FFFFFF" />}
              <Text style={styles.checkoutText}>
                {isProcessing ? 'Processing...' : paymentMethod === 'UPI' ? `Pay ₹${rupees(total)} with UPI` : paymentMethod === 'COD' ? `Place Order · ₹${rupees(total)}` : `Pay ₹${rupees(total)} via Wallet`}
              </Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      )}

      {/* UPI App Selection Modal */}
      <Modal visible={showUpiModal} transparent animationType="slide" onRequestClose={() => setShowUpiModal(false)}>
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowUpiModal(false)} />
          <View style={[styles.upiModalContent, { paddingBottom: 20 + insets.bottom }]}>
            <View style={styles.upiModalHeader}>
              <View style={styles.upiBadge}>
                <Zap size={22} color="#6C47FF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.upiModalTitle}>Pay via Direct UPI</Text>
                <Text style={styles.upiModalSub}>Order #{currentOrder?.orderNumber || ''} • ₹{rupees(upiOrderData?.amount || total)}</Text>
              </View>
              <TouchableOpacity onPress={() => setShowUpiModal(false)} style={styles.modalCloseBtn}>
                <X size={20} color={theme.colors.textDim} />
              </TouchableOpacity>
            </View>

            {/* Quick UPI Apps Grid */}
            <Text style={styles.upiAppsTitle}>Select Your UPI App:</Text>
            <View style={styles.upiAppsGrid}>
              {[
                { key: 'gpay', name: 'Google Pay', icon: GooglePayIcon },
                { key: 'phonepe', name: 'PhonePe', icon: PhonePeIcon },
                { key: 'paytm', name: 'Paytm', icon: PaytmIcon },
                { key: 'bhim', name: 'BHIM', icon: BhimIcon },
                { key: 'cred', name: 'CRED', icon: CredIcon },
              ].map((app) => {
                const IconComponent = app.icon;
                const isSelected = selectedUpiApp === app.key;
                return (
                  <TouchableOpacity
                    key={app.key}
                    style={[styles.upiAppBtn, isSelected && styles.upiAppBtnSelected]}
                    onPress={() => handleOpenUpiApp(app.key)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.upiAppIconBox}>
                      <IconComponent size={36} />
                    </View>
                    <Text style={[styles.upiAppName, isSelected && styles.upiAppNameSelected]}>
                      {app.name}
                    </Text>
                    {isSelected && (
                      <View style={styles.upiAppCheckBadge}>
                        <Check size={10} color="#FFF" />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Payee VPA Info */}
            <View style={styles.vpaBox}>
              <View style={{ flex: 1 }}>
                <Text style={styles.vpaLabel}>Admin UPI ID (Official Escrow)</Text>
                <Text style={styles.vpaValue}>{upiOrderData?.upiVpa || 'UPI Payment'}</Text>
              </View>
              <TouchableOpacity style={styles.copyVpaBtn} onPress={handleCopyVpa}>
                {copiedVpa ? <CheckCircle2 size={16} color="#10B981" /> : <Copy size={16} color="#6C47FF" />}
                <Text style={[styles.copyVpaText, copiedVpa && { color: '#10B981' }]}>
                  {copiedVpa ? 'Copied' : 'Copy'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Primary Action Button */}
            <TouchableOpacity
              style={styles.openAppPrimaryBtn}
              onPress={() => handleOpenUpiApp(selectedUpiApp || 'generic')}
              activeOpacity={0.85}
            >
              <Zap size={18} color="#FFFFFF" />
              <Text style={styles.openAppPrimaryText}>
                Pay ₹{rupees(total)} via {selectedUpiApp === 'gpay' ? 'Google Pay' : selectedUpiApp === 'phonepe' ? 'PhonePe' : selectedUpiApp === 'paytm' ? 'Paytm' : selectedUpiApp === 'cred' ? 'CRED' : selectedUpiApp === 'bhim' ? 'BHIM' : 'any UPI app'}
              </Text>
              <ArrowRight size={18} color="#FFFFFF" />
            </TouchableOpacity>

            <TouchableOpacity style={styles.cancelUpiBtn} onPress={handleCancelPayment}>
              <Text style={styles.cancelUpiText}>✕ Cancel Payment</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Real-time Automated Bank Verification Waiting Modal */}
      {showWaitingModal && (
        <UpiPaymentWaitingModal
          visible={showWaitingModal}
          onClose={handleCloseWaiting}
          onSuccess={handlePaymentSuccess}
          amount={upiOrderData?.amount || total}
          orderId={upiOrderData?.razorpayOrderId}
          shopOrderId={upiOrderData?.orderId}
          payeeName={upiOrderData?.payeeName}
          upiVpa={upiOrderData?.upiVpa}
          purpose="shop_order"
          onSubmitManualUtr={handleManualUtrVerification}
        />
      )}

      {/* Delivery Slot Modal */}
      <Modal visible={showSlotModal} transparent animationType="slide" onRequestClose={() => setShowSlotModal(false)}>
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowSlotModal(false)} />
          <View style={styles.modalContent}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <Text style={styles.modalTitle}>Delivery Schedule</Text>
              <TouchableOpacity onPress={() => setShowSlotModal(false)} style={{ padding: 4 }}>
                <X size={20} color={theme.colors.textDim} />
              </TouchableOpacity>
            </View>

            {/* Date Selection Pills */}
            <View style={styles.dateTabsRow}>
              {[0, 1, 2].map(offset => (
                <TouchableOpacity
                  key={offset}
                  style={[styles.dateTabPill, selectedDate === offset && styles.dateTabPillActive]}
                  onPress={() => setSelectedDate(offset)}
                >
                  <Text style={[styles.dateTabPillText, selectedDate === offset && styles.dateTabPillTextActive]}>
                    {getDateTabLabel(offset)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              {slots.map((slot, idx) => {
                const passed = isSlotPassed(slot, selectedDate);
                const isSelected = selectedSlot?.label === slot.label && (selectedSlot?.dateOffset ?? 0) === selectedDate;
                return (
                  <TouchableOpacity
                    key={idx}
                    style={[
                      styles.slotOption,
                      isSelected && styles.slotOptionActive,
                      passed && { opacity: 0.45, backgroundColor: theme.colors.surface }
                    ]}
                    disabled={passed}
                    onPress={() => {
                      if (!passed) {
                        const chosen = {
                          ...slot,
                          dateOffset: selectedDate,
                          date: getFullDateString(selectedDate),
                          dateLabel: getDateTabLabel(selectedDate)
                        };
                        setSelectedSlot(chosen);
                        setShowSlotModal(false);
                      }
                    }}
                  >
                    <Clock size={18} color={isSelected ? '#fff' : passed ? '#94a3b8' : theme.colors.primary} />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={[styles.slotOptionText, isSelected && { color: '#fff' }, passed && { color: '#94a3b8' }]}>
                        {slot.label}
                      </Text>
                      {passed && (
                        <Text style={{ fontSize: 11, color: '#ef4444', fontWeight: '700', marginTop: 2 }}>
                          Passed for today
                        </Text>
                      )}
                    </View>
                    {isSelected && <Check size={18} color="#fff" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Custom Order Placed Success Modal */}
      <Modal visible={Boolean(orderSuccessModal)} transparent animationType="fade" onRequestClose={() => setOrderSuccessModal(null)}>
        <View style={styles.successModalOverlay}>
          <View style={[styles.successModalCard, { position: 'relative', maxHeight: '90%' }]}>
            <ScrollView style={{ width: '100%' }} contentContainerStyle={{ alignItems: 'center' }} showsVerticalScrollIndicator={false} bounces={false}>
            <TouchableOpacity
              style={{ position: 'absolute', top: 16, right: 16, zIndex: 10, padding: 6 }}
              onPress={() => setOrderSuccessModal(null)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <X size={20} color={theme.colors.textDim} />
            </TouchableOpacity>

            <IsoScene name={orderSuccessModal?.isPaid || orderSuccessModal?.method === 'Cash on Delivery' ? 'success' : 'clock'} size={150} pieces="stars" />

            <Text style={styles.successModalTitle}>{orderSuccessModal?.isPaid || orderSuccessModal?.method === 'Cash on Delivery' ? 'Order Placed!' : 'Payment Received'}</Text>
            <Text style={styles.successModalSub}>
              {orderSuccessModal?.isPaid || orderSuccessModal?.method === 'Cash on Delivery' ? (
                <>Order <Text style={{ fontWeight: '900', color: theme.colors.text }}>{orderSuccessModal?.orderNumber}</Text> has been created successfully.</>
              ) : (
                <>Payment received, waiting for confirmation. Order <Text style={{ fontWeight: '900', color: theme.colors.text }}>{orderSuccessModal?.orderNumber}</Text> is placed and will be confirmed once the payment is verified.</>
              )}
            </Text>

            <View style={styles.successDetailsBox}>
              <View style={styles.successDetailRow}>
                <Text style={styles.successDetailKey}>Order Total</Text>
                <Text style={[styles.successDetailVal, { fontSize: 15, fontWeight: '900', color: theme.colors.primary }]}>
                  ₹{rupees(orderSuccessModal?.total)}
                </Text>
              </View>

              <View style={styles.successDetailRow}>
                <Text style={styles.successDetailKey}>Payment Method</Text>
                <View style={styles.paymentMethodPill}>
                  <Text style={styles.paymentMethodPillText}>
                    {orderSuccessModal?.method === 'Wallet' ? 'Kwickly Wallet' : orderSuccessModal?.method === 'Cash on Delivery' ? 'Cash on Delivery' : 'Direct UPI'}
                  </Text>
                </View>
              </View>

              <View style={styles.successDetailRow}>
                <Text style={styles.successDetailKey}>Payment Status</Text>
                <View style={[
                  styles.paymentStatusBadge,
                  orderSuccessModal?.isPaid ? styles.statusBadgePaid : styles.statusBadgePending
                ]}>
                  <Text style={[
                    styles.paymentStatusBadgeText,
                    orderSuccessModal?.isPaid ? styles.statusTextPaid : styles.statusTextPending
                  ]}>
                    {orderSuccessModal?.isPaid ? '✓ Paid' : orderSuccessModal?.method === 'Cash on Delivery' ? 'Pay on delivery' : 'Awaiting Confirmation'}
                  </Text>
                </View>
              </View>

              {orderSuccessModal?.utr ? (
                <View style={[styles.successDetailRow, { alignItems: 'flex-start', paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border }]}>
                  <Text style={[styles.successDetailKey, { marginTop: 4 }]}>UTR Ref</Text>
                  <View style={styles.utrBadgeBox}>
                    <Text style={styles.utrBadgeText}>{orderSuccessModal.utr}</Text>
                  </View>
                </View>
              ) : null}

              {orderSuccessModal?.slot ? (
                <View style={[styles.successDetailRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border, paddingTop: 6 }]}>
                  <Text style={styles.successDetailKey}>Delivery Slot</Text>
                  <Text style={[styles.successDetailVal, { color: '#6C47FF', maxWidth: '65%', textAlign: 'right' }]}>
                    {orderSuccessModal.slot}
                  </Text>
                </View>
              ) : null}
            </View>

            <TouchableOpacity
              style={styles.trackOrderBtn}
              activeOpacity={0.85}
              onPress={() => {
                const oid = orderSuccessModal?.orderId;
                setOrderSuccessModal(null);
                navigation.navigate('ShopOrderDetails', { orderId: oid });
              }}
            >
              <Text style={styles.trackOrderBtnText}>Track Order</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.continueShopBtn}
              activeOpacity={0.8}
              onPress={() => {
                setOrderSuccessModal(null);
                navigation.navigate('Shop', { screen: 'ShopMain' });
              }}
            >
              <Text style={styles.continueShopBtnText}>Continue Shopping</Text>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Pin a saved address that has no map location */}
      {pinAddress && (
        <AddressMapModal
          visible={Boolean(pinAddress)}
          onClose={() => setPinAddress(null)}
          onSave={async (payload) => {
            try {
              await customerService.updateAddress(pinAddress._id, payload);
              if (fetchUser) await fetchUser();
              setPinAddress(null);
              showAlert({ type: 'success', title: 'Location Saved', message: 'Your delivery location is pinned. Tap Pay to place your order.' });
            } catch (err) {
              showAlert({ type: 'error', title: 'Could Not Save Address', message: err?.response?.data?.message || err?.message || 'Please try again.' });
            }
          }}
          initialData={pinAddress}
          theme={theme}
          isDarkMode={isDarkMode}
        />
      )}

      {/* Rich CustomAlert Dialog */}
      <CustomAlert
        visible={alertConfig.visible}
        type={alertConfig.type}
        title={alertConfig.title}
        message={alertConfig.message}
        confirmText={alertConfig.confirmText}
        cancelText={alertConfig.cancelText}
        showCancel={alertConfig.showCancel}
        onConfirm={alertConfig.onConfirm}
        onCancel={alertConfig.onCancel}
        onRequestClose={alertConfig.onCancel}
      />
    </View>
  );
};

const createStyles = (theme, isDarkMode) => StyleSheet.create({
  container:      { flex: 1, backgroundColor: theme.colors.background },
  list:           { padding: 16, paddingBottom: 20, width: '100%', maxWidth: 720, alignSelf: 'center' },
  shopBadge:      { backgroundColor: theme.colors.primary + '15', borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: theme.colors.primary + '30' },
  shopBadgeText:  { fontSize: 13, fontWeight: '700', color: theme.colors.primary },
  deliveryProgressCard: { backgroundColor: theme.colors.surface, borderRadius: 14, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: theme.colors.border },
  deliveryProgressHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  deliveryProgressText: { fontSize: 13, color: theme.colors.text, fontWeight: '600', flex: 1 },
  progressBarTrack: { height: 6, backgroundColor: theme.colors.border, borderRadius: 3, overflow: 'hidden' },
  progressBarFill: { height: '100%', backgroundColor: theme.colors.primary, borderRadius: 3 },
  freeDeliveryUnlockedCard: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#05966915', borderWidth: 1, borderColor: '#05966930', borderRadius: 14, padding: 12, marginBottom: 12 },
  freeDeliveryUnlockedText: { fontSize: 13, color: '#059669', fontWeight: '700', flex: 1 },
  minOrderNoticeCard: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f59e0b15', borderWidth: 1, borderColor: '#f59e0b40', borderRadius: 14, padding: 12, marginBottom: 12 },
  minOrderNoticeEmoji: { fontSize: 16 },
  minOrderNoticeText: { fontSize: 13, color: isDarkMode ? '#fbbf24' : '#b45309', fontWeight: '700', flex: 1 },
  itemCard:       { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface, borderRadius: 16, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: theme.colors.border },
  itemEmoji:      { width: 48, height: 48, borderRadius: 12, backgroundColor: theme.colors.background, justifyContent: 'center', alignItems: 'center' },
  itemInfo:       { flex: 1, marginLeft: 12 },
  itemName:       { fontSize: 14, fontWeight: '700', color: theme.colors.text, marginBottom: 4 },
  itemPrice:      { fontSize: 12, color: theme.colors.textDim, fontWeight: '600' },
  itemActions:    { alignItems: 'flex-end', gap: 6 },
  qtyRow:         { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8, overflow: 'hidden' },
  qtyBtn:         { width: 28, height: 28, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.colors.background },
  qtyNum:         { paddingHorizontal: 10, fontSize: 14, fontWeight: '800', color: theme.colors.text },
  itemSubtotal:   { fontSize: 14, fontWeight: '900', color: theme.colors.text },
  removeBtn:      { padding: 4 },
  slotCard:       { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface, borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: theme.colors.border },
  slotLabel:      { fontSize: 12, color: theme.colors.textDim, fontWeight: '600' },
  slotValue:      { fontSize: 14, fontWeight: '700', color: theme.colors.text, marginTop: 2 },
  promoCard:      { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface, borderRadius: 14, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: theme.colors.border, gap: 10 },
  promoInput:     { flex: 1, fontSize: 14, fontWeight: '600', color: theme.colors.text, paddingVertical: 4 },
  promoApplyBtn:  { backgroundColor: theme.colors.primary, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  promoApplyText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  promoRemove:    { padding: 6 },
  promoSuccess:   { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10, paddingHorizontal: 4 },
  promoSuccessText: { fontSize: 13, color: '#059669', fontWeight: '600' },
  billBox:        { backgroundColor: theme.colors.surface, borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: theme.colors.border },
  billTitle:      { fontSize: 15, fontWeight: '800', color: theme.colors.text, marginBottom: 12 },
  billRow:        { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  billKey:        { fontSize: 13, color: theme.colors.textDim, fontWeight: '600' },
  billVal:        { fontSize: 13, color: theme.colors.text, fontWeight: '700' },
  billTotalRow:   { borderTopWidth: 1, borderTopColor: theme.colors.border, marginTop: 8, paddingTop: 10 },
  billTotalKey:   { fontSize: 15, fontWeight: '800', color: theme.colors.text },
  billTotalVal:   { fontSize: 20, fontWeight: '900', color: theme.colors.text },
  trustRow:       { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 12, marginBottom: 8 },
  trustBadge:     { flexDirection: 'row', alignItems: 'center', gap: 4 },
  trustText:      { fontSize: 11, color: '#059669', fontWeight: '600' },
  addressBar:     { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, marginTop: 12, borderRadius: 16, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  addressText:    { flex: 1, fontSize: 13, color: theme.colors.text, fontWeight: '600' },
  paymentSection: { padding: 14, marginTop: 12, borderRadius: 16, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  paymentTitle:   { fontSize: 14, fontWeight: '800', color: theme.colors.text, marginBottom: 10 },
  paymentRow:     { flexDirection: 'row', gap: 8 },
  methodCard:     { flex: 1, backgroundColor: theme.colors.background, borderWidth: 1.5, borderColor: theme.colors.border, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 5, alignItems: 'center' },
  methodCardActive: { borderColor: theme.colors.primary, backgroundColor: isDarkMode ? 'rgba(108,71,255,0.12)' : '#EDE9FE' },
  methodLabel:    { fontSize: 13, fontWeight: '800', color: theme.colors.text, textAlign: 'center' },
  methodSub:      { fontSize: 11, color: theme.colors.textDim, marginTop: 3, textAlign: 'center' },
  footer:         { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 16, paddingBottom: 24, backgroundColor: theme.colors.surface, borderTopWidth: 1, borderTopColor: theme.colors.border, width: '100%', maxWidth: 720, alignSelf: 'center' },
  totalLabel:     { fontSize: 11, color: theme.colors.textDim, fontWeight: '600' },
  totalValue:     { fontSize: 22, fontWeight: '900', color: theme.colors.text },
  checkoutBtn:    { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.colors.primary, flexShrink: 1, paddingHorizontal: 18, paddingVertical: 14, borderRadius: 16 },
  checkoutText:   { fontSize: 15, fontWeight: '800', color: '#FFFFFF', flexShrink: 1, textAlign: 'center' },
  emptyState:     { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 40, gap: 12 },
  emptyTitle:     { fontSize: 20, fontWeight: '800', color: theme.colors.text },
  emptyDesc:      { fontSize: 14, color: theme.colors.textDim, textAlign: 'center' },
  browseBtn:      { marginTop: 12, backgroundColor: theme.colors.primary, paddingHorizontal: 32, paddingVertical: 14, borderRadius: 14 },
  browseBtnText:  { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  modalOverlay:   { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalBackdrop:  { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  modalContent:   { backgroundColor: theme.colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '60%', width: '100%', maxWidth: 540, alignSelf: 'center' },
  modalTitle:     { fontSize: 18, fontWeight: '800', color: theme.colors.text },
  dateTabsRow:    { flexDirection: 'row', gap: 8, marginBottom: 16 },
  dateTabPill:    { flex: 1, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, alignItems: 'center' },
  dateTabPillActive: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primary + '18' },
  dateTabPillText: { fontSize: 12, fontWeight: '700', color: theme.colors.textDim },
  dateTabPillTextActive: { color: theme.colors.primary, fontWeight: '900' },
  slotOption:     { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  slotOptionActive: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primary },
  slotOptionText: { flex: 1, fontSize: 15, fontWeight: '700', color: theme.colors.text },
  
  // UPI Modal Styles
  upiModalContent: { backgroundColor: theme.colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 32, width: '100%', maxWidth: 540, alignSelf: 'center' },
  upiModalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  upiBadge: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#6C47FF18', justifyContent: 'center', alignItems: 'center' },
  upiModalTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.text },
  upiModalSub: { fontSize: 12, color: theme.colors.textDim, marginTop: 2 },
  modalCloseBtn: { padding: 8 },
  upiAppsTitle: { fontSize: 13, fontWeight: '700', color: theme.colors.textDim, marginBottom: 12 },
  upiAppsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  upiAppBtn: { width: '31%', alignItems: 'center', paddingVertical: 12, backgroundColor: theme.colors.background, borderRadius: 16, borderWidth: 1.5, borderColor: theme.colors.border, position: 'relative' },
  upiAppBtnSelected: { borderColor: '#6C47FF', backgroundColor: isDarkMode ? 'rgba(108,71,255,0.15)' : '#F5F3FF' },
  upiAppIconBox: { width: 42, height: 42, justifyContent: 'center', alignItems: 'center', marginBottom: 6 },
  upiAppName: { fontSize: 11, fontWeight: '700', color: theme.colors.text },
  upiAppNameSelected: { color: '#6C47FF', fontWeight: '900' },
  upiAppCheckBadge: { position: 'absolute', top: 4, right: 4, width: 16, height: 16, borderRadius: 8, backgroundColor: '#6C47FF', justifyContent: 'center', alignItems: 'center' },
  
  paymentActiveBanner: { backgroundColor: isDarkMode ? 'rgba(16,185,129,0.12)' : '#ECFDF5', borderWidth: 1, borderColor: '#10B98140', borderRadius: 16, padding: 14, marginBottom: 16 },
  paymentActiveHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  pulseDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981' },
  paymentActiveTitle: { fontSize: 13, fontWeight: '800', color: '#10B981' },
  paymentActiveText: { fontSize: 12, color: isDarkMode ? '#D1FAE5' : '#065F46', lineHeight: 17, marginBottom: 10 },
  utrInputBox: { backgroundColor: theme.colors.background, borderRadius: 14, padding: 12, borderWidth: 1.5, borderColor: '#10B981', marginTop: 4 },
  utrInputLabel: { fontSize: 11, fontWeight: '800', color: '#10B981', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 },
  utrInput: { fontSize: 15, fontWeight: '800', color: theme.colors.text, paddingVertical: 2, letterSpacing: 1 },
  utrHelpText: { fontSize: 11, color: theme.colors.textDim, marginTop: 4, lineHeight: 14 },

  vpaBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: theme.colors.background, borderRadius: 14, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: theme.colors.border },
  vpaLabel: { fontSize: 11, color: theme.colors.textDim, fontWeight: '600' },
  vpaValue: { fontSize: 14, fontWeight: '800', color: theme.colors.text, marginTop: 2 },
  copyVpaBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#6C47FF12' },
  copyVpaText: { fontSize: 12, fontWeight: '800', color: '#6C47FF' },
  
  openAppPrimaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: theme.colors.primary, paddingVertical: 16, borderRadius: 16, marginBottom: 10 },
  openAppPrimaryText: { fontSize: 15, fontWeight: '900', color: '#FFFFFF' },

  confirmUpiBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#10B981', paddingVertical: 16, borderRadius: 16, marginBottom: 10 },
  confirmUpiBtnText: { fontSize: 15, fontWeight: '900', color: '#FFFFFF' },

  upiSecondaryRow: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', marginBottom: 10, paddingHorizontal: 10 },
  upiSecondaryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  upiSecondaryText: { fontSize: 12, fontWeight: '700', color: '#6C47FF' },

  cancelUpiBtn: { alignItems: 'center', paddingVertical: 10 },
  cancelUpiText: { fontSize: 13, fontWeight: '700', color: theme.colors.textDim },

  // Order Success Modal Styles
  successModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  successModalCard: { width: '100%', maxWidth: 360, backgroundColor: theme.colors.surface, borderRadius: 28, padding: 22, alignItems: 'center', borderWidth: 1, borderColor: theme.colors.border, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.25, shadowRadius: 20, elevation: 10 },
  successBadgeCircle: { width: 64, height: 64, borderRadius: 32, justifyContent: 'center', alignItems: 'center', marginBottom: 14, elevation: 4 },
  successModalTitle: { fontSize: 22, fontWeight: '900', color: theme.colors.text, marginBottom: 6, textAlign: 'center' },
  successModalSub: { fontSize: 13, color: theme.colors.textDim, textAlign: 'center', lineHeight: 18, marginBottom: 16 },
  successDetailsBox: { width: '100%', backgroundColor: theme.colors.background, borderRadius: 16, padding: 14, marginBottom: 18, borderWidth: 1, borderColor: theme.colors.border },
  successDetailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  successDetailKey: { fontSize: 12, color: theme.colors.textDim, fontWeight: '700' },
  successDetailVal: { fontSize: 13, color: theme.colors.text, fontWeight: '800' },
  paymentMethodPill: { backgroundColor: theme.colors.surface, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 8, borderWidth: 1, borderColor: theme.colors.border },
  paymentMethodPillText: { fontSize: 12, fontWeight: '800', color: theme.colors.text },
  paymentStatusBadge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 8 },
  statusBadgePaid: { backgroundColor: '#10B98118' },
  statusBadgePending: { backgroundColor: '#F59E0B18' },
  paymentStatusBadgeText: { fontSize: 11.5, fontWeight: '900' },
  statusTextPaid: { color: '#10B981' },
  statusTextPending: { color: '#D97706' },
  utrBadgeBox: { backgroundColor: isDarkMode ? 'rgba(245,158,11,0.12)' : '#FEF3C7', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: '#F59E0B40' },
  utrBadgeText: { fontSize: 12, fontWeight: '900', color: isDarkMode ? '#FDE68A' : '#B45309', letterSpacing: 0.8 },
  trackOrderBtn: { width: '100%', backgroundColor: theme.colors.primary, paddingVertical: 15, borderRadius: 16, alignItems: 'center', marginBottom: 10 },
  trackOrderBtnText: { fontSize: 15, fontWeight: '900', color: '#FFFFFF' },
  continueShopBtn: { width: '100%', backgroundColor: theme.colors.background, paddingVertical: 13, borderRadius: 16, alignItems: 'center', borderWidth: 1, borderColor: theme.colors.border },
  continueShopBtnText: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
});

export default CartScreen;

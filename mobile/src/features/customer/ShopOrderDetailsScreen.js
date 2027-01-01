import React, { useState, useEffect, useCallback } from 'react';
import { formatStatus, formatMinutes } from '../../utils/helpers';
import { 
  View, 
  StyleSheet, 
  ScrollView, 
  StatusBar, 
  ActivityIndicator, 
  Alert, 
  Share 
} from 'react-native';
import { Text } from '../../components/ui/Text';
import IsoIcon from '../../components/iso/IsoIcon';
import { TouchableOpacity } from '../../components/ui/Touchable';
import MapWebView from '../../components/map/MapWebView';
import { buildTrackingMapHtml } from '../../components/map/mapHtml';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { getSafeBottomInset, getSafeTopInset } from '../../utils/safeInsets';
import { useAuth } from '../../context/AuthContext';
import useSocket from '../../hooks/useSocket';
import { shopService } from '../../services/shopService';
import LinearGradient from 'react-native-linear-gradient';
import AppBar from '../../components/AppBar';
import Modal from '../../components/ui/Modal';
import { distanceKm, estimateEtaMinutes, formatDistance } from '../../utils/geo';
import { 
  Check, Clock, CheckCircle2, XCircle, AlertTriangle, 
  Package, MapPin, FileText, ArrowLeft, RefreshCw, Wallet, RotateCcw, X 
} from 'lucide-react-native';
import { tr, trLines } from '../../i18n';

const ShopOrderDetailsScreen = ({ route, navigation }) => {
  const { theme, isDarkMode } = useTheme();
  const { user, fetchUser } = useAuth();

  const { orderId } = route.params || {};
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [showMap, setShowMap] = useState(false);

  const styles = createStyles(theme, isDarkMode);
  const insets = useSafeAreaInsets();

  const [renewingOtp, setRenewingOtp] = useState(false);
  // Issue a fresh OTP when the old one expired or got locked by wrong attempts.
  const renewOtp = async () => {
    try {
      setRenewingOtp(true);
      const res = await shopService.regenerateDeliveryOtp(orderId);
      const fresh = res.data?.data?.deliveryOtp;
      if (fresh) setOrder(prev => (prev ? { ...prev, deliveryOtp: fresh } : prev));
      Alert.alert('New OTP ready', 'Share the new code with the delivery partner.');
    } catch (e) {
      Alert.alert('Could not get a new OTP', e?.response?.data?.message || e?.message || 'Please try again.');
    } finally {
      setRenewingOtp(false);
    }
  };

  const fetchOrder = useCallback(async (showLoader = true) => {
    try {
      if (showLoader) setLoading(true);
      const res = await shopService.getOrderById(orderId);
      if (res.data?.status === 'success') {
        setOrder(res.data.data);
      }
    } catch (e) {
      console.warn('[ShopOrderDetails] fetch error:', e?.message);
    } finally {
      if (showLoader) setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (!orderId) return;
    fetchOrder(true);
    const interval = setInterval(() => fetchOrder(false), 5000);
    return () => clearInterval(interval);
  }, [orderId, fetchOrder]);

  useSocket({
    role: 'CUSTOMER',
    userId: user?._id || user?.id,
    onEvent: (event, data) => {
      if (event === 'ORDER_STATUS' && (data?.orderId === orderId || !data?.orderId)) {
        fetchOrder(false);
      }
    }
  });

  const handleCancelOrder = () => {
    if (!order) return;
    const isPaid = order.payment?.status === 'PAID' || order.payment?.method === 'WALLET';
    const isUpiPending = order.payment?.status === 'PENDING_VERIFICATION';

    let refundMsg = 'Are you sure you want to cancel this order?';
    if (isPaid) {
      refundMsg = `Are you sure you want to cancel this order? The paid amount of ₹${order.total || 0} will be immediately refunded back to your Kwickly Wallet.`;
    } else if (isUpiPending) {
      refundMsg = `Are you sure you want to cancel this order? If your UPI payment was deducted by your bank, our support will credit your wallet upon verification.`;
    }

    Alert.alert(
      'Cancel Order?',
      refundMsg,
      [
        { text: 'Keep Order', style: 'cancel' },
        {
          text: 'Yes, Cancel Order',
          style: 'destructive',
          onPress: async () => {
            try {
              setCancelling(true);
              const res = await shopService.cancelOrder(orderId);
              if (res.data?.status === 'success') {
                if (fetchUser) await fetchUser();
                Alert.alert(
                  'Order Cancelled',
                  isPaid 
                    ? `Order #${order.orderNumber || orderId?.slice(-6)?.toUpperCase()} has been cancelled and ₹${order.total || 0} has been refunded to your Kwickly Wallet.`
                    : `Order #${order.orderNumber || orderId?.slice(-6)?.toUpperCase()} has been cancelled successfully.`,
                  [{ text: 'OK', onPress: () => fetchOrder(true) }]
                );
              }
            } catch (err) {
              Alert.alert(
                'Cancellation Failed', 
                err.response?.data?.message || err.message || 'Unable to cancel this order in its current status.'
              );
            } finally {
              setCancelling(false);
            }
          }
        }
      ]
    );
  };

  if (!loading && !order) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: theme.colors.text }}>Could not load this order</Text>
        <Text style={{ fontSize: 13, color: theme.colors.textDim, textAlign: 'center', marginTop: 6 }}>Check your internet connection and try again.</Text>
        <TouchableOpacity onPress={() => fetchOrder(true)} style={{ marginTop: 18, backgroundColor: theme.colors.primary, paddingHorizontal: 26, paddingVertical: 12, borderRadius: 12 }}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>Try again</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ marginTop: 14, padding: 6 }}>
          <Text style={{ color: theme.colors.primary, fontWeight: '700' }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (loading || !order) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  const o = {
    id: order.orderNumber || `#${String(order._id || '').slice(-6).toUpperCase()}`,
    shop: order.shopId?.name || 'Shop',
    s: order.status,
    amt: Number(order.total ?? order.payment?.amount ?? 0).toFixed(2),
    icon: 'shop',
    color: '#10b981'
  };

  const isCancelled = o.s === 'CANCELLED';
  const isDelivered = o.s === 'DELIVERED';
  const isActive = ['NEW', 'CONFIRMED', 'PACKING', 'OUT_FOR_DELIVERY'].includes(o.s);
  const canCancel = ['NEW', 'CONFIRMED', 'PACKING'].includes(o.s);
  const isOutForDelivery = o.s === 'OUT_FOR_DELIVERY';
  const priceNum = o.amt;

  const isUpiVerification = order.payment?.status === 'PENDING_VERIFICATION' && !isCancelled;
  const isWalletPaid = order.payment?.status === 'PAID' || order.payment?.method === 'WALLET';
  // A wallet order that was never charged has nothing to give back
  const isRefunded = order.payment?.status === 'REFUNDED' || (isCancelled && order.payment?.status === 'PAID');

  const items = order.items || [];
  const subtotal = order.subtotal || 0;
  const deliveryFee = order.deliveryFee || 0;
  const platformFee = order.platformFee || 0;
  const gstAmount = order.gstAmount || 0;

  const mapLat = Number(order.deliveryLocation?.coordinates?.[1]) || 23.0350;
  const mapLng = Number(order.deliveryLocation?.coordinates?.[0]) || 72.5293;
  // Real shop position only — no invented offset. Without it we skip the shop pin and route.
  const shopLat = Number(order.shopId?.location?.coordinates?.[1]) || 0;
  const shopLng = Number(order.shopId?.location?.coordinates?.[0]) || 0;
  const hasShopCoords = !!(shopLat && shopLng);
  const hasDeliveryCoords = !!(Number(order.deliveryLocation?.coordinates?.[1]) && Number(order.deliveryLocation?.coordinates?.[0]));
  const routeKm = hasShopCoords && hasDeliveryCoords
    ? distanceKm({ lat: shopLat, lng: shopLng }, { lat: mapLat, lng: mapLng })
    : null;
  const routeEta = estimateEtaMinutes(routeKm);
  const routeDist = formatDistance(routeKm);

  let trackingIcon = 'doc';
  let trackingTitle = 'Order Placed';
  let trackingSub = 'Waiting for shop to confirm';
  // Badge shows measured shop→address distance; drive ETA only once the order is on its way
  let trackingEta = routeDist ? `${routeDist} away` : null;

  if (o.s === 'CONFIRMED') {
    trackingIcon = 'success';
    trackingTitle = 'Order Confirmed';
    trackingSub = `${o.shop} accepted your order`;
  } else if (o.s === 'PACKING') {
    trackingIcon = 'parcel';
    trackingTitle = 'Processing & Packing';
    trackingSub = 'Shop is preparing your items';
  } else if (o.s === 'OUT_FOR_DELIVERY') {
    trackingIcon = 'truck';
    trackingTitle = 'Out for Delivery';
    trackingSub = order.deliveryStaffName ? `Delivery partner: ${order.deliveryStaffName}` : 'Partner is on the way to your address';
    trackingEta = routeEta ? `~${formatMinutes(routeEta)} drive` : null;
  } else if (o.s === 'DELIVERED') {
    trackingIcon = 'home';
    trackingTitle = 'Order Delivered';
    trackingSub = 'Delivered to your address';
    trackingEta = 'Delivered ✓';
  }

  // There is no live rider GPS for shop deliveries, so the map shows the real shop and address
  // with a guide line between them and never a made-up rider.
  const mapMode = o.s === 'DELIVERED' ? 'done' : o.s === 'CANCELLED' ? 'cancelled' : 'route';
  const mapHTML = buildTrackingMapHtml({
    dest: { lat: mapLat, lng: mapLng },
    origin: hasShopCoords ? { lat: shopLat, lng: shopLng } : null,
    mode: mapMode,
    dark: isDarkMode,
  });

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#6C47FF" />
      
      {/* App Bar - Themed */}
      <LinearGradient
        colors={['#6C47FF', '#8B6FFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ paddingBottom: 16, borderBottomLeftRadius: 26, borderBottomRightRadius: 26, position: 'relative', overflow: 'hidden' }}
      >
        <View pointerEvents="none" style={{ position: 'absolute', top: -50, right: -30, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.08)' }} />
        <View pointerEvents="none" style={{ position: 'absolute', bottom: -60, left: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.05)' }} />

        <AppBar 
          showBack={true} 
          title="Order Details" 
          subtitle={o.id} 
          transparent={true} 
          showLogo={false} 
        />
      </LinearGradient>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        
        {/* Cancelled Banner */}
        {isCancelled && (
          <View style={styles.cancelledBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={styles.cancelledIconBox}>
                <XCircle size={22} color="#EF4444" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cancelledTitle}>Order Cancelled</Text>
                <Text style={styles.cancelledSub}>
                  {isRefunded 
                    ? `₹${priceNum} has been refunded to your Kwickly Wallet.` 
                    : 'This order was cancelled and items have been released.'}
                </Text>
              </View>
            </View>
            {isRefunded && (
              <TouchableOpacity 
                style={styles.walletShortcutBtn}
                onPress={() => navigation.navigate('Wallet')}
                activeOpacity={0.8}
              >
                <Wallet size={14} color="#059669" />
                <Text style={styles.walletShortcutText}>View Wallet Balance</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* UPI Verification Pending Notice */}
        {isUpiVerification && (
          <View style={styles.upiPendingBanner}>
            <Clock size={20} color="#D97706" style={{ marginTop: 2 }} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.upiPendingTitle}>Payment Under Shop Verification</Text>
              <Text style={styles.upiPendingText}>
                UTR: <Text style={{ fontWeight: '900', color: '#B45309' }}>{order.payment?.utrNumber}</Text>
              </Text>
              <Text style={styles.upiPendingSub}>
                The shop owner will verify the bank credit and prepare your delivery shortly.
              </Text>
            </View>
          </View>
        )}

        {/* Status Card */}
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={[styles.iconBox, { backgroundColor: isCancelled ? '#ef444418' : (isActive ? '#6C47FF18' : '#10b98118') }]}>
              <IsoIcon name={isCancelled ? 'cancelled' : o.icon} size={34} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{o.shop}</Text>
              <Text style={styles.cardSub}>
                {order.createdAt ? new Date(order.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Today'}
              </Text>
            </View>
            <View style={[styles.statusPill, { backgroundColor: isCancelled ? '#ef444418' : (isActive ? '#6C47FF18' : '#10b98118') }]}>
              <Text style={[styles.statusText, { color: isCancelled ? '#ef4444' : (isActive ? '#6C47FF' : '#10b981') }]}>
                {formatStatus(o.s)}
              </Text>
            </View>
          </View>
          
          {/* Order Tracking Timeline (Hide if cancelled) */}
          {!isCancelled && (
            <View style={styles.timelineBox}>
              <Text style={styles.sectionHeader}>Order Tracking</Text>
              <View style={{ marginTop: 16 }}>
                {[
                  { key: 'NEW', label: 'Order Placed', icon: 'doc', sub: 'Waiting for shop to accept' },
                  { key: 'CONFIRMED', label: 'Order Confirmed', icon: 'success', sub: 'Shop confirmed your order' },
                  { key: 'PACKING', label: 'Processing & Packing', icon: 'parcel', sub: 'Shop is preparing your items' },
                  { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', icon: 'truck', sub: 'Delivery partner on the way' },
                  { key: 'DELIVERED', label: 'Delivered', icon: 'home', sub: 'Order completed' }
                ].map((step, idx, arr) => {
                  const statusOrder = ['NEW', 'CONFIRMED', 'PACKING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
                  const currentIndex = statusOrder.indexOf(o.s);
                  const stepIndex = statusOrder.indexOf(step.key);
                  
                  const isCompleted = stepIndex < currentIndex;
                  const isCurrent = stepIndex === currentIndex;

                  let iconColor = isCompleted ? '#10b981' : isCurrent ? '#6C47FF' : theme.colors.border;
                  let textColor = (isCompleted || isCurrent) ? theme.colors.text : theme.colors.textDim;

                  return (
                    <View key={step.key} style={{ flexDirection: 'row', marginBottom: idx === arr.length - 1 ? 0 : 20 }}>
                      <View style={{ alignItems: 'center', marginRight: 12 }}>
                        <View style={[styles.timelineDot, { backgroundColor: isCompleted || isCurrent ? iconColor + '20' : theme.colors.background, borderColor: iconColor, borderWidth: 2 }]}>
                          {isCompleted ? <Check size={14} color="#10b981" strokeWidth={3} /> : <IsoIcon name={step.icon} size={18} style={isCurrent ? null : { opacity: 0.45 }} />}
                        </View>
                        {idx !== arr.length - 1 && (
                          <View style={[styles.timelineLine, { backgroundColor: isCompleted ? '#10b981' : theme.colors.border }]} />
                        )}
                      </View>
                      <View style={{ flex: 1, paddingTop: 2 }}>
                        <Text style={{ fontSize: 15, fontWeight: isCurrent ? '800' : '600', color: textColor }}>{step.label}</Text>
                        <Text style={{ fontSize: 13, color: theme.colors.textDim, marginTop: 2 }}>{step.sub}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          )}
        </View>

        {!isCancelled && (
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={styles.sectionHeader}>Live Order Tracking</Text>
              <View style={[styles.statusPill, { backgroundColor: isDelivered ? '#10b98118' : '#6C47FF18' }]}>
                <Text style={[styles.statusText, { color: isDelivered ? '#10b981' : '#6C47FF' }]}>{formatStatus(o.s)}</Text>
              </View>
            </View>

            <View style={{ height: 210, borderRadius: 16, overflow: 'hidden', marginTop: 12, backgroundColor: '#e2e8f0' }}>
              <MapWebView
                key={`${mapMode}_${mapLat.toFixed(4)}_${mapLng.toFixed(4)}_${shopLat.toFixed(4)}_${shopLng.toFixed(4)}`}
                html={mapHTML}
                dark={isDarkMode}
              />
            </View>

            <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: isDarkMode ? 'rgba(255,255,255,0.05)' : '#f8fafc', padding: 12, borderRadius: 12 }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: (isDelivered ? '#10b981' : '#6C47FF') + '20', justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                <IsoIcon name={trackingIcon} size={28} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: theme.colors.text }}>{trackingTitle}</Text>
                <Text style={{ fontSize: 12, color: theme.colors.textDim, marginTop: 1 }}>{trackingSub}</Text>
              </View>
              {trackingEta ? (
              <View style={{ backgroundColor: theme.colors.primary + '18', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.primary }}>{trackingEta}</Text>
              </View>
              ) : null}
            </View>
          </View>
        )}

        {/* Delivery Address */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>Delivery Address</Text>
          <View style={[styles.row, { marginTop: 10, alignItems: 'flex-start' }]}>
            <IsoIcon name="home" size={34} style={{ marginRight: 10 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.addressTitle}>Saved Address</Text>
              <Text style={styles.addressText}>{order.deliveryAddress || 'Address not provided'}</Text>
            </View>
          </View>
        </View>

        {/* The OTP is the handover proof: show it only once the order is on its way */}
        {isOutForDelivery && order.deliveryOtp && (
          <View style={styles.card}>
            <Text style={styles.sectionHeader}>Delivery OTP</Text>
            <Text raw style={{ fontSize: 32, fontWeight: '900', color: theme.colors.primary, letterSpacing: 10, textAlign: 'center', marginTop: 16 }}>
              {order.deliveryOtp}
            </Text>
            <Text style={{ textAlign: 'center', color: theme.colors.textDim, marginTop: 8 }}>
              Share this OTP with the delivery partner upon arrival
            </Text>
            <TouchableOpacity style={styles.renewOtpBtn} onPress={renewOtp} disabled={renewingOtp}>
              {renewingOtp
                ? <ActivityIndicator size="small" color={theme.colors.primary} />
                : <Text style={[styles.renewOtpText, { color: theme.colors.primary }]}>OTP not working? Get a new one</Text>}
            </TouchableOpacity>
          </View>
        )}

        {/* Items & Bill Details */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>Bill Details</Text>
          <View style={{ marginTop: 12 }}>
            {items.map((item, idx) => (
              <View key={idx} style={styles.itemRow}>
                <View style={styles.qtyBox}>
                  <Text style={styles.qtyText}>{item.qty}x</Text>
                </View>
                <Text style={styles.itemName} numberOfLines={2}>{item.name}</Text>
                <Text style={styles.itemPrice}>₹{item.price * item.qty}</Text>
              </View>
            ))}
            
            <View style={styles.separator} />
            
            <View style={styles.invoiceRow}>
              <Text style={styles.invoiceText}>Item Total</Text>
              <Text style={styles.invoiceText}>₹{subtotal}</Text>
            </View>
            <View style={styles.invoiceRow}>
              <Text style={styles.invoiceText}>Delivery Fee</Text>
              <Text style={styles.invoiceText}>{deliveryFee === 0 ? 'FREE' : `₹${deliveryFee}`}</Text>
            </View>
            {(order.discount > 0 || order.promoDiscount > 0) && (
              <View style={styles.invoiceRow}>
                <Text style={[styles.invoiceText, { color: '#10b981' }]}>Discount Applied</Text>
                <Text style={[styles.invoiceText, { color: '#10b981' }]}>-₹{order.discount || order.promoDiscount}</Text>
              </View>
            )}
            {platformFee > 0 && (
              <View style={styles.invoiceRow}>
                <Text style={styles.invoiceMuted}>Platform Fee</Text>
                <Text style={styles.invoiceMuted}>₹{platformFee.toFixed(2)}</Text>
              </View>
            )}
            {gstAmount > 0 && (
              <View style={styles.invoiceRow}>
                <Text style={styles.invoiceMuted}>GST on Fee (18%)</Text>
                <Text style={styles.invoiceMuted}>₹{gstAmount.toFixed(2)}</Text>
              </View>
            )}
            
            <View style={styles.separator} />
            
            <View style={styles.invoiceRow}>
              <Text style={styles.totalText}>Grand Total</Text>
              <Text style={styles.totalPrice}>₹{priceNum}</Text>
            </View>

            <View style={[styles.invoiceRow, { marginTop: 4 }]}>
              <Text style={styles.paymentMethodLabel}>Payment Method</Text>
              <Text style={[styles.paymentMethodVal, { color: isWalletPaid ? '#10B981' : '#6C47FF' }]}>
                {order.payment?.method === 'WALLET' ? 'Kwickly Wallet' : (order.payment?.method === 'CASH' || order.payment?.method === 'COD') ? 'Cash on Delivery' : 'Direct UPI'}
              </Text>
            </View>
          </View>
        </View>

        {/* Actions */}
        {isActive && (
          <TouchableOpacity style={styles.primaryBtn} onPress={() => setShowMap(true)}>
            <Text style={styles.primaryBtnText}>Live Map Tracking</Text>
          </TouchableOpacity>
        )}

        {/* Cancel Order Action */}
        {canCancel && (
          <TouchableOpacity 
            style={[styles.cancelBtn, cancelling && { opacity: 0.6 }]} 
            onPress={handleCancelOrder}
            disabled={cancelling}
            activeOpacity={0.8}
          >
            {cancelling ? (
              <ActivityIndicator size="small" color="#EF4444" />
            ) : (
              <>
                <XCircle size={18} color="#EF4444" />
                <Text style={styles.cancelBtnText}>Cancel Order & Refund</Text>
              </>
            )}
          </TouchableOpacity>
        )}

        {isCancelled && (
          <TouchableOpacity 
            style={styles.primaryBtn} 
            onPress={() => navigation.navigate('Shop', { screen: 'ShopMain' })}
            activeOpacity={0.85}
          >
            <Text style={styles.primaryBtnText}>Browse Shops Again</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity 
          style={styles.secondaryBtn} 
          onPress={() => {
            // Built from the order already fetched through the authenticated API
            // (opening the invoice URL in a browser carries no auth token).
            const money = (n) => `₹${Number(n || 0).toFixed(2)}`;
            const discount = Number(order.discount || order.promoDiscount || 0);
            const lines = [
              `Kwickly Invoice — Order ${o.id}`,
              `${o.shop}`,
              new Date(order.createdAt).toLocaleString('en-IN'),
              '',
              ...items.map(i => `${i.name} × ${i.qty}  ${money(i.price * i.qty)}`),
              '',
              `Item Total: ${money(subtotal)}`,
              ...(discount > 0 ? [`Discount${order.promoCode ? ` (${order.promoCode})` : ''}: -${money(discount)}`] : []),
              `Delivery Fee: ${money(deliveryFee)}`,
              `Platform Fee: ${money(platformFee)}`,
              `GST on Fee (18%): ${money(gstAmount)}`,
              `Grand Total: ${money(priceNum)}`,
              `Payment: ${order.payment?.method || 'WALLET'} (${order.payment?.status || 'PENDING'})`,
            ];
            Share.share({ title: tr(`Invoice ${o.id}`), message: trLines(lines.join('\n')) }).catch(() => {
              Alert.alert('Error', 'Unable to share invoice.');
            });
          }}
        >
          <Text style={styles.secondaryBtnText}>Download Invoice</Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>

      <Modal visible={showMap} animationType="slide" onRequestClose={() => setShowMap(false)}>
        <View style={[styles.mapScreen, { paddingTop: getSafeTopInset(insets, 0), paddingBottom: getSafeBottomInset(insets) }]}>
          <View style={styles.mapHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.mapTitle} numberOfLines={1}>{trackingTitle}</Text>
              <Text style={styles.mapSub} numberOfLines={2}>{trackingSub}</Text>
            </View>
            <TouchableOpacity style={styles.mapClose} onPress={() => setShowMap(false)} accessibilityRole="button" accessibilityLabel={tr('Close')}>
              <X size={22} color={theme.colors.text} />
            </TouchableOpacity>
          </View>
          <MapWebView html={mapHTML} dark={isDarkMode} />
        </View>
      </Modal>
    </View>
  );
};

const createStyles = (theme, isDarkMode) => StyleSheet.create({
  mapScreen: { flex: 1, backgroundColor: theme.colors.background },
  mapHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  mapTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.text },
  mapSub: { fontSize: 13, color: theme.colors.textDim, marginTop: 2 },
  mapClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  renewOtpBtn: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, marginTop: 4 },
  renewOtpText: { fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' },
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  cancelledBanner: {
    backgroundColor: isDarkMode ? 'rgba(239,68,68,0.12)' : '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#EF444440',
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
  },
  cancelledIconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#EF444420',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelledTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#EF4444',
  },
  cancelledSub: {
    fontSize: 12.5,
    color: isDarkMode ? '#FCA5A5' : '#991B1B',
    marginTop: 2,
    lineHeight: 16,
  },
  walletShortcutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#10B98118',
    borderWidth: 1,
    borderColor: '#10B98140',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    marginTop: 12,
  },
  walletShortcutText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#059669',
  },
  upiPendingBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: isDarkMode ? 'rgba(245,158,11,0.12)' : '#FFFBEB',
    borderWidth: 1.5,
    borderColor: '#F59E0B40',
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
  },
  upiPendingTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: isDarkMode ? '#FDE68A' : '#B45309',
  },
  upiPendingText: {
    fontSize: 12.5,
    color: theme.colors.text,
    marginTop: 2,
  },
  upiPendingSub: {
    fontSize: 11.5,
    color: theme.colors.textDim,
    marginTop: 2,
    lineHeight: 15,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
    marginBottom: 4,
  },
  cardSub: {
    fontSize: 12,
    color: theme.colors.textDim,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '800',
  },
  sectionHeader: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.text,
  },
  addressTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 2,
  },
  addressText: {
    fontSize: 13,
    color: theme.colors.textDim,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  qtyBox: {
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: 10,
  },
  qtyText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textDim,
  },
  itemName: {
    flex: 1,
    fontSize: 13,
    color: theme.colors.text,
    fontWeight: '600',
  },
  itemPrice: {
    fontSize: 13,
    color: theme.colors.text,
    fontWeight: '700',
  },
  invoiceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  invoiceText: {
    color: theme.colors.text,
    fontSize: 13,
  },
  invoiceMuted: {
    color: theme.colors.textDim,
    fontSize: 12,
  },
  paymentMethodLabel: {
    fontSize: 12,
    color: theme.colors.textDim,
    fontWeight: '600',
  },
  paymentMethodVal: {
    fontSize: 12,
    fontWeight: '800',
  },
  separator: {
    height: 1,
    backgroundColor: theme.colors.border,
    marginVertical: 10,
  },
  totalText: {
    color: theme.colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  totalPrice: {
    color: theme.colors.text,
    fontSize: 18,
    fontWeight: '900',
  },
  primaryBtn: {
    backgroundColor: theme.colors.primary,
    paddingVertical: 15,
    borderRadius: 16,
    alignItems: 'center',
    marginBottom: 10,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
  },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: isDarkMode ? 'rgba(239,68,68,0.12)' : '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#EF444450',
    paddingVertical: 14,
    borderRadius: 16,
    marginBottom: 10,
  },
  cancelBtnText: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '800',
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    marginBottom: 10,
  },
  secondaryBtnText: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  timelineBox: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  timelineDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  timelineLine: {
    width: 2,
    height: 36,
    position: 'absolute',
    top: 28,
    zIndex: 1,
  }
});

export default ShopOrderDetailsScreen;

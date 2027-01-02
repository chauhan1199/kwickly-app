import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, StyleSheet, ScrollView,
  StatusBar, 
  TouchableWithoutFeedback, KeyboardAvoidingView, Platform, FlatList, ActivityIndicator, Linking, AppState, PermissionsAndroid
} from 'react-native';
import Modal from '../../components/ui/Modal';
import { Text } from '../../components/ui/Text';
import { formatDate } from '../../utils/helpers';
import CountUp from '../../components/ui/CountUp';
import { Stagger } from '../../components/ui/Reveal';
import IsoIcon from '../../components/iso/IsoIcon';
import IsoScene from '../../components/iso/IsoScene';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { TextInput } from '../../components/ui/TextField';
import Clipboard from '@react-native-clipboard/clipboard';
import { useTheme } from '../../context/ThemeContext';
import { Wallet, ArrowDown, ArrowUp, Plus, TrendingUp, Copy, CheckCircle2, Building2, ShieldCheck, X, Check, ExternalLink, ArrowRight, Shield, Zap, ChevronDown, ChevronUp, RefreshCw, Share2, FileText } from 'lucide-react-native';
import LinearGradient from 'react-native-linear-gradient';
import AppBar from '../../components/AppBar';
import CustomAlert from '../../components/ui/CustomAlert';
import ShowMore from '../../components/ui/ShowMore';
import { mergePages } from '../../utils/mergePages';
import { GooglePayIcon, PhonePeIcon, PaytmIcon, CredIcon, BhimIcon } from '../../components/ui/UpiBrandIcons';
import { shareOfficialReceipt, printReceiptPdf, paymentModeFor } from '../../utils/receiptGenerator';
import { KwicklyIcon } from '../../components/ui/KwicklyBrand';

import { SearchBar } from '../../components/ui/SearchBar';
import { useFocusEffect } from '@react-navigation/native';
import { walletService } from '../../services/walletService';
import { useAuth } from '../../context/AuthContext';
import { nativeUpiService } from '../../services/nativeUpiService';
import UpiPaymentWaitingModal from '../../components/UpiPaymentWaitingModal';
import useSocket from '../../hooks/useSocket';

const QUICK_AMOUNTS = ['100', '200', '500', '1000'];

const CustomerWalletScreen = ({ navigation }) => {
  const { theme, isDarkMode } = useTheme();
  const { user, fetchUser } = useAuth();
  const styles = createStyles(theme, isDarkMode);

  const [loading, setLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [balance, setBalance] = useState(user?.wallet?.balance || 0);
  const [summary, setSummary] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [totalTxns, setTotalTxns] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const pagesRef = useRef(1);
  const [searchQuery, setSearchQuery] = useState('');
  
  const [addMoneyModal, setAddMoneyModal] = useState(false);
  const [upiCheckoutModal, setUpiCheckoutModal] = useState(false);
  const [waitingModalVisible, setWaitingModalVisible] = useState(false);
  const [waitingStep, setWaitingStep] = useState('CONFIRM_PAID');
  const [unfinishedTopup, setUnfinishedTopup] = useState(null);
  const [waitingPurpose, setWaitingPurpose] = useState('wallet_topup');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [upiOrderData, setUpiOrderData] = useState(null);
  const [selectedUpiApp, setSelectedUpiApp] = useState('generic');
  const [upiTxnId, setUpiTxnId] = useState('');
  const [txnModal, setTxnModal] = useState(false);
  const [selectedTxn, setSelectedTxn] = useState(null);
  const [topupAmount, setTopupAmount] = useState('');



  // Custom Themed Alert
  const [alertConfig, setAlertConfig] = useState({
    visible: false,
    title: '',
    message: '',
    type: 'success',
    confirmText: 'OK',
    cancelText: 'Cancel',
    showCancel: false,
    onConfirm: () => {},
    onCancel: () => {},
  });

  const showAlert = ({
    title,
    message,
    type = 'success',
    confirmText = 'OK',
    cancelText = 'Cancel',
    showCancel = false,
    onConfirm,
    onCancel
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

  const waitingModalVisibleRef = useRef(waitingModalVisible);
  const upiOrderDataRef = useRef(upiOrderData);

  useEffect(() => {
    waitingModalVisibleRef.current = waitingModalVisible;
  }, [waitingModalVisible]);

  useEffect(() => {
    upiOrderDataRef.current = upiOrderData;
  }, [upiOrderData]);

  // Live refresh when a top-up is credited / approved / rejected (fetchWallet is defined below; events arrive after render)
  useSocket({
    role: 'CUSTOMER',
    userId: user?._id || user?.id,
    onEvent: (event) => {
      if (['WALLET_UPDATE', 'WALLET_TOPUP_APPROVED', 'WALLET_CREDITED', 'WALLET_DEBITED', 'WALLET_UPDATED'].includes(event)) {
        fetchWallet();
      }
    }
  });

  const fetchWallet = useCallback(async (isManual = false) => {
    try {
      if (isManual) setLoading(true);
      const res = await walletService.getWallet();
      if (res?.data?.status === 'success') {
        const wallet = res.data.data;
        setBalance(wallet?.balance ?? user?.wallet?.balance ?? 0);
        const latest = Array.isArray(wallet?.transactions) ? wallet.transactions : [];
        setTransactions(prev => mergePages(prev, latest));
        setTotalTxns(wallet?.total ?? latest.length);
        setSummary(wallet?.summary || null);
        setUnfinishedTopup(wallet?.unfinishedTopup || null);
      }
    } catch (e) {
      console.warn('[Wallet] fetch error:', e?.message);
      if (user?.wallet?.balance !== undefined) {
        setBalance(user.wallet.balance);
      }
    } finally {
      setLoading(false);
    }
  }, [user?.wallet?.balance]);

  useFocusEffect(
    useCallback(() => {
      fetchWallet(false);
      if (fetchUser) fetchUser();
    }, [fetchWallet, fetchUser])
  );

  const loadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await walletService.getTransactions(pagesRef.current + 1);
      pagesRef.current += 1;
      const older = res?.data?.data?.txns;
      if (Array.isArray(older)) setTransactions(prev => mergePages(prev, older));
      // An empty page is the end, whatever the count says
      setTotalTxns(older?.length ? res.data.data.total : 0);
    } catch (e) {
      showAlert({ type: 'danger', title: 'Could not load', message: 'Please check your connection and try again.' });
    } finally {
      setLoadingMore(false);
    }
  };

  const isCredit = (t) => ['JOB_CREDIT', 'ORDER_CREDIT', 'REFUND', 'REFERRAL_BONUS', 'TOPUP', 'TRANSFER_RECEIVED'].includes(t.type)
    || (t.type === 'ADJUSTMENT' && !/debit|deduct/i.test(t.description || ''));
  const formatInr = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Pending or failed entries never moved money, so they stay out of the totals
  const settledTxns = transactions.filter(t => !t.status || t.status === 'COMPLETED');
  // Server sends all-time totals; summing the loaded page is only a fallback for older backends
  const totalCredits = summary ? summary.totalCredits : settledTxns.filter(isCredit).reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const totalDebits = summary ? summary.totalDebits : settledTxns.filter(t => !isCredit(t)).reduce((sum, t) => sum + (Number(t.amount) || 0), 0);



  const handleInitiateTopup = async () => {
    const amount = Number(topupAmount);
    if (!amount || isNaN(amount) || amount < 100) {
      return showAlert({
        title: 'Invalid Amount',
        message: 'Minimum top-up amount is ₹100.',
        type: 'warning',
        confirmText: 'OK'
      });
    }

    setIsProcessing(true);
    try {
      const payRes = await walletService.createPaymentOrder({
        amount,
        purpose: 'wallet_topup',
        paymentMethod: 'UPI'
      });

      const payData = payRes?.data?.data || {};
      const platformUpi = (payData.upiVpa || '').trim();
      const platformPayee = (payData.payeeName || 'Kwickly Admin').trim().replace(/\s+/g, ' ');
      const orderId = payData.razorpayOrderId || payData.upiOrderId || `upi_${Date.now()}`;
      const amtStr = Number(amount).toFixed(2);
      const shortTr = `KWIK${Date.now().toString().slice(-6)}${Math.random().toString(36).slice(-4)}`.replace(/[^a-zA-Z0-9]/g, '').substring(0, 30);

      if (!platformUpi) {
        throw new Error('Admin UPI ID is currently not configured. Please contact support.');
      }

      const orderPayload = {
        razorpayOrderId: orderId,
        upiOrderId: orderId,
        upiVpa: platformUpi,
        payeeName: platformPayee,
        bankDetails: payData.bankDetails || {},
        upiIntentUri: payData.upiIntentUri || `upi://pay?pa=${platformUpi}&pn=${encodeURIComponent(platformPayee)}&am=${amtStr}&cu=INR&tn=${encodeURIComponent('Kwickly Topup')}&tr=${shortTr}`,
        amount
      };

      setUpiOrderData(orderPayload);
      setSelectedUpiApp('generic');
      setUpiTxnId('');
      setAddMoneyModal(false);
      setUpiCheckoutModal(true);
    } catch (error) {
      const errMsg = error?.response?.data?.message || error?.message || 'Failed to initialize payment. Please try again.';
      showAlert({
        title: 'Topup Unavailable',
        message: errMsg,
        type: 'error',
        confirmText: 'OK'
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleOpenUpiApp = async (appKey = 'generic') => {
    if (!upiOrderData) return;
    setSelectedUpiApp(appKey);

    // Close app selection sheet
    setUpiCheckoutModal(false);

    try {
      const result = await nativeUpiService.startUpiPayment({
        vpa: upiOrderData.upiVpa,
        name: upiOrderData.payeeName || 'Kwickly Admin',
        amount: upiOrderData.amount,
        txnRef: upiOrderData.razorpayOrderId,
        note: `Kwickly Topup ${upiOrderData.amount}`,
        appKey,
      });

      console.log('[UPI] Native module result:', JSON.stringify(result));

      // 1. If the UPI app returned a real 12-digit bank RRN / UTR
      const utr = (result?.approvalRefNo || '').trim();
      if (utr && /^\d{12}$/.test(utr)) {
        try {
          const verifyData = await handleManualUtrVerification(utr, {
            isIntentVerified: true,
            intentStatus: result?.status || 'SUCCESS',
            responseCode: result?.responseCode || '00',
            rawResponse: result?.rawResponse || '',
            txnId: result?.txnId || ''
          });
          if (verifyData?.verified === true || verifyData?.status === 'COMPLETED') {
            await handlePaymentSuccess();
            showAlert({
              title: 'Payment Successful!',
              message: `₹${upiOrderData.amount} has been added to your wallet. UTR: ${utr}`,
              type: 'success',
              confirmText: 'Great!'
            });
            return;
          } else {
            setWaitingModalVisible(false);
            setUpiCheckoutModal(false);
            showAlert({
              title: 'Verification In Progress',
              message: `UTR ${utr} submitted. Your wallet will update once confirmed by the bank.`,
              type: 'info',
              confirmText: 'OK'
            });
            return;
          }
        } catch (verifyErr) {
          console.warn('[UPI] Auto-verify with UTR failed:', verifyErr?.message);
        }
      }

      // 2. User returned from UPI app without intent UTR:
      // Open confirmation modal ("Did you complete the payment?"):
      // - "✕ No, I Cancelled / Didn't Pay": Asks if the bank cut the money, then cancels the order
      // - "✓ Yes, I Completed Payment": Allows entering / pasting the fresh 12-digit UTR
      setWaitingStep('CONFIRM_PAID');
      setWaitingPurpose('wallet_topup');
      setWaitingModalVisible(true);
    } catch (err) {
      console.warn('[UPI] App launch notice:', err?.message);
      setWaitingModalVisible(false);
      if (!err?.message?.toLowerCase().includes('cancel') && !err?.message?.toLowerCase().includes('dismiss')) {
        showAlert({
          title: 'UPI Notice',
          message: err?.message || 'Could not launch UPI application',
          type: 'warning',
          confirmText: 'OK'
        });
      }
    }
  };

  const handleCopyUpiId = () => {
    if (upiOrderData?.upiVpa) {
      Clipboard.setString(upiOrderData.upiVpa);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2500);
    }
  };

  const handleManualUtrVerification = async (utr, extraMeta = {}) => {
    if (!upiOrderData) return;
    const cleanUtr = (utr || '').toString().trim();
    if (!cleanUtr || !/^\d{12}$/.test(cleanUtr)) {
      throw new Error('Please enter a valid 12-digit UPI Reference (UTR) Number.');
    }
    const res = await walletService.verifyPayment({
      razorpayOrderId: upiOrderData.razorpayOrderId,
      upiTransactionId: cleanUtr,
      utrNumber: cleanUtr,
      purpose: 'wallet_topup',
      amount: upiOrderData.amount,
      rawMessage: extraMeta?.rawMessage || undefined,
      smsText: extraMeta?.rawMessage || undefined,
      detectedAmount: extraMeta?.detectedAmount || undefined,
      isIntentVerified: Boolean(extraMeta?.isIntentVerified),
      intentStatus: extraMeta?.intentStatus || undefined,
      responseCode: extraMeta?.responseCode || undefined,
      rawResponse: extraMeta?.rawResponse || undefined,
      txnId: extraMeta?.txnId || undefined
    });
    const data = res?.data?.data;
    return data?.status === 'PAID' ? { ...data, verified: true } : data;
  };

  const handlePaymentSuccess = async () => {
    setWaitingModalVisible(false);
    setUpiCheckoutModal(false);
    setTopupAmount('');
    setUpiTxnId('');
    try {
      if (fetchUser) await fetchUser();
    } catch (e) {}
    try {
      await fetchWallet(true);
    } catch (e) {}
  };


  // Back to an earlier payment: one left unfinished, or one marked cancelled that was paid after all
  const resumeTopup = (orderId, amount, step, purpose = 'wallet_topup') => {
    setTxnModal(false);
    setWaitingPurpose(purpose);
    setUpiOrderData({ razorpayOrderId: orderId, upiOrderId: orderId, amount });
    setWaitingStep(step);
    setWaitingModalVisible(true);
  };
  const canStillClaim = (t) => ['TOPUP', 'ORDER_PAYMENT'].includes(t.type) && t.status === 'FAILED' && !t.razorpayPaymentId
    && String(t.refId || '').startsWith('upi_ord_') && Date.now() - new Date(t.createdAt).getTime() < 7 * 24 * 60 * 60 * 1000;

  const openTxn = (t) => { setSelectedTxn(t); setTxnModal(true); };

  const handleDownloadReceipt = async (txn) => {
    if (!txn) return;
    try {
      const res = await shareOfficialReceipt(txn);
      if (res?.action === 'COPIED') {
        showAlert({
          title: 'Receipt Copied',
          message: 'Official receipt details have been copied to your clipboard.',
          type: 'success',
          confirmText: 'OK'
        });
      }
    } catch (err) {
      showAlert({
        title: 'Receipt Export',
        message: 'Could not export receipt at this time.',
        type: 'error',
        confirmText: 'OK'
      });
    }
  };

  const handlePrintReceipt = async (txn) => {
    if (!txn) return;
    try {
      await printReceiptPdf(txn);
    } catch (err) {
      showAlert({
        title: 'Print PDF',
        message: 'Could not open PDF printing service.',
        type: 'error',
        confirmText: 'OK'
      });
    }
  };

  const renderTxn = ({ item }) => {
    const isFailedOrCancelled = item.status === 'FAILED' || item.status === 'CANCELLED';
    const isPending = item.status === 'PENDING';
    const isCred = isCredit(item) && !isFailedOrCancelled;

    return (
      <TouchableOpacity style={styles.txCard} onPress={() => openTxn(item)} activeOpacity={0.8}>
        <View style={[
          styles.txIcon,
          {
            backgroundColor: isFailedOrCancelled ? '#f1f5f9' : (isCred ? '#d1fae5' : '#fee2e2')
          }
        ]}>
          {isFailedOrCancelled ? (
            <X size={18} color="#64748b" />
          ) : isPending ? (
            <RefreshCw size={18} color="#f59e0b" />
          ) : isCred ? (
            <ArrowDown size={18} color="#059669" />
          ) : (
            <ArrowUp size={18} color="#dc2626" />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.txTitle}>{item.description}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <Text style={styles.txDesc}>{formatDate(item.createdAt || item.txnDate)}</Text>
            {isFailedOrCancelled && (
              <View style={{ backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.16)' : '#fef2f2', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: isDarkMode ? 'rgba(239, 68, 68, 0.35)' : '#fecaca' }}>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#dc2626' }}>CANCELLED</Text>
              </View>
            )}
            {isPending && (
              <View style={{ backgroundColor: isDarkMode ? 'rgba(245, 158, 11, 0.16)' : '#fffbeb', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: isDarkMode ? 'rgba(245, 158, 11, 0.35)' : '#fde68a' }}>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#d97706' }}>PENDING</Text>
              </View>
            )}
            {item.status === 'COMPLETED' && (
              <View style={{ backgroundColor: isDarkMode ? 'rgba(16, 185, 129, 0.16)' : '#ecfdf5', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: isDarkMode ? 'rgba(16, 185, 129, 0.35)' : '#a7f3d0' }}>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#059669' }}>SUCCESS</Text>
              </View>
            )}
          </View>
        </View>
        <Text style={[
          styles.txAmount,
          {
            color: isFailedOrCancelled ? '#94a3b8' : (isCred ? '#059669' : '#dc2626'),
            textDecorationLine: isFailedOrCancelled ? 'line-through' : 'none'
          }
        ]}>
          {isFailedOrCancelled ? '' : (isCred ? '+' : '-')}₹{item.amount}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent={true} />
      
      {/* Unified App Bar inside a purple gradient */}
      <LinearGradient
        colors={['#6C47FF', '#8B6FFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ paddingBottom: 30, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden', position: 'relative' }}
      >
        {/* Dynamic background shapes */}
        <View pointerEvents="none" style={{ position: 'absolute', top: -50, right: -30, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.08)' }} />
        <View pointerEvents="none" style={{ position: 'absolute', bottom: -60, left: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.05)' }} />

        <AppBar 
          title="My Wallet" 
          subtitle="Balance & transaction history" 
          transparent={true} 
          showLogo={false} 
          showBack={false}
          showCart={true}
          showNotifications={true}
        />
      </LinearGradient>

      {/* Sticky Search - overlapping header */}
      <View pointerEvents="box-none" style={{ paddingHorizontal: 16, marginTop: -22, zIndex: 10, marginBottom: 10 }}>
        <SearchBar 
          value={searchQuery}
          onChangeText={setSearchQuery}
          theme={theme}
          placeholder="Search transactions"
        />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scroll, { paddingBottom: 16 }]}>
        <Stagger>

        {/* Clean Balance Card */}
        <View style={styles.balanceCard}>
          <View style={styles.balanceCardInner}>
            <IsoIcon name="wallet" size={46} />
            <Text style={styles.balanceLabel}>Available Balance</Text>
          </View>
          <CountUp style={styles.balanceAmount} value={balance} format={(n) => `₹${formatInr(n)}`} />
          <TouchableOpacity style={styles.addBtn} onPress={() => setAddMoneyModal(true)} activeOpacity={0.85}>
            <Plus size={18} color="#fff" />
            <Text style={styles.addBtnText}>Add Money</Text>
          </TouchableOpacity>
        </View>

        {unfinishedTopup ? (
          <View style={styles.unfinishedCard}>
            <Text style={styles.unfinishedTitle}>{unfinishedTopup.forOrder ? `₹${unfinishedTopup.amount} order payment is not finished` : `₹${unfinishedTopup.amount} top-up is not finished`}</Text>
            <Text style={styles.unfinishedText}>{unfinishedTopup.shopOrderOpen ? 'If money was cut from your bank, enter the UTR number to confirm your order.' : 'If money was cut from your bank, enter the UTR number to get it in your wallet.'}</Text>
            <TouchableOpacity
              style={styles.unfinishedBtn}
              onPress={() => resumeTopup(unfinishedTopup.orderId, unfinishedTopup.amount, 'CONFIRM_PAID', unfinishedTopup.shopOrderOpen ? 'shop_order' : 'wallet_topup')}
              activeOpacity={0.85}
            >
              <Text style={styles.unfinishedBtnText}>Check this payment</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Stats Row */}
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <TrendingUp size={18} color="#059669" />
            <Text style={styles.statNum}>₹{formatInr(totalCredits)}</Text>
            <Text style={styles.statLabel}>Total Credits</Text>
          </View>
          <View style={[styles.statBox, { borderLeftWidth: 1, borderRightWidth: 1, borderColor: theme.colors.border }]}>
            <ArrowUp size={18} color="#dc2626" />
            <Text style={styles.statNum}>₹{formatInr(totalDebits)}</Text>
            <Text style={styles.statLabel}>Total Debits</Text>
          </View>
          <View style={styles.statBox}>
            <Wallet size={18} color={theme.colors.primary} />
            <Text style={styles.statNum}>₹{formatInr(balance)}</Text>
            <Text style={styles.statLabel}>Balance</Text>
          </View>
        </View>

        {/* Transactions */}
        <Text style={styles.sectionTitle}>Transaction History</Text>
        <FlatList
          data={transactions.filter(t => !searchQuery || t.description?.toLowerCase().includes(searchQuery.toLowerCase()) || t.type?.toLowerCase().includes(searchQuery.toLowerCase()))}
          keyExtractor={i => i._id}
          renderItem={renderTxn}
          scrollEnabled={false}
          contentContainerStyle={{ gap: 10 }}
          ListEmptyComponent={(
            <View style={{ alignItems: 'center', paddingBottom: 20 }}>
              <IsoScene name="coins" size={140} pieces="cubes" />
              <Text style={{ textAlign: 'center', color: theme.colors.textMuted }}>No transactions found.</Text>
            </View>
          )}
        />
        {transactions.length < totalTxns ? <ShowMore onPress={loadMore} loading={loadingMore} /> : null}
        </Stagger>
      </ScrollView>

      {/* Add Money Modal */}
      <Modal visible={addMoneyModal} transparent animationType="slide" onRequestClose={() => setAddMoneyModal(false)}>
        <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setAddMoneyModal(false)}>
            <View style={{ flex: 1, justifyContent: 'flex-end' }}>
              <TouchableWithoutFeedback>
                <View style={[styles.sheet, { maxHeight: '90%' }]}>
                  <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
                  <View style={styles.handle} />
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <Text style={styles.sheetTitle}>Add Money</Text>
                    <TouchableOpacity onPress={() => setAddMoneyModal(false)} style={{ padding: 6 }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                      <X size={20} color={theme.colors.textDim} />
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.inputLabel}>Enter Amount (Min ₹100)</Text>
                  <View style={styles.amountInputRow}>
                    <Text style={styles.rupeeSym}>₹</Text>
                    <TextInput
                      style={styles.amountInput}
                      value={topupAmount}
                      onChangeText={setTopupAmount}
                      keyboardType="numeric"
                      placeholder="0"
                    />
                  </View>
                  {topupAmount !== '' && Number(topupAmount) < 100 && (
                    <Text style={{ fontSize: 12, color: '#EF4444', fontWeight: '700', marginTop: -6, marginBottom: 8 }}>
                      Minimum top-up amount is ₹100
                    </Text>
                  )}
                  <View style={styles.quickRow}>
                    {QUICK_AMOUNTS.map(a => (
                      <TouchableOpacity key={a} style={styles.quickBtn} onPress={() => setTopupAmount(String(a))}>
                        <Text style={styles.quickBtnText}>+₹{a}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <TouchableOpacity
                    style={[styles.payBtn, isProcessing && { opacity: 0.7 }]}
                    onPress={handleInitiateTopup}
                    disabled={isProcessing}
                  >
                    {isProcessing ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.payBtnText}>Proceed to Pay</Text>
                    )}
                  </TouchableOpacity>
                  </ScrollView>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>



      {/* ── UPI Checkout Modal ── */}
      <Modal visible={upiCheckoutModal} transparent animationType="slide" onRequestClose={() => !isVerifying && setUpiCheckoutModal(false)}>
        <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
          <View style={[styles.upiSheet, { maxHeight: '90%' }]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
            <View style={styles.handle} />
            
            <View style={styles.upiHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitle}>Pay via UPI / NetBanking</Text>
                <Text style={styles.upiSubtitle}>Top-up Kwickly Wallet with instant credit</Text>
              </View>
              <TouchableOpacity onPress={() => !isVerifying && setUpiCheckoutModal(false)} style={styles.closeBtn}>
                <X size={20} color={theme.colors.textDim} />
              </TouchableOpacity>
            </View>

            {/* Total Amount Pill */}
            <View style={styles.amountPill}>
              <Text style={styles.amountPillLabel}>Amount to Add</Text>
              <Text style={styles.amountPillValue}>₹{upiOrderData?.amount || 0}</Text>
            </View>

            {/* Quick UPI App Grid */}
            <Text style={styles.upiAppsHeading}>Choose UPI App</Text>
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
                    <View style={{ marginBottom: 6 }}>
                      <IconComponent size={38} />
                    </View>
                    <Text style={[styles.upiAppLabel, isSelected && { color: '#6C47FF', fontWeight: '800' }]} numberOfLines={1}>
                      {app.name}
                    </Text>
                    {isSelected && (
                      <View style={styles.appCheckBadge}>
                        <Check size={10} color="#fff" />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Pay via App Button */}
            <TouchableOpacity
              style={styles.confirmPayBtn}
              onPress={() => handleOpenUpiApp(selectedUpiApp || 'generic')}
              activeOpacity={0.85}
            >
              <Zap size={18} color="#fff" style={{ marginRight: 8 }} />
              <Text style={styles.confirmPayBtnText}>
                Pay ₹{upiOrderData?.amount || 0} via {selectedUpiApp === 'gpay' ? 'Google Pay' : selectedUpiApp === 'phonepe' ? 'PhonePe' : selectedUpiApp === 'paytm' ? 'Paytm' : selectedUpiApp === 'cred' ? 'CRED' : selectedUpiApp === 'bhim' ? 'BHIM' : 'any UPI app'}
              </Text>
              <ArrowRight size={18} color="#fff" style={{ marginLeft: 6 }} />
            </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Professional Transaction Receipt Modal */}
      <Modal visible={txnModal} transparent animationType="fade" onRequestClose={() => setTxnModal(false)}>
        <TouchableOpacity style={styles.centerOverlay} activeOpacity={1} onPress={() => setTxnModal(false)}>
          <TouchableWithoutFeedback>
            <View style={[styles.receiptCard, { maxHeight: '90%' }]}>
              <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
              {selectedTxn && (
                <>
                  {/* Top Receipt Header */}
                  <View style={styles.receiptTopHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <KwicklyIcon size={26} />
                      <Text style={{ fontSize: 16, fontWeight: '900', color: theme.colors.text, letterSpacing: -0.3 }}>
                        Kwick<Text style={{ color: '#6C47FF' }}>ly</Text>
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={styles.receiptLogoBadge}>
                        <ShieldCheck size={13} color="#10B981" />
                        <Text style={styles.receiptLogoText}>VERIFIED</Text>
                      </View>
                      <TouchableOpacity onPress={() => setTxnModal(false)} style={styles.receiptCloseBtn}>
                        <X size={16} color={theme.colors.textDim} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Main Amount & Status */}
                  <View style={styles.receiptAmtSection}>
                    <View style={[styles.txIconLarge, { backgroundColor: isCredit(selectedTxn) ? '#d1fae5' : '#fee2e2' }]}>
                      {isCredit(selectedTxn) ? <ArrowDown size={28} color="#059669" /> : <ArrowUp size={28} color="#dc2626" />}
                    </View>
                    <Text style={styles.receiptDescText}>{selectedTxn.description || selectedTxn.type}</Text>
                    <Text style={[styles.receiptAmtValue, { color: isCredit(selectedTxn) ? '#059669' : '#dc2626' }]}>
                      {isCredit(selectedTxn) ? '+' : '-'}₹{selectedTxn.amount}
                    </Text>
                    
                    <View style={[
                      styles.receiptStatusBadge,
                      { backgroundColor: selectedTxn.status === 'PENDING' ? '#FEF3C7' : selectedTxn.status === 'FAILED' ? '#FEE2E2' : '#D1FAE5' }
                    ]}>
                      <Text style={[
                        styles.receiptStatusText,
                        { color: selectedTxn.status === 'PENDING' ? '#D97706' : selectedTxn.status === 'FAILED' ? '#DC2626' : '#059669' }
                      ]}>
                        ● {selectedTxn.status === 'PENDING' ? 'PENDING VERIFICATION' : selectedTxn.status === 'FAILED' ? 'FAILED' : 'COMPLETED'}
                      </Text>
                    </View>
                  </View>

                  {/* Itemized Receipt Details Box */}
                  <View style={styles.receiptDetailsBox}>
                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptKey}>Receipt ID</Text>
                      <Text style={styles.receiptValHighlight}>KWIK-RCPT-{(selectedTxn._id || '').slice(-8).toUpperCase()}</Text>
                    </View>

                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptKey}>Date & Time</Text>
                      <Text style={styles.receiptVal}>
                        {new Date(selectedTxn.createdAt || selectedTxn.txnDate).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short'
                        })}
                      </Text>
                    </View>

                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptKey}>Transaction Type</Text>
                      <Text style={styles.receiptVal}>{selectedTxn.type || 'TOPUP'}</Text>
                    </View>

                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptKey}>Payment Mode</Text>
                      <Text style={styles.receiptVal}>{paymentModeFor(selectedTxn)}</Text>
                    </View>

                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptKey}>Reference / UTR</Text>
                      <Text style={[styles.receiptVal, { color: '#6C47FF', fontWeight: '800' }]}>
                        {selectedTxn.razorpayPaymentId || selectedTxn.gatewayTransactionId || selectedTxn.refId || selectedTxn.utrNumber || 'AUTO_VERIFIED'}
                      </Text>
                    </View>

                    <View style={[styles.receiptRow, styles.receiptTotalRow]}>
                      <Text style={styles.receiptTotalKey}>Balance after</Text>
                      <Text style={styles.receiptTotalVal}>₹{selectedTxn.balance ?? selectedTxn.balanceAfter ?? balance ?? 0}</Text>
                    </View>
                  </View>

                  {canStillClaim(selectedTxn) ? (
                    <View style={styles.unfinishedCard}>
                      <Text style={styles.unfinishedText}>If money was cut from your bank, enter the UTR number to get it in your wallet.</Text>
                      <TouchableOpacity
                        style={styles.unfinishedBtn}
                        onPress={() => resumeTopup(selectedTxn.refId, selectedTxn.amount, 'ENTER_UTR')}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.unfinishedBtnText}>I paid this, enter UTR</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}

                  {/* Actions */}
                  <View style={styles.receiptActionRow}>
                    <TouchableOpacity
                      style={styles.receiptShareBtn}
                      onPress={() => handleDownloadReceipt(selectedTxn)}
                      activeOpacity={0.85}
                    >
                      <Share2 size={16} color="#fff" style={{ marginRight: 8 }} />
                      <Text style={styles.receiptShareBtnText}>Share PDF Receipt</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.receiptPrintBtn}
                      onPress={() => handlePrintReceipt(selectedTxn)}
                      activeOpacity={0.85}
                    >
                      <FileText size={16} color="#6C47FF" style={{ marginRight: 8 }} />
                      <Text style={styles.receiptPrintBtnText}>Save / Print PDF</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
              </ScrollView>
            </View>
          </TouchableWithoutFeedback>
        </TouchableOpacity>
      </Modal>

      {/* Modern Themed Alert Modal */}
      <CustomAlert {...alertConfig} />

      {/* Real-time Bank Confirmation Waiting Modal */}
      {waitingModalVisible && (
        <UpiPaymentWaitingModal
          visible={waitingModalVisible}
          onClose={() => { setWaitingModalVisible(false); fetchWallet(); }}
          initialStep={waitingStep}
          onSuccess={handlePaymentSuccess}
          amount={upiOrderData?.amount || 0}
          orderId={upiOrderData?.razorpayOrderId}
          payeeName={upiOrderData?.payeeName}
          upiVpa={upiOrderData?.upiVpa}
          purpose={waitingPurpose}
          onSubmitManualUtr={handleManualUtrVerification}
        />
      )}
    </View>
  );
};


const createStyles = (theme, isDarkMode) => StyleSheet.create({
  container:      { flex: 1, backgroundColor: theme.colors.background },
  scroll:         { padding: 20 },
  balanceCard:    { backgroundColor: theme.colors.surface, borderRadius: 24, padding: 24, marginBottom: 24, borderWidth: 1, borderColor: theme.colors.border, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 10, elevation: 3 },
  balanceCardInner:{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  balanceLabel:   { fontSize: 16, color: theme.colors.textDim, fontWeight: '700' },
  balanceAmount:  { fontSize: 40, fontWeight: '900', color: theme.colors.text, marginBottom: 20, letterSpacing: -1 },
  addBtn:         { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: theme.colors.primary, paddingHorizontal: 22, paddingVertical: 14, borderRadius: 16 },
  addBtnText:     { fontSize: 15, fontWeight: '800', color: '#fff' },
  unfinishedCard: { backgroundColor: isDarkMode ? 'rgba(245, 158, 11, 0.12)' : '#fffbeb', borderRadius: 16, borderWidth: 1, borderColor: isDarkMode ? 'rgba(245, 158, 11, 0.35)' : '#fde68a', padding: 16, marginBottom: 20 },
  unfinishedTitle:{ fontSize: 15, fontWeight: '800', color: theme.colors.text, marginBottom: 4 },
  unfinishedText: { fontSize: 13, lineHeight: 19, color: theme.colors.textDim },
  unfinishedBtn:  { marginTop: 12, backgroundColor: theme.colors.primary, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  unfinishedBtnText:{ fontSize: 14, fontWeight: '800', color: '#fff' },
  statsRow:       { flexDirection: 'row', backgroundColor: theme.colors.surface, borderRadius: 24, borderWidth: 1, borderColor: theme.colors.border, marginBottom: 32, paddingVertical: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  statBox:        { flex: 1, alignItems: 'center', paddingVertical: 16, gap: 8 },
  statNum:        { fontSize: 17, fontWeight: '900', color: theme.colors.text },
  statLabel:      { fontSize: 12, color: theme.colors.textDim, fontWeight: '600' },
  sectionTitle:   { fontSize: 19, fontWeight: '800', color: theme.colors.text, marginBottom: 16 },
  txCard:         { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: theme.colors.border, gap: 14, marginBottom: 4 },
  txIcon:         { width: 46, height: 46, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  txTitle:        { fontSize: 15, fontWeight: '800', color: theme.colors.text, marginBottom: 4 },
  txDesc:         { fontSize: 13, color: theme.colors.textDim, fontWeight: '500' },
  txAmount:       { fontSize: 16, fontWeight: '900', letterSpacing: -0.5 },
  overlay:        { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet:          { backgroundColor: theme.colors.background, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 24, paddingBottom: Platform.OS === 'ios' ? 40 : 24 },
  handle:         { width: 40, height: 5, backgroundColor: theme.colors.border, borderRadius: 3, alignSelf: 'center', marginBottom: 20 },
  sheetTitle:     { fontSize: 22, fontWeight: '900', color: theme.colors.text, marginBottom: 20 },
  inputLabel:     { fontSize: 13, fontWeight: '600', color: theme.colors.textDim, marginBottom: 8 },
  amountInputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: theme.colors.primary, borderRadius: 16, paddingHorizontal: 16, height: 60, marginBottom: 16 },
  rupeeSym:       { fontSize: 24, fontWeight: '900', color: theme.colors.text, marginRight: 8 },
  amountInput:    { flex: 1, fontSize: 28, fontWeight: '900', color: theme.colors.text },
  quickRow:       { flexDirection: 'row', gap: 10, marginBottom: 24 },
  quickBtn:       { flex: 1, paddingVertical: 10, backgroundColor: theme.colors.surface, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, alignItems: 'center' },
  quickBtnText:   { fontSize: 13, fontWeight: '700', color: theme.colors.text },
  payBtn:         { backgroundColor: theme.colors.primary, paddingVertical: 18, borderRadius: 16, alignItems: 'center' },
  payBtnText:     { fontSize: 16, fontWeight: '800', color: '#fff' },
  upiSheet:       { backgroundColor: theme.colors.surface, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 22, paddingBottom: Platform.OS === 'ios' ? 40 : 26 },
  upiHeaderRow:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  upiSubtitle:    { fontSize: 12.5, color: theme.colors.textDim, marginTop: 2, fontWeight: '500' },
  closeBtn:       { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.colors.background, justifyContent: 'center', alignItems: 'center' },
  amountPill:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#6C47FF12', borderWidth: 1, borderColor: '#6C47FF30', borderRadius: 16, paddingHorizontal: 18, paddingVertical: 12, marginBottom: 16 },
  amountPillLabel:{ fontSize: 14, fontWeight: '700', color: theme.colors.text },
  amountPillValue:{ fontSize: 22, fontWeight: '900', color: '#6C47FF' },
  payeeCard:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: theme.colors.background, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: theme.colors.border, marginBottom: 18 },
  payeeNameLabel: { fontSize: 12, fontWeight: '700', color: theme.colors.textDim, textTransform: 'uppercase', letterSpacing: 0.5 },
  payeeUpiText:   { fontSize: 14.5, fontWeight: '800', color: theme.colors.text, marginTop: 2 },
  copyBtn:        { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#6C47FF18', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  copyBtnText:    { fontSize: 12, fontWeight: '800', color: '#6C47FF' },
  upiAppsHeading: { fontSize: 13, fontWeight: '700', color: theme.colors.textDim, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10 },
  upiAppsGrid:    { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 18 },
  upiAppBtn:      { width: '31%', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 16, backgroundColor: theme.colors.background, borderWidth: 1.5, borderColor: theme.colors.border, position: 'relative' },
  upiAppBtnSelected: { borderColor: '#6C47FF', backgroundColor: '#6C47FF0D' },
  upiAppEmoji:    { fontSize: 20, marginBottom: 4 },
  upiAppLabel:    { fontSize: 11, fontWeight: '700', color: theme.colors.text, textAlign: 'center' },
  appCheckBadge:  { position: 'absolute', top: 5, right: 5, width: 16, height: 16, borderRadius: 8, backgroundColor: '#6C47FF', justifyContent: 'center', alignItems: 'center' },
  
  utrSection:     { marginBottom: 8 },
  utrHeader:      { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  pulseDot:       { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981' },
  utrHeaderTitle: { fontSize: 13.5, fontWeight: '800', color: theme.colors.text },
  utrHeaderSub:   { fontSize: 12, color: theme.colors.textDim, lineHeight: 17, marginBottom: 12 },
  utrInputBox:    { backgroundColor: theme.colors.background, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: '#6C47FF', marginBottom: 16 },
  utrInputLabel:  { fontSize: 11.5, fontWeight: '800', color: '#6C47FF', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 },
  utrInput:       { fontSize: 16, fontWeight: '800', color: theme.colors.text, paddingVertical: 4, letterSpacing: 1 },
  utrHelpText:    { fontSize: 11, color: theme.colors.textDim, marginTop: 6, lineHeight: 15 },
  reopenRow:      { flexDirection: 'row', justifyContent: 'center', marginTop: 12 },
  reopenBtnFull:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 16, backgroundColor: '#6C47FF14', borderRadius: 12 },
  reopenText:     { fontSize: 13, fontWeight: '700', color: '#6C47FF' },

  confirmPayBtn:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#6C47FF', paddingVertical: 16, paddingHorizontal: 16, borderRadius: 16, shadowColor: '#6C47FF', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 5 },
  confirmPayBtnText:{ fontSize: 14.5, fontWeight: '800', color: '#fff', textAlign: 'center' },
  centerOverlay:  { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  
  /* ── Professional Receipt Card Styles ── */
  receiptCard:    { backgroundColor: theme.colors.surface, borderRadius: 28, padding: 22, width: '100%', maxWidth: 400, borderWidth: 1, borderColor: theme.colors.border, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 16, elevation: 8 },
  receiptTopHeader:{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, borderBottomWidth: 1, borderBottomColor: theme.colors.border, paddingBottom: 12 },
  receiptLogoBadge:{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#10B98115', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  receiptLogoText:{ fontSize: 11, fontWeight: '800', color: '#10B981', letterSpacing: 0.5 },
  receiptCloseBtn:{ width: 28, height: 28, borderRadius: 14, backgroundColor: theme.colors.background, justifyContent: 'center', alignItems: 'center' },
  receiptAmtSection:{ alignItems: 'center', marginBottom: 18 },
  txIconLarge:    { width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  receiptDescText:{ fontSize: 14, fontWeight: '700', color: theme.colors.textDim, textAlign: 'center', marginBottom: 4 },
  receiptAmtValue:{ fontSize: 32, fontWeight: '900', letterSpacing: -0.5, marginBottom: 8 },
  receiptStatusBadge:{ paddingHorizontal: 12, paddingVertical: 4, borderRadius: 20 },
  receiptStatusText:{ fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  
  receiptDetailsBox:{ backgroundColor: theme.colors.background, borderRadius: 18, padding: 16, gap: 10, borderWidth: 1, borderColor: theme.colors.border, marginBottom: 18 },
  receiptRow:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  receiptKey:     { fontSize: 12.5, color: theme.colors.textDim, fontWeight: '600' },
  receiptVal:     { fontSize: 12.5, color: theme.colors.text, fontWeight: '700', textAlign: 'right', flexShrink: 1, marginLeft: 10 },
  receiptValHighlight:{ fontSize: 12.5, color: '#6C47FF', fontWeight: '800', letterSpacing: 0.5 },
  receiptTotalRow:{ borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 10, marginTop: 4 },
  receiptTotalKey:{ fontSize: 13, fontWeight: '800', color: theme.colors.text },
  receiptTotalVal:{ fontSize: 15, fontWeight: '900', color: '#10B981' },
  
  receiptActionRow:{ width: '100%', gap: 10 },
  receiptShareBtn:{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#6C47FF', paddingVertical: 14, borderRadius: 16, shadowColor: '#6C47FF', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 4 },
  receiptShareBtnText:{ fontSize: 14, fontWeight: '800', color: '#fff' },
  receiptPrintBtn:{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#6C47FF12', borderWidth: 1, borderColor: '#6C47FF30', paddingVertical: 13, borderRadius: 16 },
  receiptPrintBtnText:{ fontSize: 14, fontWeight: '800', color: '#6C47FF' },
});

export default CustomerWalletScreen;

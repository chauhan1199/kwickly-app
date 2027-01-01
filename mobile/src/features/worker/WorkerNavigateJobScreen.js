import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ScrollView,
  View,
  StyleSheet,
  StatusBar,
  Platform,
  Alert
} from 'react-native';
import { Text } from '../../components/ui/Text';
import { formatMinutes } from '../../utils/helpers';
import { TouchableOpacity } from '../../components/ui/Touchable';
import MapWebView from '../../components/map/MapWebView';
import { buildTrackingMapHtml } from '../../components/map/mapHtml';
import { useTheme } from '../../context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { ChevronLeft, Phone, MessageCircle, Navigation } from 'lucide-react-native';
import { replaceJobSteps } from '../../utils/workerNavigation';
import { jobService } from '../../services/jobService';
import { callNumber, openDirections } from '../../utils/openLink';
import { isForLater, jobTimeText } from '../../utils/jobTime';
import RescheduleCard from '../../components/RescheduleCard';
import { distanceKm, estimateEtaMinutes, formatDistance } from '../../utils/geo';
import { getCurrentPosition, requestLocationPermission, watchCurrentPosition } from '../../utils/currentLocation';
import useSocket, { activeJobTracking } from '../../hooks/useSocket';

const WorkerNavigateJobScreen = ({ route, navigation }) => {
  const { theme, isDarkMode } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const androidHeight = Platform.OS === 'android' ? (StatusBar.currentHeight || 36) : 0;
  const safeTop = Math.max(insets.top, androidHeight, Platform.OS === 'android' ? 36 : 16);
  const styles = createStyles(theme, isDarkMode, safeTop);

  const { jobId, job: initialJob, quoteAmount } = route.params || {};
  const [currentJob, setCurrentJob] = useState(initialJob || null);
  const targetJobId = currentJob?._id || initialJob?._id || jobId;

  // Always the newest job: the time may have been moved since the previous screen loaded it
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!targetJobId) return;
    jobService.getJobById(targetJobId).then(res => {
      if (res.data?.data) setCurrentJob(res.data.data);
    }).catch(() => {}).finally(() => setLoaded(true));
  }, [targetJobId]);

  const job = currentJob || initialJob;
  // Booked for later: opening the screen must not tell the customer "on the way" or share the location
  const isLater = job?.status === 'ALLOCATED' && isForLater(job);
  const [starting, setStarting] = useState(false);
  const startTravel = async () => {
    setStarting(true);
    try {
      await jobService.arriveJob(targetJobId);
      setCurrentJob(prev => ({ ...(prev || job), status: 'ARRIVING' }));
    } catch (err) {
      Alert.alert('Could not start', err?.response?.data?.message || 'Please check your connection and try again.');
    } finally {
      setStarting(false);
    }
  };

  const amount = quoteAmount || job?.payment?.workerPayout || job?.payment?.quotedAmount || 0;
  const commission = 0;
  const earning = amount;

  // No invented fallback: without the job's own pin we show no map and block navigation
  const rawJobLat = Number(job?.location?.coordinates?.[1]);
  const rawJobLng = Number(job?.location?.coordinates?.[0]);
  const hasJobCoords = Number.isFinite(rawJobLat) && Number.isFinite(rawJobLng) && (rawJobLat !== 0 || rawJobLng !== 0);
  const jobLat = hasJobCoords ? rawJobLat : null;
  const jobLng = hasJobCoords ? rawJobLng : null;

  // The worker's own live GPS position (not the profile's saved activeLocation)
  const [myPos, setMyPos] = useState(null); // { lat, lng }
  const hasRawCoords = !!myPos;
  const wLat = myPos?.lat ?? null;
  const wLng = myPos?.lng ?? null;
  const routeKm = hasRawCoords && hasJobCoords ? distanceKm({ lat: wLat, lng: wLng }, { lat: jobLat, lng: jobLng }) : null;
  const eta = estimateEtaMinutes(routeKm);
  const distance = formatDistance(routeKm);

  const { emit } = useSocket({
    role: 'WORKER',
    userId: user?._id || user?.id,
    onEvent: (event, data) => {
      // Cancelled / reassigned while navigating: refresh so the live tracking below stops
      if (event === 'JOB_STATUS_CHANGED' && String(data?.jobId) === String(targetJobId)) {
        if (data.status === 'CANCELLED') {
          replaceJobSteps(navigation, 'WorkerJobCanceled', { cancellationReason: data.reason });
          return;
        }
        jobService.getJobById(targetJobId).then(res => {
          if (res.data?.data) setCurrentJob(res.data.data);
        }).catch(() => {});
      }
    },
  });
  const emitRef = useRef(emit);
  emitRef.current = emit;

  // P0: stream the worker's live location to the customer while en route.
  // Payload matches the backend WORKER_LOCATION_UPDATE handler: { jobId, coords: { lat, lng } }.
  const isEnRoute = job?.status === 'ARRIVING' || (job?.status === 'ALLOCATED' && loaded && !isLater);
  useEffect(() => {
    if (!targetJobId || !isEnRoute) return undefined;
    let stop = null;
    let cancelled = false;
    const onPosition = ({ coordinates: [lng, lat] }) => {
      if (cancelled) return;
      setMyPos({ lat, lng });
      const payload = { jobId: String(targetJobId), coords: { lat, lng } };
      activeJobTracking.lastLocation = payload;
      emitRef.current('WORKER_LOCATION_UPDATE', payload);
    };
    activeJobTracking.active = true;
    requestLocationPermission({ reason: 'Location permission is needed to share your live location with the customer.' })
      .then(() => {
        if (cancelled) return;
        // Quick first fix (GPS, then network), then keep watching
        getCurrentPosition({ precise: false }).then(onPosition).catch(() => {});
        stop = watchCurrentPosition(onPosition, (err) => console.log('[WorkerNavigate] location watch error:', err?.message));
      })
      .catch((err) => { if (!cancelled) Alert.alert('Location needed', err.message); });
    return () => {
      cancelled = true;
      stop?.();
      activeJobTracking.active = false;
      activeJobTracking.lastLocation = null;
    };
  }, [targetJobId, isEnRoute]);

  // Already started (arrival OTP verified): the work screen is the right place
  useEffect(() => {
    if (job?.status === 'IN_PROGRESS') {
      navigation.replace('WorkerActiveJob', { jobId: targetJobId, job, quoteAmount });
    } else if (job?.status === 'CANCELLED') {
      replaceJobSteps(navigation, 'WorkerJobCanceled', { cancellationReason: job.cancelReason });
    }
  }, [job?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // B1/M1 FIX: Transition job to ARRIVING when worker starts navigating to the job
  useEffect(() => {
    if (targetJobId && loaded && job?.status === 'ALLOCATED' && !isLater) {
      jobService.arriveJob(targetJobId).catch((err) => {
        console.log('[WorkerNavigate] arriveJob notice:', err?.response?.data?.message || err.message);
      });
    }
  }, [targetJobId, job?.status, loaded, isLater]);

  // Built once per job pin; the worker pin is moved via window.setWorker so updates don't reload the map
  const mapHTML = useMemo(
    () => (hasJobCoords ? buildTrackingMapHtml({ dest: { lat: jobLat, lng: jobLng }, dark: isDarkMode }) : null),
    [hasJobCoords, jobLat, jobLng, isDarkMode]
  );

  const webViewRef = useRef(null);
  const pushWorkerToMap = useCallback(() => {
    if (!hasRawCoords) return;
    webViewRef.current?.injectJavaScript(`window.setWorker && window.setWorker(${wLat}, ${wLng}); true;`);
  }, [hasRawCoords, wLat, wLng]);
  useEffect(() => { pushWorkerToMap(); }, [pushWorkerToMap]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDarkMode ? "light-content" : "dark-content"} backgroundColor={theme.colors.background} />
      
      <View style={styles.appBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <ChevronLeft size={22} color={theme.colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.appBarTitle}>Navigate to Job</Text>
          <Text style={styles.appBarSub}>{job?.customerId?.name || 'Customer'}</Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        
        {/* Map */}
        <View style={styles.mapContainer}>
          {mapHTML ? (
            <MapWebView
              ref={webViewRef}
              html={mapHTML}
              dark={isDarkMode}
              onLoadEnd={pushWorkerToMap}
            />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={styles.etaText}>Customer location is not available</Text>
            </View>
          )}
          <View style={styles.etaBadge}>
            <Text style={styles.etaText}>{isLater ? jobTimeText(job.preferredDate || job.createdAt, job.timeSlot) : eta ? `${formatMinutes(eta)} · ${distance}` : (hasJobCoords ? 'Getting your location…' : 'Destination unavailable')}</Text>
          </View>
        </View>

        <RescheduleCard job={job} role="WORKER" onChanged={(patch) => setCurrentJob((prev) => ({ ...(prev || job), ...patch }))} />

        {/* Customer Info Box */}
        <View style={styles.customerBox}>
          <View style={styles.avatar}>
            <Text initial style={styles.avatarText}>{job?.customerId?.name || 'C'}</Text>
          </View>
          <View style={styles.customerInfo}>
            <Text style={styles.customerName} numberOfLines={2}>{job?.customerId?.name || 'Customer'}</Text>
            <Text style={styles.customerLocation}>
              {typeof job?.addressDetails === 'string' ? job.addressDetails : (job?.addressDetails?.fullAddress || job?.addressDetails?.address || job?.addressDetails?.city || 'Customer Location')}
            </Text>
          </View>
          <View style={styles.contactActions}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => {
                const phone = job?.customerId?.phone;
                if (phone) {
                  callNumber(phone);
                } else {
                  Alert.alert('Unavailable', 'Customer phone number is not available.');
                }
              }}
            >
              <Phone size={18} color="#ef4444" />
            </TouchableOpacity>
            {job?.customerId?._id ? (
              <TouchableOpacity
                style={[styles.iconBtn, { backgroundColor: theme.colors.primaryLight }]}
                accessibilityLabel="Chat with customer"
                onPress={() => navigation.navigate('Chat', {
                  jobId: targetJobId,
                  partnerId: job.customerId._id,
                  partnerName: job.customerId.name || 'Customer',
                  partnerRole: 'Customer',
                })}
              >
                <MessageCircle size={18} color={theme.colors.primary} />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[styles.iconBtn, { backgroundColor: isDarkMode ? 'rgba(59, 130, 246, 0.18)' : '#eff6ff' }]}
              onPress={() => {
                if (jobLat && jobLng) {
                  openDirections(jobLat, jobLng);
                } else {
                  Alert.alert('Notice', 'Destination coordinates unavailable.');
                }
              }}
            >
              <Navigation size={18} color="#2563eb" />
            </TouchableOpacity>
          </View>

        </View>

        {/* Pricing Summary */}
        <View style={styles.pricingBox}>
          <View style={styles.priceRow}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={styles.priceLabel}>Job amount</Text>
              <Text style={styles.priceSub}>0% Commission (100% Worker Payout)</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.priceValPositive}>₹{amount}</Text>
              <Text style={styles.priceValNegative}>-₹{commission}</Text>
            </View>
          </View>
          
          <View style={styles.divider} />
          
          <View style={styles.priceRow}>
            <Text style={styles.earningLabel}>Your earning</Text>
            <Text style={styles.earningVal}>₹{earning}</Text>
          </View>
        </View>

        {isLater && (
          <View style={styles.laterBox}>
            <Text style={styles.laterText}>This job is booked for later. The customer sees you on the way only after you start travelling.</Text>
            <TouchableOpacity style={[styles.actionBtn, starting && { opacity: 0.6 }]} onPress={startTravel} disabled={starting}>
              <Text style={styles.actionBtnText}>Start travelling now</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Arrived Action */}
        <TouchableOpacity style={[styles.actionBtn, isLater && styles.actionBtnPlain]} onPress={() => navigation.navigate('WorkerArrivalOTP', { jobId: targetJobId })}>
          <Text style={[styles.actionBtnText, isLater && { color: theme.colors.primary }]}>✓ I've Arrived → Enter OTP</Text>
        </TouchableOpacity>

        <View style={{ height: 20 }} />
      </ScrollView>

      

    </View>
  );
};

const createStyles = (theme, isDarkMode, safeTop = 16) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  appBar: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingTop: safeTop + 8, paddingBottom: 14,
  },
  backBtn: {
    width: 36, height: 36, justifyContent: 'center', alignItems: 'center',
    borderRadius: 11, backgroundColor: isDarkMode ? theme.colors.surface : '#f1f5f9',
  },
  appBarTitle: { fontSize: 20, fontWeight: '800', color: theme.colors.text },
  appBarSub: { fontSize: 13, color: theme.colors.textDim },
  scrollContent: { paddingHorizontal: 20, paddingTop: 10 },
  mapContainer: {
    height: 300, backgroundColor: isDarkMode ? 'rgba(59, 130, 246, 0.18)' : '#DBEAFE', borderRadius: 24,
    marginBottom: 20, overflow: 'hidden', position: 'relative'
  },
  mapLine: {
    position: 'absolute', width: '55%', height: 2, backgroundColor: '#64748B',
    top: '50%', left: '25%', transform: [{ rotate: '-30deg' }]
  },
  mapPin: {
    position: 'absolute', width: 20, height: 20, borderRadius: 10,
    borderWidth: 3, borderColor: 'white',
    transform: [{ translateX: -10 }, { translateY: -10 }]
  },
  etaBadge: {
    position: 'absolute', bottom: 16, left: 16,
    backgroundColor: isDarkMode ? 'rgba(20, 27, 44, 0.92)' : 'white', paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 20, shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1, shadowRadius: 4, elevation: 2
  },
  etaText: { fontSize: 12, fontWeight: '700', color: isDarkMode ? '#F8FAFC' : '#1E293B' },
  customerBox: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface,
    padding: 14, borderRadius: 20, borderWidth: 1, borderColor: theme.colors.border, marginBottom: 20
  },
  avatar: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: '#0ea5e9',
    justifyContent: 'center', alignItems: 'center'
  },
  avatarText: { color: 'white', fontSize: 20, fontWeight: '800' },
  customerInfo: { flex: 1, marginHorizontal: 10 },
  customerName: { fontSize: 16, fontWeight: '800', color: theme.colors.text },
  customerLocation: { fontSize: 13, color: theme.colors.textDim, marginTop: 2 },
  contactActions: { flexDirection: 'row', gap: 6 },
  iconBtn: {
    width: 38, height: 38, borderRadius: 12, backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.16)' : '#fee2e2',
    justifyContent: 'center', alignItems: 'center'
  },
  pricingBox: {
    backgroundColor: theme.colors.surface, padding: 20, borderRadius: 20,
    borderWidth: 1, borderColor: theme.colors.border, marginBottom: 24
  },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  priceLabel: { fontSize: 16, fontWeight: '700', color: theme.colors.text },
  priceSub: { fontSize: 12, color: theme.colors.textDim, marginTop: 4 },
  priceValPositive: { fontSize: 16, fontWeight: '800', color: theme.colors.primary },
  priceValNegative: { fontSize: 13, fontWeight: '600', color: '#ef4444', marginTop: 4 },
  divider: { height: 1, backgroundColor: theme.colors.border, marginVertical: 16 },
  earningLabel: { fontSize: 16, fontWeight: '800', color: theme.colors.text },
  earningVal: { fontSize: 20, fontWeight: '800', color: theme.colors.primary },
  actionBtn: {
    backgroundColor: theme.colors.primary, borderRadius: 16, paddingVertical: 16, alignItems: 'center'
  },
  actionBtnPlain: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: theme.colors.primary },
  laterBox: { marginBottom: 12 },
  laterText: { fontSize: 13, color: theme.colors.textDim, lineHeight: 18, marginBottom: 10, textAlign: 'center' },
  actionBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  
  
  tabText: { fontSize: 11, fontWeight: '600', color: theme.colors.textDim }
});

export default WorkerNavigateJobScreen;

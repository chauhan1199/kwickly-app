import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  View, 
  StyleSheet, 
  ScrollView, 
  StatusBar,
  ActivityIndicator,
  Alert,
  Platform
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../../components/ui/Text';
import { formatMinutes } from '../../utils/helpers';
import IsoIcon from '../../components/iso/IsoIcon';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { ChevronLeft, MessageCircle, Phone, RefreshCw, Share2 } from 'lucide-react-native';
import MapWebView from '../../components/map/MapWebView';
import { buildTrackingMapHtml } from '../../components/map/mapHtml';
import Button from '../../components/ui/Button';
import { useTheme } from '../../context/ThemeContext';
import { getSafeTopInset } from '../../utils/safeInsets';
import { useAuth } from '../../context/AuthContext';
import useSocket from '../../hooks/useSocket';
import { jobService } from '../../services/jobService';
import { distanceKm, estimateEtaMinutes, formatDistance, getRealRating } from '../../utils/geo';
import { callNumber, shareOnWhatsApp } from '../../utils/openLink';
import { trLines } from '../../i18n';
import { isForLater, jobTimeText } from '../../utils/jobTime';
import RescheduleCard from '../../components/RescheduleCard';
import WorkPhotos from '../../components/WorkPhotos';

const LiveTrackingScreen = ({ route, navigation }) => {
  const { theme, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const { worker: routeWorker, job: initialJob, jobId } = route.params || {};

  const [currentJob, setCurrentJob] = useState(initialJob || null);
  const [liveWorkerCoords, setLiveWorkerCoords] = useState(null);
  // The route comes first, so opening another job from a notification switches to that job
  const targetJobId = initialJob?._id || jobId || currentJob?._id;

  // Socket events drive updates; this poll is only a slow backup and stops once the job is over
  const fetchJobStatus = useCallback(async () => {
    if (!targetJobId) return;
    try {
      const res = await jobService.getJobById(targetJobId);
      if (res.data?.data) {
        setCurrentJob(res.data.data);
      }
    } catch (e) {
      // Non-blocking poll
    }
  }, [targetJobId]);

  // A position belongs to one job only
  useEffect(() => { setLiveWorkerCoords(null); }, [targetJobId]);

  const isTerminalStatus = ['PAID', 'CLOSED', 'CANCELLED'].includes(currentJob?.status);
  useEffect(() => {
    fetchJobStatus();
    if (isTerminalStatus) return undefined;
    const interval = setInterval(fetchJobStatus, 15000);
    return () => clearInterval(interval);
  }, [fetchJobStatus, isTerminalStatus]);

  useSocket({
    role: user?.role || 'CUSTOMER',
    userId: user?._id || user?.id,
    onEvent: (event, data) => {
      if (event === 'WORKER_LOCATION' && (String(data?.jobId) === String(targetJobId) || !data?.jobId)) {
        const cLat = data?.coords?.latitude ?? data?.coords?.lat ?? data?.coords?.[1];
        const cLng = data?.coords?.longitude ?? data?.coords?.lng ?? data?.coords?.[0];
        if (cLat && cLng) {
          setLiveWorkerCoords({ lat: Number(cLat), lng: Number(cLng) });
        }
      } else if (event === 'JOB_STATUS_CHANGED' || event === 'JOB_UPDATED' || event === 'JOB_COMPLETED') {
        fetchJobStatus();
      }
    }
  });

  const job = currentJob || initialJob;
  const status = job?.status || 'ALLOCATED';

  // Don't mock a worker. Get worker either directly from route or from job object
  const workerObj = typeof job?.workerId === 'object' ? job.workerId : null;
  // The reloaded job is newer than what the previous screen passed on
  const w = { ...(routeWorker || {}), ...(workerObj || {}) };
  const workerName = w.name || (typeof job?.workerName === 'string' ? job.workerName : 'Technician');

  // Job coordinates: the job's own pin. The fallback only centres the map, it is never used for distance.
  const jobLat = Number(job?.location?.coordinates?.[1]) || 23.0350;
  const jobLng = Number(job?.location?.coordinates?.[0]) || 72.5293;

  // Worker coordinates: live socket update first, then the worker's last known activeLocation.
  // When neither exists we show no worker pin and no ETA rather than inventing a position.
  const rawWLat = liveWorkerCoords?.lat || Number(w?.activeLocation?.coordinates?.[1] || workerObj?.activeLocation?.coordinates?.[1]);
  const rawWLng = liveWorkerCoords?.lng || Number(w?.activeLocation?.coordinates?.[0] || workerObj?.activeLocation?.coordinates?.[0]);
  const hasWorkerCoords = !isNaN(rawWLat) && !isNaN(rawWLng) && (rawWLat !== 0 || rawWLng !== 0);
  const workerLat = hasWorkerCoords ? rawWLat : null;
  const workerLng = hasWorkerCoords ? rawWLng : null;

  // Moves the worker pin inside the already-loaded map instead of reloading the WebView.
  const webViewRef = useRef(null);
  const pushWorkerToMap = useCallback(() => {
    if (!hasWorkerCoords) return;
    webViewRef.current?.injectJavaScript(`window.setWorker && window.setWorker(${workerLat}, ${workerLng}); true;`);
  }, [hasWorkerCoords, workerLat, workerLng]);
  useEffect(() => { pushWorkerToMap(); }, [pushWorkerToMap]);

  const isEnRoute = status === 'ALLOCATED' || status === 'ARRIVING';
  const isInProgress = status === 'IN_PROGRESS';
  const isCompleted = status === 'COMPLETED';
  const isSettled = status === 'PAID' || status === 'CLOSED';
  const isCancelled = status === 'CANCELLED';
  const isDisputed = status === 'DISPUTED';
  const hasArrived = isInProgress || isCompleted || isSettled || isDisputed;

  const otp = job?.security?.arrivalOtp || null;

  const hasJobCoords = Array.isArray(job?.location?.coordinates) && job.location.coordinates.length === 2;
  const liveDistanceKm = hasWorkerCoords && hasJobCoords
    ? distanceKm({ lat: workerLat, lng: workerLng }, { lat: jobLat, lng: jobLng })
    : null;
  const etaMins = estimateEtaMinutes(liveDistanceKm);
  const distLabel = formatDistance(liveDistanceKm);
  const workerRating = getRealRating(w.rating);

  // App Bar and Status Badge labels
  let appBarTitle = 'Live Tracking';
  let appBarSub = `${workerName} is on the way`;
  let mapPillText = etaMins ? `ETA ~${formatMinutes(etaMins)} · ${distLabel}` : 'Waiting for live location';

  // Booked for later: the worker has not started travelling
  const isBookedLater = status === 'ALLOCATED' && isForLater(job);
  const bookedFor = isBookedLater ? jobTimeText(job.preferredDate || job.createdAt, job.timeSlot) : '';
  if (isBookedLater) {
    appBarTitle = 'Booking Confirmed';
    appBarSub = `${workerName} · ${bookedFor}`;
    mapPillText = bookedFor;
  }

  if (isInProgress) {
    appBarTitle = 'Service In Progress';
    appBarSub = `${workerName} is at your location`;
    mapPillText = 'Service In Progress';
  } else if (isCompleted) {
    appBarTitle = 'Work Completed';
    appBarSub = 'Please review work and verify';
    mapPillText = '✓ Work Completed';
  } else if (isSettled) {
    appBarTitle = 'Job Closed';
    appBarSub = 'Service finished & paid';
    mapPillText = '✓ Completed & Paid';
  } else if (isCancelled) {
    appBarTitle = 'Job Cancelled';
    appBarSub = job?.cancelReason || 'This job was cancelled';
    mapPillText = 'Job Cancelled';
  } else if (isDisputed) {
    appBarTitle = 'Job Disputed';
    appBarSub = 'Our support team is checking this job';
    mapPillText = 'Under review';
  }

  // Built once per map mode / job pin; the worker pin is moved later through window.setWorker,
  // so live updates never reload the map.
  const mapMode = isInProgress ? 'onsite' : (isCompleted || isSettled || isDisputed) ? 'done' : isCancelled ? 'cancelled' : 'route';
  const mapHTML = useMemo(
    () => buildTrackingMapHtml({ dest: { lat: jobLat, lng: jobLng }, mode: mapMode, dark: isDarkMode }),
    [mapMode, jobLat, jobLng, isDarkMode]
  );

  const handleCancelJob = () => {
    Alert.alert(
      "Cancel Job",
      "Are you sure you want to cancel this job?",
      [
        { text: "No", style: "cancel" },
        { 
          text: "Yes, Cancel", 
          style: "destructive",
          onPress: async () => {
            try {
              const res = await jobService.cancelJob(job?._id);
              if (res.data?.status === 'success') {
                Alert.alert("Cancelled", "Your job has been cancelled.");
                navigation.goBack();
              }
            } catch (err) {
              Alert.alert('Error', err.response?.data?.message || 'Failed to cancel job');
            }
          }
        }
      ]
    );
  };

  const handleCall = () => {
    if (w.phone) {
      callNumber(w.phone);
    } else {
      Alert.alert('Call unavailable', `${workerName}'s phone number is not available yet. Try chat instead.`);
    }
  };

  // For the family of someone who is alone at home: who is coming, for what and where
  const handleTellFamily = () => shareOnWhatsApp(trLines([
    'I have booked a service on Kwickly. These are the details:',
    `Worker: ${workerName}`,
    workerRating ? `Rating: ${workerRating.toFixed(1)} / 5` : null,
    `Service: ${[job?.category, job?.subcategory].filter(Boolean).join(' - ') || 'Service'}`,
    `Time: ${jobTimeText(job?.preferredDate || job?.createdAt, job?.timeSlot)}`,
    job?.addressDetails?.fullAddress ? `Address: ${job.addressDetails.fullAddress}` : null,
    /^https:/.test(w.profileImage || '') ? `Photo: ${w.profileImage}` : null,
    job?._id ? `Job ID: #${String(job._id).slice(-6)}` : null,
  ].filter(Boolean).join('\n')));

  const handleChat = () => {
    if (w._id) {
      navigation.navigate('Chat', {
        jobId: job?._id,
        partnerId: w._id,
        partnerName: workerName,
        partnerRole: job?.category || 'Professional'
      });
    } else {
      Alert.alert('Chat', 'Opening chat with ' + workerName);
    }
  };

  const styles = createStyles(theme, isDarkMode);

  // Checked after all hooks so the hook order never changes between renders
  if (!w || (!w.name && !w._id && !job?.workerId)) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: theme.colors.textDim }}>Waiting for worker assignment...</Text>
        <Button title="Go Back" onPress={() => navigation.goBack()} style={{ marginTop: 20 }} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDarkMode ? "light-content" : "dark-content"} backgroundColor={theme.colors.background} />
      
      {/* App Bar */}
      <View style={[styles.appBar, { paddingTop: getSafeTopInset(insets, 10) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <ChevronLeft size={22} color={theme.colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.appBarTitle} numberOfLines={1}>{appBarTitle}</Text>
          <Text style={styles.appBarSub} numberOfLines={2}>{appBarSub}</Text>
        </View>
        <TouchableOpacity style={styles.bellBtn} onPress={fetchJobStatus} accessibilityRole="button" accessibilityLabel="Refresh">
          <RefreshCw size={18} color={theme.colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        
        {/* Leaflet Map Area */}
        <View style={styles.mapArea}>
          <MapWebView
            key={`${mapMode}_${jobLat}_${jobLng}`}
            ref={webViewRef}
            html={mapHTML}
            dark={isDarkMode}
            onLoadEnd={pushWorkerToMap}
          />
          <View style={styles.mapLabel}>
            <Text style={styles.mapLabelText}>{mapPillText}</Text>
          </View>
        </View>

        {/* Worker Card */}
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.workerAvatar}>
              <Text initial style={styles.workerAvatarText}>{workerName || 'W'}</Text>
            </View>
            <View style={{ flex: 1, marginLeft: 16 }}>
              <Text style={styles.workerName}>{workerName}</Text>
              <Text style={styles.workerMuted}>{workerRating ? `★ ${workerRating.toFixed(1)}` : 'New'} · {w.category || job?.category || 'Professional'}</Text>
            </View>
            <TouchableOpacity style={styles.actionBtn} onPress={handleCall} accessibilityRole="button" accessibilityLabel="Call">
              <Phone size={18} color={theme.colors.success} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionBtn} onPress={handleChat} accessibilityRole="button" accessibilityLabel="Chat">
              <MessageCircle size={18} color={theme.colors.primary} />
            </TouchableOpacity>
          </View>
          {(isEnRoute || isInProgress) && (
            <TouchableOpacity style={styles.familyBtn} onPress={handleTellFamily} accessibilityRole="button">
              <IsoIcon name="shield" size={26} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={styles.familyTitle}>Tell your family</Text>
                <Text style={styles.cardSub}>Send the worker's name, photo and job details on WhatsApp</Text>
              </View>
              <Share2 size={18} color="#128C7E" />
            </TouchableOpacity>
          )}
        </View>

        <RescheduleCard job={job} role="CUSTOMER" onChanged={(patch) => setCurrentJob((prev) => ({ ...(prev || job), ...patch }))} />

        {/* Status Specific Cards */}
        {isEnRoute && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Arrival OTP</Text>
            <Text style={styles.cardSub}>Share this 4-digit OTP with {workerName} upon arrival</Text>
            {otp ? (
              <View style={styles.otpBox}>
                <Text raw style={styles.otpText}>{otp}</Text>
              </View>
            ) : (
              <View style={[styles.otpBox, { backgroundColor: 'transparent' }]}>
                <ActivityIndicator size="small" color={theme.colors.primary} />
                <Text style={[styles.cardSub, { marginTop: 6 }]}>Fetching OTP...</Text>
              </View>
            )}
          </View>
        )}

        {isInProgress && (
          <View style={[styles.card, { borderColor: theme.colors.primary, borderWidth: 1 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <IsoIcon name="toolbox" size={38} style={{ marginRight: 10 }} />
              <Text style={styles.cardTitle}>Work In Progress</Text>
            </View>
            <Text style={[styles.cardSub, { marginTop: 4 }]}>
              {workerName} has arrived and is currently working on your {job?.category || 'service'}.
            </Text>
          </View>
        )}

        {isCompleted && (
          <View style={[styles.card, { borderColor: '#10B981', borderWidth: 1.5 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <IsoIcon name="success" size={38} style={{ marginRight: 10 }} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: '#10B981' }]}>Work Completed!</Text>
                <Text style={styles.cardSub}>{workerName} has finished the job. Please verify and complete payment.</Text>
              </View>
            </View>
            <TouchableOpacity 
              style={[styles.simulateBtn, { marginTop: 16 }]}
              onPress={() => navigation.navigate('WorkCompleted', { worker: w, job: currentJob || job })}
            >
              <Text style={styles.simulateBtnText}>Review Work & Make Payment →</Text>
            </TouchableOpacity>
          </View>
        )}

        {isSettled && (
          <View style={[styles.card, { borderColor: '#10B981', borderWidth: 1 }]}>
            <Text style={[styles.cardTitle, { color: '#10B981' }]}>Job Completed & Paid ✓</Text>
            <Text style={styles.cardSub}>This service has been successfully completed and paid for.</Text>
          </View>
        )}

        <WorkPhotos photos={job?.workPhotos} />

        {/* Job Progress Timeline */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Job Progress</Text>
          <View style={styles.timeline}>
            {/* Job Posted */}
            <View style={styles.tlItem}>
              <View style={[styles.tlDot, styles.tlDotDone]} />
              <View style={styles.tlLineDone} />
              <View style={styles.tlContent}>
                <Text style={styles.tlTitle}>Job Posted</Text>
                <Text style={styles.tlSub}>Category: {job?.category || 'Service'}</Text>
              </View>
            </View>

            {/* Pro Accepted */}
            <View style={styles.tlItem}>
              <View style={[styles.tlDot, styles.tlDotDone]} />
              <View style={styles.tlLineDone} />
              <View style={styles.tlContent}>
                <Text style={styles.tlTitle}>Pro Accepted</Text>
                <Text style={styles.tlSub}>{workerName}</Text>
              </View>
            </View>

            {/* On the Way */}
            <View style={styles.tlItem}>
              <View style={[
                styles.tlDot, 
                hasArrived ? styles.tlDotDone : isEnRoute && !isBookedLater ? styles.tlDotActive : {}
              ]} />
              <View style={hasArrived ? styles.tlLineDone : styles.tlLine} />
              <View style={styles.tlContent}>
                <Text style={[styles.tlTitle, isEnRoute ? {color: theme.colors.primary} : {}]}>On the Way</Text>
                <Text style={styles.tlSub}>{isBookedLater ? 'Not started yet' : isEnRoute ? (etaMins ? `ETA ~${formatMinutes(etaMins)}` : 'Waiting for live location') : isCancelled ? 'Cancelled' : 'Completed'}</Text>
              </View>
            </View>

            {/* Arrived (OTP) */}
            <View style={styles.tlItem}>
              <View style={[
                styles.tlDot, 
                hasArrived ? styles.tlDotDone : {}
              ]} />
              <View style={hasArrived ? styles.tlLineDone : styles.tlLine} />
              <View style={styles.tlContent}>
                <Text style={hasArrived ? styles.tlTitle : styles.tlTitleMuted}>Arrived (OTP)</Text>
                <Text style={styles.tlSub}>{hasArrived ? 'OTP Verified' : isCancelled ? 'Cancelled' : 'Pending arrival'}</Text>
              </View>
            </View>

            {/* Work in Progress */}
            <View style={styles.tlItem}>
              <View style={[
                styles.tlDot,
                isInProgress ? styles.tlDotActive : (isCompleted || isSettled ? styles.tlDotDone : {})
              ]} />
              <View style={isCompleted || isSettled ? styles.tlLineDone : styles.tlLine} />
              <View style={styles.tlContent}>
                <Text style={isInProgress ? [styles.tlTitle, {color: theme.colors.primary}] : ((isCompleted || isSettled) ? styles.tlTitle : styles.tlTitleMuted)}>Work in Progress</Text>
                <Text style={styles.tlSub}>{isInProgress ? 'Active' : ((isCompleted || isSettled) ? 'Completed' : 'Pending')}</Text>
              </View>
            </View>

            {/* Payment & Rating */}
            <View style={styles.tlItem}>
              <View style={[
                styles.tlDot,
                isCompleted ? styles.tlDotActive : (isSettled ? styles.tlDotDone : {})
              ]} />
              <View style={styles.tlContent}>
                <Text style={isCompleted ? [styles.tlTitle, {color: theme.colors.primary}] : (isSettled ? styles.tlTitle : styles.tlTitleMuted)}>Payment & Rating</Text>
                <Text style={styles.tlSub}>{isSettled ? 'Paid & Rated' : (isCompleted ? 'Pending payment' : 'Pending')}</Text>
              </View>
            </View>

          </View>
        </View>

        {isEnRoute && (
          <TouchableOpacity style={styles.cancelBtn} onPress={handleCancelJob}>
            <Text style={styles.cancelBtnText}>Cancel Job</Text>
          </TouchableOpacity>
        )}

        {(isSettled || isCancelled) && (
          <Button 
            title="Back to Home" 
            onPress={() => navigation.navigate('Home', { screen: 'HomeMain', params: { refresh: Date.now() } })}
            style={{ marginTop: 16 }}
          />
        )}

        <View style={{ height: 8 }} />
      </ScrollView>
    </View>
  );
};

const createStyles = (theme, isDarkMode) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  appBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingBottom: 14,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  backBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 11,
    backgroundColor: isDarkMode ? theme.colors.surface : '#f1f5f9',
  },
  appBarTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.text,
  },
  appBarSub: {
    fontSize: 12,
    color: theme.colors.textDim,
    marginTop: 2,
  },
  bellBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 11,
    backgroundColor: isDarkMode ? theme.colors.surface : '#f1f5f9',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: 6,
    right: 8,
    width: 8,
    height: 8,
    backgroundColor: theme.colors.primary,
    borderRadius: 4,
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 4,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  mapArea: {
    height: 300,
    backgroundColor: isDarkMode ? '#0f172a' : '#e2e8f0',
    borderRadius: 16,
    marginBottom: 16,
    position: 'relative',
    overflow: 'hidden',
  },
  mapRoute: {
    position: 'absolute',
    left: '20%',
    top: '30%',
    width: '60%',
    height: '40%',
    borderBottomWidth: 2,
    borderColor: theme.colors.primary,
    transform: [{ rotate: '-15deg' }],
  },
  mapPin: {
    width: 14,
    height: 14,
    borderRadius: 7,
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#fff',
  },
  mapLabel: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    elevation: 3,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 5,
  },
  mapLabelText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.text,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  familyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(37, 211, 102, 0.45)',
    backgroundColor: 'rgba(37, 211, 102, 0.08)',
  },
  familyTitle: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  workerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(14, 154, 167, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  workerAvatarText: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  workerName: {
    fontWeight: '800',
    fontSize: 14,
    color: theme.colors.text,
  },
  workerMuted: {
    fontSize: 12,
    color: theme.colors.textDim,
  },
  actionBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: isDarkMode ? 'rgba(255,255,255,0.05)' : '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.text,
  },
  cardSub: {
    fontSize: 12,
    color: theme.colors.textDim,
    marginTop: 2,
  },
  otpBox: {
    marginTop: 12,
    backgroundColor: 'rgba(14, 154, 167, 0.1)',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
  },
  otpText: {
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: 12,
    color: theme.colors.primary,
  },
  timeline: {
    marginTop: 14,
  },
  tlItem: {
    flexDirection: 'row',
    marginBottom: 0,
    position: 'relative',
    paddingBottom: 20,
  },
  tlDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: theme.colors.border,
    marginTop: 4,
    zIndex: 2,
  },
  tlDotDone: {
    backgroundColor: theme.colors.primary,
  },
  tlDotActive: {
    backgroundColor: theme.colors.primary,
    borderWidth: 2,
    borderColor: 'rgba(14, 154, 167, 0.3)',
  },
  tlLine: {
    position: 'absolute',
    left: 5,
    top: 16,
    bottom: -4,
    width: 2,
    backgroundColor: theme.colors.border,
    zIndex: 1,
  },
  tlLineDone: {
    position: 'absolute',
    left: 5,
    top: 16,
    bottom: -4,
    width: 2,
    backgroundColor: theme.colors.primary,
    zIndex: 1,
  },
  tlContent: {
    marginLeft: 16,
    flex: 1,
  },
  tlTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  tlTitleMuted: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textDim,
  },
  tlSub: {
    fontSize: 11,
    color: theme.colors.textDim,
    marginTop: 2,
  },
  simulateBtn: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    marginTop: 10,
  },
  simulateBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  cancelBtn: {
    marginTop: 24,
    backgroundColor: 'rgba(255, 71, 87, 0.1)',
    borderColor: '#ef4444',
    borderWidth: 1,
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  cancelBtnText: {
    color: '#ef4444',
    fontWeight: '700',
    fontSize: 15,
  }
});

export default LiveTrackingScreen;

import { Alert } from 'react-native';
import { jobService } from '../services/jobService';

/** Opens a job the worker can still quote on. The details screen needs the whole job, so it is looked up first. */
export const openWorkerJob = async (navigation, jobId) => {
  const openDashboard = (params) => navigation.navigate('WorkerApp', { screen: 'Dashboard', params });
  let jobs;
  try {
    jobs = (await jobService.getAvailableJobsForWorker())?.data?.data;
  } catch { /* the dashboard shows why jobs cannot be loaded */ }

  const job = Array.isArray(jobs) ? jobs.find((j) => String(j._id) === String(jobId)) : null;
  if (job) {
    openDashboard({ screen: 'WorkerJobDetails', params: { job }, initial: false });
    return;
  }
  openDashboard({ screen: 'WorkerDashboard' });
  if (Array.isArray(jobs)) {
    Alert.alert('Job not available', 'This job is no longer open for a new quote. It may be taken, cancelled, or you have already sent a quote.');
  }
};

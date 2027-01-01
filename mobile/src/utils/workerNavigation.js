import { CommonActions } from '@react-navigation/native';

/** "Back to Home" from a job screen: closes the job screens first, or the same tab would stay where it is. */
export const goToDashboard = (navigation) => {
  navigation.popToTop();
  navigation.navigate('Dashboard');
};

const JOB_STEPS = ['WorkerNavigateJob', 'WorkerArrivalOTP', 'WorkerActiveJob', 'WorkerJobCanceled'];

/**
 * Opens the next step of a job in place of the earlier ones. "Navigate to Job" left open underneath
 * would go on sharing the worker's location, and Back would lead to a step that is already done.
 */
export const replaceJobSteps = (navigation, name, params) => {
  navigation.dispatch((state) => {
    const routes = [...state.routes.filter((r) => !JOB_STEPS.includes(r.name)), { name, params }];
    return CommonActions.reset({ ...state, routes, index: routes.length - 1 });
  });
};

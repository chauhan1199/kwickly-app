import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import AppSplashScreen from '../../features/auth/AppSplashScreen';
import WelcomeScreen from '../../features/auth/WelcomeScreen';
import RoleSelection from '../../features/auth/RoleSelection';
import LoginScreen from '../../features/auth/LoginScreen';
import OTPVerifyScreen from '../../features/auth/OTPVerifyScreen';
import SetMpinScreen from '../../features/auth/SetMpinScreen';
import SetPasswordScreen from '../../features/auth/SetPasswordScreen';
import ForgotPasswordScreen from '../../features/auth/ForgotPasswordScreen';
import ExploreScreen from '../../features/auth/ExploreScreen';
import GuestBookingScreen from '../../features/auth/GuestBookingScreen';
import SubCategoriesScreen from '../../features/customer/SubCategoriesScreen';
import { fadeOptions, useStackOptions } from './motion';

const Stack = createStackNavigator();

const AuthStack = () => {
  return (
    <Stack.Navigator
      initialRouteName="AppSplash"
      screenOptions={useStackOptions()}
    >
      <Stack.Screen name="AppSplash" component={AppSplashScreen} />
      <Stack.Screen name="Welcome" component={WelcomeScreen} options={fadeOptions} />
      <Stack.Screen name="Splash" component={WelcomeScreen} options={fadeOptions} />
      {/* Browsing without an account; an account is asked for only at booking */}
      <Stack.Screen name="Explore" component={ExploreScreen} />
      <Stack.Screen name="SubCategories" component={SubCategoriesScreen} />
      <Stack.Screen name="DescribeJob" component={GuestBookingScreen} />
      <Stack.Screen name="RoleSelection" component={RoleSelection} />
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="OTPVerify" component={OTPVerifyScreen} />
      <Stack.Screen name="SetMpin" component={SetMpinScreen} />
      <Stack.Screen name="SetPassword" component={SetMpinScreen} />
      <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <Stack.Screen name="ResetMpin" component={ForgotPasswordScreen} />
    </Stack.Navigator>
  );
};

export default AuthStack;

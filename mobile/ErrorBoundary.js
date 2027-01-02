import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { reportCrash } from './src/utils/crashReporter';
import { tr } from './src/i18n';

/** Shown when a screen breaks. The report goes to the admin panel; "Try again" starts the app's screens anew. */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ error, errorInfo });
    console.error(error, errorInfo);
    reportCrash(error, { componentStack: errorInfo?.componentStack });
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <View style={styles.page}>
        <Text style={styles.title}>{tr('Something went wrong')}</Text>
        <Text style={styles.text}>{tr('This screen stopped working. Please try again.')}</Text>
        <Pressable style={styles.button} onPress={() => this.setState({ hasError: false, error: null, errorInfo: null })} accessibilityRole="button">
          <Text style={styles.buttonText}>{tr('Try again')}</Text>
        </Pressable>
        {__DEV__ ? (
          <ScrollView style={styles.details}>
            <Text>{this.state.error?.toString()}</Text>
            <Text style={styles.small}>{this.state.errorInfo?.componentStack}</Text>
          </ScrollView>
        ) : null}
      </View>
    );
  }
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', padding: 28, backgroundColor: '#FFFFFF' },
  title: { fontSize: 24, fontWeight: '700', color: '#0F172A' },
  text: { fontSize: 16, lineHeight: 24, color: '#475569', marginTop: 8 },
  button: { marginTop: 24, minHeight: 50, borderRadius: 14, backgroundColor: '#6C47FF', alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  details: { marginTop: 24, maxHeight: 260 },
  small: { fontSize: 10, marginTop: 8 },
});

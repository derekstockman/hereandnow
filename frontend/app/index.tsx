import React, { useState, useEffect, createContext, useContext } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Image,
  ActivityIndicator,
  Dimensions,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';
const { width, height } = Dimensions.get('window');

// Cross-platform storage helper (SecureStore doesn't work on web)
const storage = {
  async getItem(key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      return AsyncStorage.getItem(key);
    }
    return SecureStore.getItemAsync(key);
  },
  async setItem(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      return AsyncStorage.setItem(key, value);
    }
    return SecureStore.setItemAsync(key, value);
  },
  async deleteItem(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      return AsyncStorage.removeItem(key);
    }
    return SecureStore.deleteItemAsync(key);
  },
};

// ==================== COLORS ====================
const COLORS = {
  background: {
    primary: '#050505',
    secondary: '#121212',
    tertiary: '#1A1A1A',
  },
  brand: {
    primary: '#D4AF37',
    secondary: '#8B0000',
    accent: '#FFD700',
  },
  text: {
    primary: '#FFFFFF',
    secondary: '#A1A1AA',
    muted: '#71717A',
    inverse: '#000000',
  },
  borders: {
    default: '#27272A',
    active: '#D4AF37',
    glass: 'rgba(255, 255, 255, 0.1)',
  },
  status: {
    success: '#10B981',
    error: '#EF4444',
    warning: '#F59E0B',
  },
};

// ==================== CONTEXT ====================
interface User {
  id: string;
  email: string;
  first_name: string;
  primary_photo?: string;
  [key: string]: any;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, firstName: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (data: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

// ==================== API HELPERS ====================
const api = {
  async request(endpoint: string, options: RequestInit = {}, token?: string | null) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };
    
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    
    const response = await fetch(`${BACKEND_URL}/api${endpoint}`, {
      ...options,
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: 'Request failed' }));
      throw new Error(error.detail || 'Request failed');
    }
    
    return response.json();
  },
};

// ==================== AUTH PROVIDER ====================
const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadStoredAuth();
  }, []);

  const loadStoredAuth = async () => {
    try {
      const storedToken = await storage.getItem('authToken');
      if (storedToken) {
        setToken(storedToken);
        const userData = await api.request('/users/me', {}, storedToken);
        setUser(userData);
      }
    } catch (error) {
      console.log('Failed to load auth:', error);
      await storage.deleteItem('authToken');
    } finally {
      setLoading(false);
    }
  };

  const login = async (email: string, password: string) => {
    const response = await api.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    
    await storage.setItem('authToken', response.token);
    setToken(response.token);
    setUser(response.user);
  };

  const register = async (email: string, password: string, firstName: string) => {
    const response = await api.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, first_name: firstName }),
    });
    
    await storage.setItem('authToken', response.token);
    setToken(response.token);
    setUser(response.user);
  };

  const logout = async () => {
    await storage.deleteItem('authToken');
    setToken(null);
    setUser(null);
  };

  const updateUser = (data: Partial<User>) => {
    if (user) {
      setUser({ ...user, ...data });
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
};

// ==================== SCREENS ====================

// Welcome Screen
const WelcomeScreen: React.FC<{ onNavigate: (screen: string) => void }> = ({ onNavigate }) => {
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.welcomeContainer}>
        <View style={styles.logoContainer}>
          <Text style={styles.logoEmber}>HERE AND NOW</Text>
          <Text style={styles.logoTagline}>When you are looking for love here and now</Text>
        </View>
        
        <View style={styles.welcomeImageContainer}>
          <View style={styles.goldCircle}>
            <Ionicons name="flame" size={80} color={COLORS.brand.primary} />
          </View>
        </View>
        
        <Text style={styles.welcomeTitle}>Find Your Spark</Text>
        <Text style={styles.welcomeSubtitle}>
          Premium dating for those who expect more. Swipe, connect, and discover meaningful relationships.
        </Text>
        
        <TouchableOpacity
          testID="get-started-btn"
          style={styles.primaryButton}
          onPress={() => onNavigate('register')}
        >
          <Text style={styles.primaryButtonText}>Get Started</Text>
        </TouchableOpacity>
        
        <TouchableOpacity
          testID="login-btn"
          style={styles.secondaryButton}
          onPress={() => onNavigate('login')}
        >
          <Text style={styles.secondaryButtonText}>I already have an account</Text>
        </TouchableOpacity>
      </View>
      <StatusBar style="light" />
    </SafeAreaView>
  );
};

// Login Screen
const LoginScreen: React.FC<{ onNavigate: (screen: string) => void }> = ({ onNavigate }) => {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('Error', 'Please fill in all fields');
      return;
    }
    
    setLoading(true);
    try {
      await login(email, password);
    } catch (error: any) {
      Alert.alert('Login Failed', error.message || 'Invalid credentials');
    } finally {
      setLoading(false);
    }
  };

  const handleBiometricLogin = async () => {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    if (!hasHardware) {
      Alert.alert('Biometric', 'Biometric authentication not available');
      return;
    }
    
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Login to Ember',
      fallbackLabel: 'Use password',
    });
    
    if (result.success) {
      // In production, this would use stored credentials
      Alert.alert('Success', 'Biometric authentication successful');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.authContainer}>
          <TouchableOpacity
            testID="back-btn"
            style={styles.backButton}
            onPress={() => onNavigate('welcome')}
          >
            <Ionicons name="arrow-back" size={24} color={COLORS.text.primary} />
          </TouchableOpacity>
          
          <Text style={styles.authTitle}>Welcome Back</Text>
          <Text style={styles.authSubtitle}>Sign in to continue your journey</Text>
          
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Email</Text>
            <TextInput
              testID="email-input"
              style={styles.input}
              placeholder="Enter your email"
              placeholderTextColor={COLORS.text.muted}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>
          
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Password</Text>
            <View style={styles.passwordContainer}>
              <TextInput
                testID="password-input"
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                placeholder="Enter your password"
                placeholderTextColor={COLORS.text.muted}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
              />
              <TouchableOpacity
                style={styles.eyeButton}
                onPress={() => setShowPassword(!showPassword)}
              >
                <Ionicons
                  name={showPassword ? 'eye-off' : 'eye'}
                  size={24}
                  color={COLORS.text.secondary}
                />
              </TouchableOpacity>
            </View>
          </View>
          
          <TouchableOpacity
            testID="login-submit-btn"
            style={[styles.primaryButton, loading && styles.disabledButton]}
            onPress={handleLogin}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color={COLORS.text.inverse} />
            ) : (
              <Text style={styles.primaryButtonText}>Sign In</Text>
            )}
          </TouchableOpacity>
          
          <View style={styles.dividerContainer}>
            <View style={styles.divider} />
            <Text style={styles.dividerText}>or continue with</Text>
            <View style={styles.divider} />
          </View>
          
          <View style={styles.socialButtonsContainer}>
            <TouchableOpacity testID="google-login-btn" style={styles.socialButton}>
              <Ionicons name="logo-google" size={24} color={COLORS.text.primary} />
            </TouchableOpacity>
            <TouchableOpacity testID="apple-login-btn" style={styles.socialButton}>
              <Ionicons name="logo-apple" size={24} color={COLORS.text.primary} />
            </TouchableOpacity>
            <TouchableOpacity testID="biometric-login-btn" style={styles.socialButton} onPress={handleBiometricLogin}>
              <Ionicons name="finger-print" size={24} color={COLORS.text.primary} />
            </TouchableOpacity>
          </View>
          
          <TouchableOpacity
            testID="register-link"
            style={styles.linkButton}
            onPress={() => onNavigate('register')}
          >
            <Text style={styles.linkText}>
              Don't have an account? <Text style={styles.linkTextHighlight}>Sign Up</Text>
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
      <StatusBar style="light" />
    </SafeAreaView>
  );
};

// Register Screen
const RegisterScreen: React.FC<{ onNavigate: (screen: string) => void }> = ({ onNavigate }) => {
  const { register } = useAuth();
  const [firstName, setFirstName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRegister = async () => {
    if (!firstName || !email || !password) {
      Alert.alert('Error', 'Please fill in all fields');
      return;
    }
    
    if (password.length < 6) {
      Alert.alert('Error', 'Password must be at least 6 characters');
      return;
    }
    
    setLoading(true);
    try {
      await register(email, password, firstName);
    } catch (error: any) {
      Alert.alert('Registration Failed', error.message || 'Please try again');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.authContainer}>
          <TouchableOpacity
            testID="back-btn"
            style={styles.backButton}
            onPress={() => onNavigate('welcome')}
          >
            <Ionicons name="arrow-back" size={24} color={COLORS.text.primary} />
          </TouchableOpacity>
          
          <Text style={styles.authTitle}>Create Account</Text>
          <Text style={styles.authSubtitle}>Start your journey to meaningful connections</Text>
          
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>First Name</Text>
            <TextInput
              testID="firstname-input"
              style={styles.input}
              placeholder="Enter your first name"
              placeholderTextColor={COLORS.text.muted}
              value={firstName}
              onChangeText={setFirstName}
            />
          </View>
          
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Email</Text>
            <TextInput
              testID="email-input"
              style={styles.input}
              placeholder="Enter your email"
              placeholderTextColor={COLORS.text.muted}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>
          
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Password</Text>
            <TextInput
              testID="password-input"
              style={styles.input}
              placeholder="Create a password"
              placeholderTextColor={COLORS.text.muted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />
          </View>
          
          <TouchableOpacity
            testID="register-submit-btn"
            style={[styles.primaryButton, loading && styles.disabledButton]}
            onPress={handleRegister}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color={COLORS.text.inverse} />
            ) : (
              <Text style={styles.primaryButtonText}>Create Account</Text>
            )}
          </TouchableOpacity>
          
          <View style={styles.dividerContainer}>
            <View style={styles.divider} />
            <Text style={styles.dividerText}>or continue with</Text>
            <View style={styles.divider} />
          </View>
          
          <View style={styles.socialButtonsContainer}>
            <TouchableOpacity testID="google-register-btn" style={styles.socialButton}>
              <Ionicons name="logo-google" size={24} color={COLORS.text.primary} />
            </TouchableOpacity>
            <TouchableOpacity testID="apple-register-btn" style={styles.socialButton}>
              <Ionicons name="logo-apple" size={24} color={COLORS.text.primary} />
            </TouchableOpacity>
          </View>
          
          <TouchableOpacity
            testID="login-link"
            style={styles.linkButton}
            onPress={() => onNavigate('login')}
          >
            <Text style={styles.linkText}>
              Already have an account? <Text style={styles.linkTextHighlight}>Sign In</Text>
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
      <StatusBar style="light" />
    </SafeAreaView>
  );
};

// Main App (Dashboard)
const MainApp: React.FC = () => {
  const { user, token, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('discover');
  const [profiles, setProfiles] = useState<any[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [matches, setMatches] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [profilesData, matchesData, metricsData] = await Promise.all([
        api.request('/discover?limit=20', {}, token),
        api.request('/matches', {}, token),
        api.request('/users/me/metrics', {}, token),
      ]);
      setProfiles(profilesData);
      setMatches(matchesData);
      setMetrics(metricsData);
    } catch (error) {
      console.log('Failed to load data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSwipe = async (direction: string) => {
    if (currentIndex >= profiles.length) return;
    
    const targetUser = profiles[currentIndex];
    try {
      const result = await api.request(
        `/swipe?target_user_id=${targetUser.id}&direction=${direction}`,
        { method: 'POST' },
        token
      );
      
      if (result.matched) {
        Alert.alert(
          "It's a Match!",
          `You and ${targetUser.first_name} have matched! You can now see more of their profile.`,
          [{ text: 'View Match', onPress: () => setActiveTab('matches') }]
        );
        loadData(); // Refresh matches
      }
      
      setCurrentIndex(currentIndex + 1);
    } catch (error: any) {
      if (error.message.includes('limit')) {
        Alert.alert('Swipe Limit', 'You have reached your daily swipe limit. Try again tomorrow!');
      }
    }
  };

  const renderDiscoverTab = () => {
    if (loading) {
      return (
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color={COLORS.brand.primary} />
        </View>
      );
    }

    if (currentIndex >= profiles.length) {
      return (
        <View style={styles.centerContent}>
          <Ionicons name="search" size={64} color={COLORS.text.muted} />
          <Text style={styles.emptyTitle}>No More Profiles</Text>
          <Text style={styles.emptySubtitle}>Check back later for new matches</Text>
          <TouchableOpacity
            testID="refresh-profiles-btn"
            style={styles.primaryButton}
            onPress={() => {
              setCurrentIndex(0);
              loadData();
            }}
          >
            <Text style={styles.primaryButtonText}>Refresh</Text>
          </TouchableOpacity>
        </View>
      );
    }

    const currentProfile = profiles[currentIndex];

    return (
      <View style={styles.discoverContainer}>
        <View style={styles.swipeCard}>
          {currentProfile.primary_photo ? (
            <Image
              source={{ uri: currentProfile.primary_photo }}
              style={styles.profileImage}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.profileImage, styles.placeholderImage]}>
              <Ionicons name="person" size={80} color={COLORS.text.muted} />
            </View>
          )}
          
          <View style={styles.cardOverlay}>
            <View style={styles.verificationBadge}>
              {currentProfile.verification_status === 'verified' && (
                <View style={styles.badge}>
                  <Ionicons name="checkmark-circle" size={16} color={COLORS.status.success} />
                  <Text style={styles.badgeText}>Verified</Text>
                </View>
              )}
              {currentProfile.verification_status === 'meta_verified' && (
                <View style={[styles.badge, styles.metaBadge]}>
                  <Ionicons name="logo-facebook" size={16} color="#4267B2" />
                  <Text style={styles.badgeText}>Meta Verified</Text>
                </View>
              )}
            </View>
            
            <Text style={styles.profileName}>
              {currentProfile.first_name}{currentProfile.age ? `, ${currentProfile.age}` : ''}
            </Text>
            
            <Text style={styles.profileCaption}>
              {currentProfile.caption_type?.replace(/_/g, ' ')}
            </Text>
            
            {currentProfile.conversation_starter && (
              <View style={styles.conversationStarter}>
                <Text style={styles.starterQuestion}>
                  {currentProfile.conversation_starter.question}
                </Text>
                {currentProfile.conversation_starter.answer && (
                  <Text style={styles.starterAnswer}>
                    "{currentProfile.conversation_starter.answer}"
                  </Text>
                )}
              </View>
            )}
            
            {currentProfile.member_types && currentProfile.member_types.length > 0 && (
              <View style={styles.tagsContainer}>
                {currentProfile.member_types.slice(0, 3).map((type: string, index: number) => (
                  <View key={index} style={styles.tag}>
                    <Text style={styles.tagText}>{type.replace(/_/g, ' ')}</Text>
                  </View>
                ))}
              </View>
            )}
            
            {currentProfile.distance !== undefined && (
              <Text style={styles.distanceText}>
                <Ionicons name="location" size={14} color={COLORS.text.secondary} />
                {' '}{currentProfile.distance} miles away
              </Text>
            )}
          </View>
        </View>
        
        <View style={styles.swipeButtons}>
          <TouchableOpacity
            testID="swipe-left-btn"
            style={[styles.swipeButton, styles.rejectButton]}
            onPress={() => handleSwipe('left')}
          >
            <Ionicons name="close" size={32} color={COLORS.status.error} />
          </TouchableOpacity>
          
          <TouchableOpacity
            testID="swipe-right-btn"
            style={[styles.swipeButton, styles.likeButton]}
            onPress={() => handleSwipe('right')}
          >
            <Ionicons name="heart" size={32} color={COLORS.brand.primary} />
          </TouchableOpacity>
        </View>
        
        <Text style={styles.swipesRemaining}>
          {metrics?.swipes_remaining || 10} swipes remaining today
        </Text>
      </View>
    );
  };

  const renderMatchesTab = () => {
    const tierColors = {
      initial: COLORS.borders.default,
      possible: COLORS.brand.primary,
      spicy: COLORS.brand.secondary,
    };

    return (
      <ScrollView style={styles.tabContent}>
        <Text style={styles.sectionTitle}>Your Matches</Text>
        
        {matches.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="heart-outline" size={64} color={COLORS.text.muted} />
            <Text style={styles.emptyTitle}>No Matches Yet</Text>
            <Text style={styles.emptySubtitle}>Keep swiping to find your spark</Text>
          </View>
        ) : (
          <View style={styles.matchesGrid}>
            {matches.map((match, index) => (
              <TouchableOpacity
                testID={`match-${index}`}
                key={match.match_id}
                style={[
                  styles.matchCard,
                  { borderColor: tierColors[match.tier as keyof typeof tierColors] || COLORS.borders.default }
                ]}
              >
                {match.user.primary_photo ? (
                  <Image
                    source={{ uri: match.user.primary_photo }}
                    style={styles.matchImage}
                  />
                ) : (
                  <View style={[styles.matchImage, styles.placeholderImage]}>
                    <Ionicons name="person" size={40} color={COLORS.text.muted} />
                  </View>
                )}
                <View style={styles.matchInfo}>
                  <Text style={styles.matchName}>{match.user.first_name}</Text>
                  <View style={styles.tierBadge}>
                    <Text style={[
                      styles.tierText,
                      { color: tierColors[match.tier as keyof typeof tierColors] }
                    ]}>
                      {match.tier.toUpperCase()}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>
    );
  };

  const renderVenuesTab = () => {
    return (
      <View style={styles.tabContent}>
        <TouchableOpacity
          testID="checkin-btn"
          style={styles.checkinButton}
        >
          <Ionicons name="location" size={24} color={COLORS.text.inverse} />
          <Text style={styles.checkinButtonText}>Check In Now</Text>
        </TouchableOpacity>
        
        <Text style={styles.sectionTitle}>Discover Nearby</Text>
        
        <View style={styles.venueCategories}>
          {['Bars', 'Restaurants', 'Coffee Shops', 'Parks', 'Events'].map((category) => (
            <TouchableOpacity
              testID={`venue-category-${category.toLowerCase().replace(' ', '-')}`}
              key={category}
              style={styles.categoryCard}
            >
              <Ionicons
                name={
                  category === 'Bars' ? 'wine' :
                  category === 'Restaurants' ? 'restaurant' :
                  category === 'Coffee Shops' ? 'cafe' :
                  category === 'Parks' ? 'leaf' : 'calendar'
                }
                size={32}
                color={COLORS.brand.primary}
              />
              <Text style={styles.categoryText}>{category}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  };

  const renderProfileTab = () => {
    return (
      <ScrollView style={styles.tabContent}>
        <View style={styles.profileHeader}>
          {user?.primary_photo ? (
            <Image
              source={{ uri: user.primary_photo }}
              style={styles.profileAvatar}
            />
          ) : (
            <View style={[styles.profileAvatar, styles.placeholderImage]}>
              <Ionicons name="person" size={60} color={COLORS.text.muted} />
            </View>
          )}
          <Text style={styles.profileNameLarge}>{user?.first_name}</Text>
          <Text style={styles.profileEmail}>{user?.email}</Text>
        </View>
        
        <Text style={styles.sectionTitle}>Your Metrics</Text>
        
        <View style={styles.metricsGrid}>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{metrics?.profile_views || 0}</Text>
            <Text style={styles.metricLabel}>Profile Views</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{metrics?.likes_received || 0}</Text>
            <Text style={styles.metricLabel}>Likes Received</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{metrics?.matches_possible || 0}</Text>
            <Text style={styles.metricLabel}>Possible Matches</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={[styles.metricValue, { color: COLORS.brand.secondary }]}>
              {metrics?.matches_spicy || 0}
            </Text>
            <Text style={styles.metricLabel}>Spicy Matches</Text>
          </View>
        </View>
        
        <View style={styles.ratioCard}>
          <Text style={styles.ratioTitle}>Conversion Rates</Text>
          <View style={styles.ratioRow}>
            <Text style={styles.ratioLabel}>Views → Likes</Text>
            <Text style={styles.ratioValue}>{metrics?.views_to_likes_ratio || 0}%</Text>
          </View>
          <View style={styles.ratioRow}>
            <Text style={styles.ratioLabel}>Likes → Spicy</Text>
            <Text style={styles.ratioValue}>{metrics?.likes_to_spicy_ratio || 0}%</Text>
          </View>
        </View>
        
        <TouchableOpacity testID="edit-profile-btn" style={styles.menuItem}>
          <Ionicons name="create-outline" size={24} color={COLORS.text.primary} />
          <Text style={styles.menuItemText}>Edit Profile</Text>
          <Ionicons name="chevron-forward" size={20} color={COLORS.text.muted} />
        </TouchableOpacity>
        
        <TouchableOpacity testID="verification-btn" style={styles.menuItem}>
          <Ionicons name="shield-checkmark-outline" size={24} color={COLORS.text.primary} />
          <Text style={styles.menuItemText}>Get Verified</Text>
          <Ionicons name="chevron-forward" size={20} color={COLORS.text.muted} />
        </TouchableOpacity>
        
        <TouchableOpacity testID="settings-btn" style={styles.menuItem}>
          <Ionicons name="settings-outline" size={24} color={COLORS.text.primary} />
          <Text style={styles.menuItemText}>Settings</Text>
          <Ionicons name="chevron-forward" size={20} color={COLORS.text.muted} />
        </TouchableOpacity>
        
        <TouchableOpacity
          testID="logout-btn"
          style={[styles.menuItem, styles.logoutButton]}
          onPress={logout}
        >
          <Ionicons name="log-out-outline" size={24} color={COLORS.status.error} />
          <Text style={[styles.menuItemText, { color: COLORS.status.error }]}>Log Out</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>HERE & NOW</Text>
        <TouchableOpacity testID="notifications-btn">
          <Ionicons name="notifications-outline" size={24} color={COLORS.text.primary} />
        </TouchableOpacity>
      </View>
      
      <View style={styles.mainContent}>
        {activeTab === 'discover' && renderDiscoverTab()}
        {activeTab === 'matches' && renderMatchesTab()}
        {activeTab === 'venues' && renderVenuesTab()}
        {activeTab === 'profile' && renderProfileTab()}
      </View>
      
      <View style={styles.tabBar}>
        <TouchableOpacity
          testID="tab-discover"
          style={[styles.tabItem, activeTab === 'discover' && styles.activeTab]}
          onPress={() => setActiveTab('discover')}
        >
          <Ionicons
            name={activeTab === 'discover' ? 'flame' : 'flame-outline'}
            size={24}
            color={activeTab === 'discover' ? COLORS.brand.primary : COLORS.text.muted}
          />
          <Text style={[styles.tabLabel, activeTab === 'discover' && styles.activeTabLabel]}>
            Discover
          </Text>
        </TouchableOpacity>
        
        <TouchableOpacity
          testID="tab-matches"
          style={[styles.tabItem, activeTab === 'matches' && styles.activeTab]}
          onPress={() => setActiveTab('matches')}
        >
          <Ionicons
            name={activeTab === 'matches' ? 'heart' : 'heart-outline'}
            size={24}
            color={activeTab === 'matches' ? COLORS.brand.primary : COLORS.text.muted}
          />
          <Text style={[styles.tabLabel, activeTab === 'matches' && styles.activeTabLabel]}>
            Matches
          </Text>
        </TouchableOpacity>
        
        <TouchableOpacity
          testID="tab-venues"
          style={[styles.tabItem, activeTab === 'venues' && styles.activeTab]}
          onPress={() => setActiveTab('venues')}
        >
          <Ionicons
            name={activeTab === 'venues' ? 'location' : 'location-outline'}
            size={24}
            color={activeTab === 'venues' ? COLORS.brand.primary : COLORS.text.muted}
          />
          <Text style={[styles.tabLabel, activeTab === 'venues' && styles.activeTabLabel]}>
            Venues
          </Text>
        </TouchableOpacity>
        
        <TouchableOpacity
          testID="tab-profile"
          style={[styles.tabItem, activeTab === 'profile' && styles.activeTab]}
          onPress={() => setActiveTab('profile')}
        >
          <Ionicons
            name={activeTab === 'profile' ? 'person' : 'person-outline'}
            size={24}
            color={activeTab === 'profile' ? COLORS.brand.primary : COLORS.text.muted}
          />
          <Text style={[styles.tabLabel, activeTab === 'profile' && styles.activeTabLabel]}>
            Profile
          </Text>
        </TouchableOpacity>
      </View>
      <StatusBar style="light" />
    </SafeAreaView>
  );
};

// ==================== MAIN APP ====================
export default function Index() {
  const [authScreen, setAuthScreen] = useState('welcome');

  return (
    <AuthProvider>
      <AppContent authScreen={authScreen} setAuthScreen={setAuthScreen} />
    </AuthProvider>
  );
}

const AppContent: React.FC<{
  authScreen: string;
  setAuthScreen: (screen: string) => void;
}> = ({ authScreen, setAuthScreen }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <View style={[styles.container, styles.centerContent]}>
        <ActivityIndicator size="large" color={COLORS.brand.primary} />
      </View>
    );
  }

  if (user) {
    return <MainApp />;
  }

  switch (authScreen) {
    case 'login':
      return <LoginScreen onNavigate={setAuthScreen} />;
    case 'register':
      return <RegisterScreen onNavigate={setAuthScreen} />;
    default:
      return <WelcomeScreen onNavigate={setAuthScreen} />;
  }
};

// ==================== STYLES ====================
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background.primary,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  
  // Welcome Screen
  welcomeContainer: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoContainer: {
    alignItems: 'center',
    marginBottom: 40,
  },
  logoEmber: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.brand.primary,
    letterSpacing: 4,
    textAlign: 'center',
  },
  logoTagline: {
    fontSize: 13,
    color: COLORS.text.secondary,
    letterSpacing: 1,
    marginTop: 8,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  welcomeImageContainer: {
    marginBottom: 40,
  },
  goldCircle: {
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: COLORS.background.secondary,
    borderWidth: 2,
    borderColor: COLORS.brand.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  welcomeTitle: {
    fontSize: 32,
    fontWeight: '700',
    color: COLORS.text.primary,
    marginBottom: 12,
    textAlign: 'center',
  },
  welcomeSubtitle: {
    fontSize: 16,
    color: COLORS.text.secondary,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 40,
    paddingHorizontal: 20,
  },
  
  // Buttons
  primaryButton: {
    backgroundColor: COLORS.brand.primary,
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 30,
    width: '100%',
    alignItems: 'center',
    marginBottom: 16,
    ...(Platform.OS === 'web' 
      ? { boxShadow: `0 4px 8px rgba(212,175,55,0.3)` } 
      : { shadowColor: COLORS.brand.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 }
    ),
  },
  primaryButtonText: {
    color: COLORS.text.inverse,
    fontSize: 18,
    fontWeight: '600',
  },
  secondaryButton: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: COLORS.borders.default,
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 30,
    width: '100%',
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: COLORS.text.primary,
    fontSize: 16,
    fontWeight: '500',
  },
  disabledButton: {
    opacity: 0.6,
  },
  
  // Auth Screens
  authContainer: {
    flexGrow: 1,
    padding: 24,
  },
  backButton: {
    marginBottom: 24,
  },
  authTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.text.primary,
    marginBottom: 8,
  },
  authSubtitle: {
    fontSize: 16,
    color: COLORS.text.secondary,
    marginBottom: 32,
  },
  inputContainer: {
    marginBottom: 20,
  },
  inputLabel: {
    fontSize: 14,
    color: COLORS.text.secondary,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  input: {
    backgroundColor: COLORS.background.secondary,
    borderWidth: 1,
    borderColor: COLORS.borders.default,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
    fontSize: 16,
    color: COLORS.text.primary,
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  eyeButton: {
    position: 'absolute',
    right: 16,
  },
  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 24,
  },
  divider: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.borders.default,
  },
  dividerText: {
    color: COLORS.text.muted,
    marginHorizontal: 16,
    fontSize: 14,
  },
  socialButtonsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginBottom: 24,
  },
  socialButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.background.secondary,
    borderWidth: 1,
    borderColor: COLORS.borders.default,
    justifyContent: 'center',
    alignItems: 'center',
  },
  linkButton: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  linkText: {
    color: COLORS.text.secondary,
    fontSize: 14,
  },
  linkTextHighlight: {
    color: COLORS.brand.primary,
    fontWeight: '600',
  },
  
  // Main App
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borders.default,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.brand.primary,
    letterSpacing: 2,
  },
  mainContent: {
    flex: 1,
  },
  
  // Discover Tab
  discoverContainer: {
    flex: 1,
    padding: 16,
  },
  swipeCard: {
    flex: 1,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: COLORS.background.secondary,
    marginBottom: 16,
  },
  profileImage: {
    width: '100%',
    height: '100%',
  },
  placeholderImage: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.background.tertiary,
  },
  cardOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 20,
    paddingBottom: 24,
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  verificationBadge: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginRight: 8,
  },
  metaBadge: {
    backgroundColor: 'rgba(66,103,178,0.2)',
  },
  badgeText: {
    color: COLORS.text.primary,
    fontSize: 12,
    marginLeft: 4,
  },
  profileName: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.text.primary,
    marginBottom: 4,
  },
  profileCaption: {
    fontSize: 16,
    color: COLORS.text.secondary,
    fontStyle: 'italic',
    marginBottom: 12,
  },
  conversationStarter: {
    backgroundColor: 'rgba(212,175,55,0.1)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  starterQuestion: {
    fontSize: 14,
    color: COLORS.brand.primary,
    fontWeight: '600',
    marginBottom: 4,
  },
  starterAnswer: {
    fontSize: 14,
    color: COLORS.text.primary,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  tag: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.borders.glass,
  },
  tagText: {
    color: COLORS.text.secondary,
    fontSize: 12,
    textTransform: 'capitalize',
  },
  distanceText: {
    color: COLORS.text.secondary,
    fontSize: 14,
  },
  swipeButtons: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 40,
    marginBottom: 8,
  },
  swipeButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
  },
  rejectButton: {
    borderColor: COLORS.status.error,
    backgroundColor: 'rgba(239,68,68,0.1)',
  },
  likeButton: {
    borderColor: COLORS.brand.primary,
    backgroundColor: 'rgba(212,175,55,0.1)',
  },
  swipesRemaining: {
    textAlign: 'center',
    color: COLORS.text.muted,
    fontSize: 14,
  },
  
  // Matches Tab
  tabContent: {
    flex: 1,
    padding: 16,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.text.primary,
    marginBottom: 16,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 60,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: COLORS.text.primary,
    marginTop: 16,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: COLORS.text.secondary,
    textAlign: 'center',
  },
  matchesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  matchCard: {
    width: (width - 44) / 2,
    borderRadius: 16,
    backgroundColor: COLORS.background.secondary,
    borderWidth: 2,
    overflow: 'hidden',
  },
  matchImage: {
    width: '100%',
    height: 180,
  },
  matchInfo: {
    padding: 12,
  },
  matchName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.text.primary,
    marginBottom: 4,
  },
  tierBadge: {
    alignSelf: 'flex-start',
  },
  tierText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  
  // Venues Tab
  checkinButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.brand.primary,
    paddingVertical: 16,
    borderRadius: 16,
    marginBottom: 24,
  },
  checkinButtonText: {
    color: COLORS.text.inverse,
    fontSize: 18,
    fontWeight: '600',
  },
  venueCategories: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  categoryCard: {
    width: (width - 44) / 2,
    backgroundColor: COLORS.background.secondary,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borders.default,
  },
  categoryText: {
    color: COLORS.text.primary,
    fontSize: 14,
    fontWeight: '500',
    marginTop: 12,
  },
  
  // Profile Tab
  profileHeader: {
    alignItems: 'center',
    paddingVertical: 24,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borders.default,
    marginBottom: 24,
  },
  profileAvatar: {
    width: 120,
    height: 120,
    borderRadius: 60,
    marginBottom: 16,
    borderWidth: 3,
    borderColor: COLORS.brand.primary,
  },
  profileNameLarge: {
    fontSize: 24,
    fontWeight: '700',
    color: COLORS.text.primary,
    marginBottom: 4,
  },
  profileEmail: {
    fontSize: 14,
    color: COLORS.text.secondary,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 24,
  },
  metricCard: {
    width: (width - 44) / 2,
    backgroundColor: COLORS.background.secondary,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borders.default,
  },
  metricValue: {
    fontSize: 32,
    fontWeight: '700',
    color: COLORS.brand.primary,
    marginBottom: 4,
  },
  metricLabel: {
    fontSize: 12,
    color: COLORS.text.secondary,
  },
  ratioCard: {
    backgroundColor: COLORS.background.secondary,
    borderRadius: 16,
    padding: 16,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: COLORS.borders.default,
  },
  ratioTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.text.primary,
    marginBottom: 12,
  },
  ratioRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  ratioLabel: {
    fontSize: 14,
    color: COLORS.text.secondary,
  },
  ratioValue: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.brand.primary,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background.secondary,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 8,
  },
  menuItemText: {
    flex: 1,
    fontSize: 16,
    color: COLORS.text.primary,
    marginLeft: 12,
  },
  logoutButton: {
    marginTop: 24,
    marginBottom: 32,
  },
  
  // Tab Bar
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.background.secondary,
    borderTopWidth: 1,
    borderTopColor: COLORS.borders.default,
    paddingBottom: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
  },
  activeTab: {},
  tabLabel: {
    fontSize: 10,
    color: COLORS.text.muted,
    marginTop: 4,
  },
  activeTabLabel: {
    color: COLORS.brand.primary,
  },
});

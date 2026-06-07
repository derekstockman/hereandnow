import React, { useState, useEffect, createContext, useContext, useRef } from 'react';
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
  Modal,
  FlatList,
  Switch,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import * as ExpoCamera from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { signInWithGoogle, signInWithApple, firebaseSignOut, SocialUser } from '../lib/firebase';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';
const { width, height } = Dimensions.get('window');

// Cross-platform storage helper
const storage = {
  async getItem(key: string): Promise<string | null> {
    if (Platform.OS === 'web') return AsyncStorage.getItem(key);
    return SecureStore.getItemAsync(key);
  },
  async setItem(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') return AsyncStorage.setItem(key, value);
    return SecureStore.setItemAsync(key, value);
  },
  async deleteItem(key: string): Promise<void> {
    if (Platform.OS === 'web') return AsyncStorage.removeItem(key);
    return SecureStore.deleteItemAsync(key);
  },
};


// ==================== PUSH NOTIFICATIONS ====================
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

async function registerForPushNotifications(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  if (!Device.isDevice) {
    console.log('Push notifications only work on physical devices');
    return null;
  }
  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      console.log('Push notification permission denied');
      return null;
    }
    const projectId =
      (Constants.expoConfig as any)?.extra?.eas?.projectId ||
      (Constants as any)?.easConfig?.projectId;
    const tokenResult = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    return tokenResult.data;
  } catch (e) {
    console.log('Push registration error:', e);
    return null;
  }
}

// ==================== COLORS ====================
const COLORS = {
  background: { primary: '#050505', secondary: '#121212', tertiary: '#1A1A1A' },
  brand: { primary: '#D4AF37', secondary: '#8B0000', accent: '#FFD700' },
  text: { primary: '#FFFFFF', secondary: '#A1A1AA', muted: '#71717A', inverse: '#000000' },
  borders: { default: '#27272A', active: '#D4AF37', glass: 'rgba(255, 255, 255, 0.1)' },
  status: { success: '#10B981', error: '#EF4444', warning: '#F59E0B' },
};

// Shadow helper for cross-platform
const shadow = (color: string, opacity: number = 0.3) => 
  Platform.OS === 'web'
    ? { boxShadow: `0 4px 8px rgba(212,175,55,${opacity})` }
    : { shadowColor: color, shadowOffset: { width: 0, height: 4 }, shadowOpacity: opacity, shadowRadius: 8, elevation: 4 };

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
  loginWithGoogle: () => Promise<void>;
  loginWithApple: () => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (data: Partial<User>) => void;
  refreshUser: () => Promise<void>;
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
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const response = await fetch(`${BACKEND_URL}/api${endpoint}`, { ...options, headers });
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

  useEffect(() => { loadStoredAuth(); }, []);

  const loadStoredAuth = async () => {
    try {
      const storedToken = await storage.getItem('authToken');
      if (storedToken) {
        setToken(storedToken);
        const userData = await api.request('/users/me', {}, storedToken);
        setUser(userData);
      }
    } catch {
      await storage.deleteItem('authToken');
    } finally {
      setLoading(false);
    }
  };

  const login = async (email: string, password: string) => {
    const response = await api.request('/auth/login', {
      method: 'POST', body: JSON.stringify({ email, password }),
    });
    await storage.setItem('authToken', response.token);
    setToken(response.token);
    setUser(response.user);
  };

  const register = async (email: string, password: string, firstName: string) => {
    const response = await api.request('/auth/register', {
      method: 'POST', body: JSON.stringify({ email, password, first_name: firstName }),
    });
    await storage.setItem('authToken', response.token);
    setToken(response.token);
    setUser(response.user);
  };

  const loginWithGoogle = async () => {
    const socialUser: SocialUser = await signInWithGoogle();
    const response = await api.request('/auth/google', {
      method: 'POST',
      body: JSON.stringify({
        email: socialUser.email,
        first_name: socialUser.first_name,
        last_name: socialUser.last_name,
        photo_url: socialUser.photo_url,
        firebase_uid: socialUser.firebase_uid,
        id_token: socialUser.id_token,
        provider: 'google',
      }),
    });
    await storage.setItem('authToken', response.token);
    setToken(response.token);
    setUser(response.user);
  };

  const loginWithApple = async () => {
    const socialUser: SocialUser = await signInWithApple();
    const response = await api.request('/auth/apple', {
      method: 'POST',
      body: JSON.stringify({
        email: socialUser.email,
        first_name: socialUser.first_name,
        last_name: socialUser.last_name,
        photo_url: socialUser.photo_url,
        firebase_uid: socialUser.firebase_uid,
        id_token: socialUser.id_token,
        provider: 'apple',
      }),
    });
    await storage.setItem('authToken', response.token);
    setToken(response.token);
    setUser(response.user);
  };

  const logout = async () => {
    await firebaseSignOut();
    await storage.deleteItem('authToken');
    setToken(null);
    setUser(null);
  };

  const updateUser = (data: Partial<User>) => {
    if (user) setUser({ ...user, ...data });
  };

  const refreshUser = async () => {
    if (token) {
      try {
        const userData = await api.request('/users/me', {}, token);
        setUser(userData);
      } catch (e) { console.log('refresh failed', e); }
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, loginWithGoogle, loginWithApple, logout, updateUser, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
};

// ==================== WELCOME / AUTH SCREENS ====================
const WelcomeScreen: React.FC<{ onNavigate: (s: string) => void }> = ({ onNavigate }) => (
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
      <Text style={styles.welcomeSubtitle}>Premium dating for those who expect more.</Text>
      <TouchableOpacity testID="get-started-btn" style={styles.primaryButton} onPress={() => onNavigate('register')}>
        <Text style={styles.primaryButtonText}>Get Started</Text>
      </TouchableOpacity>
      <TouchableOpacity testID="login-btn" style={styles.secondaryButton} onPress={() => onNavigate('login')}>
        <Text style={styles.secondaryButtonText}>I already have an account</Text>
      </TouchableOpacity>
    </View>
    <StatusBar style="light" />
  </SafeAreaView>
);

const LoginScreen: React.FC<{ onNavigate: (s: string) => void }> = ({ onNavigate }) => {
  const { login, loginWithGoogle, loginWithApple } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<string | null>(null);

  const handleLogin = async () => {
    if (!email || !password) { Alert.alert('Error', 'Please fill all fields'); return; }
    setLoading(true);
    try { await login(email, password); }
    catch (e: any) { Alert.alert('Login Failed', e.message); }
    finally { setLoading(false); }
  };

  const handleGoogle = async () => {
    setSocialLoading('google');
    try { await loginWithGoogle(); }
    catch (e: any) { Alert.alert('Google Sign-In Failed', e.message || 'Unable to sign in with Google'); }
    finally { setSocialLoading(null); }
  };

  const handleApple = async () => {
    setSocialLoading('apple');
    try { await loginWithApple(); }
    catch (e: any) { Alert.alert('Apple Sign-In Failed', e.message || 'Unable to sign in with Apple'); }
    finally { setSocialLoading(null); }
  };

  const handleBiometric = async () => {
    const hasHw = await LocalAuthentication.hasHardwareAsync();
    if (!hasHw) { Alert.alert('Biometric', 'Not available on this device'); return; }
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Login to Here and Now' });
    if (result.success) Alert.alert('Success', 'Please enter your credentials to complete sign in.');
  };

  const handleMetaLogin = () => {
    Alert.alert('Meta Login', 'Redirecting to Meta OAuth. In production, this opens Facebook OAuth flow using App ID 602501115970826.');
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.authContainer}>
          <TouchableOpacity testID="back-btn" style={styles.backButton} onPress={() => onNavigate('welcome')}>
            <Ionicons name="arrow-back" size={24} color={COLORS.text.primary} />
          </TouchableOpacity>
          <Text style={styles.authTitle}>Welcome Back</Text>
          <Text style={styles.authSubtitle}>Sign in to continue your journey</Text>

          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Email</Text>
            <TextInput testID="email-input" style={styles.input} placeholder="Enter your email"
              placeholderTextColor={COLORS.text.muted} value={email} onChangeText={setEmail}
              keyboardType="email-address" autoCapitalize="none" />
          </View>
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Password</Text>
            <TextInput testID="password-input" style={styles.input} placeholder="Enter password"
              placeholderTextColor={COLORS.text.muted} value={password} onChangeText={setPassword} secureTextEntry />
          </View>

          <TouchableOpacity testID="login-submit-btn" style={[styles.primaryButton, loading && styles.disabledButton]}
            onPress={handleLogin} disabled={loading}>
            {loading ? <ActivityIndicator color={COLORS.text.inverse} /> : <Text style={styles.primaryButtonText}>Sign In</Text>}
          </TouchableOpacity>

          <View style={styles.dividerContainer}>
            <View style={styles.divider} /><Text style={styles.dividerText}>or continue with</Text><View style={styles.divider} />
          </View>

          <View style={styles.socialButtonsContainer}>
            <TouchableOpacity testID="google-login-btn" style={styles.socialButton}
              onPress={handleGoogle} disabled={socialLoading !== null}>
              {socialLoading === 'google' ? <ActivityIndicator color={COLORS.brand.primary} /> : <Ionicons name="logo-google" size={24} color={COLORS.text.primary} />}
            </TouchableOpacity>
            <TouchableOpacity testID="apple-login-btn" style={styles.socialButton}
              onPress={handleApple} disabled={socialLoading !== null}>
              {socialLoading === 'apple' ? <ActivityIndicator color={COLORS.brand.primary} /> : <Ionicons name="logo-apple" size={24} color={COLORS.text.primary} />}
            </TouchableOpacity>
            <TouchableOpacity testID="meta-login-btn" style={[styles.socialButton, { borderColor: '#4267B2' }]}
              onPress={handleMetaLogin}>
              <Ionicons name="logo-facebook" size={24} color="#4267B2" />
            </TouchableOpacity>
            <TouchableOpacity testID="biometric-login-btn" style={styles.socialButton} onPress={handleBiometric}>
              <Ionicons name="finger-print" size={24} color={COLORS.text.primary} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity testID="register-link" style={styles.linkButton} onPress={() => onNavigate('register')}>
            <Text style={styles.linkText}>Don't have an account? <Text style={styles.linkTextHighlight}>Sign Up</Text></Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
      <StatusBar style="light" />
    </SafeAreaView>
  );
};

const RegisterScreen: React.FC<{ onNavigate: (s: string) => void }> = ({ onNavigate }) => {
  const { register } = useAuth();
  const [firstName, setFirstName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRegister = async () => {
    if (!firstName || !email || !password) { Alert.alert('Error', 'Please fill all fields'); return; }
    if (password.length < 6) { Alert.alert('Error', 'Password must be 6+ chars'); return; }
    setLoading(true);
    try { await register(email, password, firstName); }
    catch (e: any) { Alert.alert('Registration Failed', e.message); }
    finally { setLoading(false); }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.authContainer}>
          <TouchableOpacity testID="back-btn" style={styles.backButton} onPress={() => onNavigate('welcome')}>
            <Ionicons name="arrow-back" size={24} color={COLORS.text.primary} />
          </TouchableOpacity>
          <Text style={styles.authTitle}>Create Account</Text>
          <Text style={styles.authSubtitle}>Start finding love here and now</Text>

          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>First Name</Text>
            <TextInput testID="firstname-input" style={styles.input} placeholder="Your first name"
              placeholderTextColor={COLORS.text.muted} value={firstName} onChangeText={setFirstName} />
          </View>
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Email</Text>
            <TextInput testID="email-input" style={styles.input} placeholder="you@example.com"
              placeholderTextColor={COLORS.text.muted} value={email} onChangeText={setEmail}
              keyboardType="email-address" autoCapitalize="none" />
          </View>
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Password</Text>
            <TextInput testID="password-input" style={styles.input} placeholder="Create a password"
              placeholderTextColor={COLORS.text.muted} value={password} onChangeText={setPassword} secureTextEntry />
          </View>

          <TouchableOpacity testID="register-submit-btn" style={[styles.primaryButton, loading && styles.disabledButton]}
            onPress={handleRegister} disabled={loading}>
            {loading ? <ActivityIndicator color={COLORS.text.inverse} /> : <Text style={styles.primaryButtonText}>Create Account</Text>}
          </TouchableOpacity>

          <TouchableOpacity testID="login-link" style={styles.linkButton} onPress={() => onNavigate('login')}>
            <Text style={styles.linkText}>Already have an account? <Text style={styles.linkTextHighlight}>Sign In</Text></Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
      <StatusBar style="light" />
    </SafeAreaView>
  );
};

// ==================== PROFILE EDITOR (30 FIELDS) ====================
const MEMBER_TYPES = [
  { id: 'gamer', label: '🎮 Gamer' },
  { id: 'workout_junkie', label: '💪 Workout Junkie' },
  { id: 'avid_reader', label: '📚 Avid Reader' },
  { id: 'world_traveler', label: '✈️ World Traveler' },
  { id: 'foodie', label: '🍴 Foodie' },
  { id: 'music_lover', label: '🎵 Music Lover' },
  { id: 'outdoor_adventurer', label: '🏔️ Outdoor Adventurer' },
  { id: 'creative_artist', label: '🎨 Creative Artist' },
  { id: 'tech_enthusiast', label: '💻 Tech Enthusiast' },
  { id: 'movie_buff', label: '🎬 Movie Buff' },
];

const CAPTIONS = [
  { id: 'me heading to the gym', label: 'Me heading to the gym' },
  { id: 'me getting comfy for some binging', label: 'Me getting comfy for some binging' },
  { id: 'me everyday running errands', label: 'Me everyday running errands' },
];

const ProfileEditorScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { user, token, refreshUser } = useAuth();
  const [saving, setSaving] = useState(false);
  const [conversationStarters, setConversationStarters] = useState<string[]>([]);
  const [form, setForm] = useState<any>({
    first_name: user?.first_name || '',
    last_name: user?.last_name || '',
    age: user?.age?.toString() || '',
    gender: user?.gender || '',
    looking_for: user?.looking_for || '',
    height: user?.height || '',
    body_type: user?.body_type || '',
    ethnicity: user?.ethnicity || '',
    religion: user?.religion || '',
    education: user?.education || '',
    occupation: user?.occupation || '',
    company: user?.company || '',
    income_range: user?.income_range || '',
    bio: user?.bio || '',
    favorite_music: user?.favorite_music || '',
    favorite_movies: user?.favorite_movies || '',
    favorite_books: user?.favorite_books || '',
    favorite_foods: user?.favorite_foods || '',
    zodiac_sign: user?.zodiac_sign || '',
    drinking: user?.drinking || '',
    smoking: user?.smoking || '',
    kids: user?.kids || '',
    pets: user?.pets || '',
    relationship_goal: user?.relationship_goal || '',
    walking_speed: user?.walking_speed?.toString() || '',
    running_speed: user?.running_speed?.toString() || '',
    fitness_level: user?.fitness_level || '',
    caption_type: user?.caption_type || 'me everyday running errands',
    conversation_question: user?.conversation_starter?.question || '',
    conversation_answer: user?.conversation_starter?.answer || '',
    primary_photo: user?.primary_photo || '',
    additional_photos: Array.isArray(user?.additional_photos) ? user.additional_photos : [],
    member_types: user?.member_types || [],
  });

  useEffect(() => {
    api.request('/conversation-starters', {}, token).then(d => setConversationStarters(d.questions || []));
  }, [token]);

  const pickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permission needed', 'Grant photo library access'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.5, base64: true, allowsEditing: true, aspect: [1, 1],
    });
    if (!result.canceled && result.assets[0]) {
      setForm({ ...form, primary_photo: `data:image/jpeg;base64,${result.assets[0].base64}` });
    }
  };

  const addAdditionalPhoto = async () => {
    if ((form.additional_photos || []).length >= 3) {
      Alert.alert('Max 3 photos', 'You can upload up to 3 additional photos for Tier 2');
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permission needed', 'Grant photo library access'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.5, base64: true, allowsEditing: true, aspect: [1, 1],
    });
    if (!result.canceled && result.assets[0]) {
      const newPhoto = `data:image/jpeg;base64,${result.assets[0].base64}`;
      setForm({ ...form, additional_photos: [...(form.additional_photos || []), newPhoto] });
    }
  };

  const removeAdditionalPhoto = (idx: number) => {
    const next = [...(form.additional_photos || [])];
    next.splice(idx, 1);
    setForm({ ...form, additional_photos: next });
  };

  const movePhoto = (idx: number, dir: -1 | 1) => {
    const next = [...(form.additional_photos || [])];
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= next.length) return;
    [next[idx], next[newIdx]] = [next[newIdx], next[idx]];
    setForm({ ...form, additional_photos: next });
  };


  const toggleMemberType = (type: string) => {
    const current = form.member_types || [];
    setForm({
      ...form,
      member_types: current.includes(type) ? current.filter((t: string) => t !== type) : [...current, type],
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: any = { ...form };
      if (payload.age) payload.age = parseInt(payload.age);
      if (payload.walking_speed) payload.walking_speed = parseFloat(payload.walking_speed);
      if (payload.running_speed) payload.running_speed = parseFloat(payload.running_speed);
      if (form.conversation_question) {
        payload.conversation_starter = { question: form.conversation_question, answer: form.conversation_answer || '' };
      }
      delete payload.conversation_question;
      delete payload.conversation_answer;

      await api.request('/users/me', { method: 'PUT', body: JSON.stringify(payload) }, token);
      await refreshUser();
      Alert.alert('Saved', 'Profile updated successfully');
      onClose();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  const renderField = (label: string, key: string, opts: any = {}) => (
    <View style={styles.inputContainer} key={key}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        testID={`field-${key}`}
        style={[styles.input, opts.multiline && { height: 100, textAlignVertical: 'top' }]}
        placeholder={opts.placeholder || label}
        placeholderTextColor={COLORS.text.muted}
        value={form[key]}
        onChangeText={(v) => setForm({ ...form, [key]: v })}
        keyboardType={opts.keyboardType || 'default'}
        multiline={opts.multiline}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.modalHeader}>
        <TouchableOpacity testID="close-editor-btn" onPress={onClose}>
          <Ionicons name="close" size={28} color={COLORS.text.primary} />
        </TouchableOpacity>
        <Text style={styles.modalTitle}>Edit Profile</Text>
        <TouchableOpacity testID="save-profile-btn" onPress={handleSave} disabled={saving}>
          {saving ? <ActivityIndicator color={COLORS.brand.primary} /> : <Text style={styles.saveText}>Save</Text>}
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {/* Photo */}
        <Text style={styles.sectionHeader}>Primary Photo</Text>
        <TouchableOpacity testID="upload-photo-btn" style={styles.photoUpload} onPress={pickImage}>
          {form.primary_photo ? (
            <Image source={{ uri: form.primary_photo }} style={styles.uploadedPhoto} />
          ) : (
            <View style={styles.photoPlaceholder}>
              <Ionicons name="camera" size={40} color={COLORS.brand.primary} />
              <Text style={styles.photoPlaceholderText}>Tap to upload photo</Text>
            </View>
          )}
        </TouchableOpacity>

        {/* Additional Photos (Tier 2 unlock) */}
        <Text style={styles.sectionHeader}>Additional Photos</Text>
        <Text style={styles.sectionHint}>Unlocked when you upgrade to Possible tier. Up to 3 photos.</Text>
        <View style={styles.additionalPhotosGrid}>
          {(form.additional_photos || []).map((photo: string, idx: number) => (
            <View key={idx} style={styles.additionalPhotoWrap} testID={`additional-photo-${idx}`}>
              <Image source={{ uri: photo }} style={styles.additionalPhotoImg} />
              <TouchableOpacity
                testID={`remove-photo-${idx}`}
                style={styles.photoRemoveBtn}
                onPress={() => removeAdditionalPhoto(idx)}>
                <Ionicons name="close" size={18} color={COLORS.text.primary} />
              </TouchableOpacity>
              <View style={styles.photoReorderBar}>
                <TouchableOpacity
                  testID={`photo-move-left-${idx}`}
                  style={[styles.photoReorderBtn, idx === 0 && styles.photoReorderDisabled]}
                  onPress={() => movePhoto(idx, -1)}
                  disabled={idx === 0}>
                  <Ionicons name="chevron-back" size={16} color={COLORS.text.primary} />
                </TouchableOpacity>
                <Text style={styles.photoOrderNum}>{idx + 1}</Text>
                <TouchableOpacity
                  testID={`photo-move-right-${idx}`}
                  style={[styles.photoReorderBtn, idx === (form.additional_photos.length - 1) && styles.photoReorderDisabled]}
                  onPress={() => movePhoto(idx, 1)}
                  disabled={idx === (form.additional_photos.length - 1)}>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.text.primary} />
                </TouchableOpacity>
              </View>
            </View>
          ))}
          {(form.additional_photos || []).length < 3 && (
            <TouchableOpacity
              testID="add-additional-photo-btn"
              style={[styles.additionalPhotoWrap, styles.addPhotoPlaceholder]}
              onPress={addAdditionalPhoto}>
              <Ionicons name="add" size={36} color={COLORS.brand.primary} />
              <Text style={styles.addPhotoText}>Add Photo</Text>
            </TouchableOpacity>
          )}
        </View>


        {/* Caption */}
        <Text style={styles.sectionHeader}>Your Caption</Text>
        {CAPTIONS.map(cap => (
          <TouchableOpacity
            key={cap.id}
            testID={`caption-${cap.id.replace(/ /g, '-')}`}
            style={[styles.optionRow, form.caption_type === cap.id && styles.optionRowActive]}
            onPress={() => setForm({ ...form, caption_type: cap.id })}
          >
            <Text style={[styles.optionText, form.caption_type === cap.id && styles.optionTextActive]}>
              {cap.label}
            </Text>
            {form.caption_type === cap.id && <Ionicons name="checkmark-circle" size={22} color={COLORS.brand.primary} />}
          </TouchableOpacity>
        ))}

        {/* Conversation Starter */}
        <Text style={styles.sectionHeader}>Conversation Starter</Text>
        <Text style={styles.sectionHint}>Pick a question and answer it</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
          {conversationStarters.map(q => (
            <TouchableOpacity
              key={q}
              style={[styles.chip, form.conversation_question === q && styles.chipActive]}
              onPress={() => setForm({ ...form, conversation_question: q })}
            >
              <Text style={[styles.chipText, form.conversation_question === q && styles.chipTextActive]}>
                {q.length > 30 ? q.substring(0, 30) + '...' : q}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        {renderField('Your Answer', 'conversation_answer', { multiline: true })}

        {/* Member Types */}
        <Text style={styles.sectionHeader}>I am a...</Text>
        <View style={styles.tagsGrid}>
          {MEMBER_TYPES.map(t => (
            <TouchableOpacity
              key={t.id}
              testID={`membertype-${t.id}`}
              style={[styles.memberTag, form.member_types.includes(t.id) && styles.memberTagActive]}
              onPress={() => toggleMemberType(t.id)}
            >
              <Text style={[styles.memberTagText, form.member_types.includes(t.id) && styles.memberTagTextActive]}>
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Basic Info */}
        <Text style={styles.sectionHeader}>Basic Info</Text>
        {renderField('First Name', 'first_name')}
        {renderField('Last Name', 'last_name')}
        {renderField('Age', 'age', { keyboardType: 'numeric' })}
        {renderField('Gender', 'gender')}
        {renderField('Looking For', 'looking_for')}
        {renderField('Height', 'height', { placeholder: "e.g. 5'10\"" })}
        {renderField('Body Type', 'body_type')}
        {renderField('Ethnicity', 'ethnicity')}
        {renderField('Religion', 'religion')}

        {/* Work & Education */}
        <Text style={styles.sectionHeader}>Work & Education</Text>
        {renderField('Education', 'education')}
        {renderField('Occupation', 'occupation')}
        {renderField('Company', 'company')}
        {renderField('Income Range', 'income_range')}

        {/* Lifestyle */}
        <Text style={styles.sectionHeader}>Lifestyle</Text>
        {renderField('Drinking', 'drinking', { placeholder: 'Never / Occasionally / Often' })}
        {renderField('Smoking', 'smoking', { placeholder: 'Never / Sometimes / Yes' })}
        {renderField('Kids', 'kids', { placeholder: 'None / Have / Want' })}
        {renderField('Pets', 'pets')}
        {renderField('Zodiac Sign', 'zodiac_sign')}
        {renderField('Relationship Goal', 'relationship_goal')}

        {/* Fitness */}
        <Text style={styles.sectionHeader}>Fitness & Activity</Text>
        {renderField('Fitness Level', 'fitness_level')}
        {renderField('Walking Speed (mph)', 'walking_speed', { keyboardType: 'numeric' })}
        {renderField('Running Speed (mph)', 'running_speed', { keyboardType: 'numeric' })}

        {/* Favorites */}
        <Text style={styles.sectionHeader}>Favorites</Text>
        {renderField('Favorite Music', 'favorite_music')}
        {renderField('Favorite Movies', 'favorite_movies')}
        {renderField('Favorite Books', 'favorite_books')}
        {renderField('Favorite Foods', 'favorite_foods')}

        {/* Bio */}
        <Text style={styles.sectionHeader}>About You</Text>
        {renderField('Bio', 'bio', { multiline: true })}
      </ScrollView>
    </SafeAreaView>
  );
};

// ==================== VERIFICATION SCREEN ====================
const VerificationScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { token, refreshUser, user } = useAuth();
  const [idPhoto, setIdPhoto] = useState<string | null>(null);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraPerm, requestCameraPerm] = ExpoCamera.useCameraPermissions();
  const cameraRef = useRef<any>(null);
  const [capturing, setCapturing] = useState(false);

  // ID photo: pick from gallery OR camera (people typically photograph an ID, not selfie it)
  const pickIdPhoto = async () => {
    Alert.alert('ID Photo', 'How would you like to add your ID?', [
      { text: 'Take Photo', onPress: async () => {
          const perm = await ImagePicker.requestCameraPermissionsAsync();
          if (!perm.granted) { Alert.alert('Permission needed', 'Grant camera access'); return; }
          const r = await ImagePicker.launchCameraAsync({ quality: 0.5, base64: true, allowsEditing: true });
          if (!r.canceled && r.assets[0]) setIdPhoto(`data:image/jpeg;base64,${r.assets[0].base64}`);
        }
      },
      { text: 'Choose from Gallery', onPress: async () => {
          const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!perm.granted) { Alert.alert('Permission needed', 'Grant photo library access'); return; }
          const r = await ImagePicker.launchImageLibraryAsync({ quality: 0.5, base64: true, allowsEditing: true });
          if (!r.canceled && r.assets[0]) setIdPhoto(`data:image/jpeg;base64,${r.assets[0].base64}`);
        }
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  // Selfie: REAL-TIME camera capture (front-facing)
  const openSelfieCamera = async () => {
    if (!cameraPerm?.granted) {
      const res = await requestCameraPerm();
      if (!res.granted) {
        Alert.alert('Camera needed', 'We need camera access to verify your identity in real time.');
        return;
      }
    }
    setCameraOpen(true);
  };

  const captureSelfie = async () => {
    if (!cameraRef.current) return;
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.5, base64: true, skipProcessing: true });
      if (photo?.base64) {
        setSelfie(`data:image/jpeg;base64,${photo.base64}`);
        setCameraOpen(false);
      }
    } catch (e: any) {
      Alert.alert('Capture failed', e.message || 'Try again');
    } finally {
      setCapturing(false);
    }
  };

  const handleSubmit = async () => {
    if (!idPhoto || !selfie) { Alert.alert('Both photos required'); return; }
    setSubmitting(true);
    try {
      await api.request('/verify/id', {
        method: 'POST',
        body: JSON.stringify({ id_photo: idPhoto, selfie_photo: selfie }),
      }, token);
      await refreshUser();
      Alert.alert('Submitted!', 'Your verification is now pending admin review. You\u2019ll get a badge once approved.');
      onClose();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleMetaVerify = async () => {
    Alert.alert(
      'Meta Verification',
      'This will open Facebook OAuth. For demo, tap OK to simulate verified check.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'OK', onPress: async () => {
            setSubmitting(true);
            try {
              await api.request('/verify/meta', {
                method: 'POST',
                body: JSON.stringify({ access_token: 'demo_meta_token' }),
              }, token);
              await refreshUser();
              Alert.alert('Meta Check', 'Account verification checked');
            } catch (e: any) {
              Alert.alert('Not Verified', 'Your Meta account is not verified, or OAuth needs real token');
            } finally { setSubmitting(false); }
          }
        }
      ]
    );
  };

  const status = user?.verification_status;
  const statusMeta = (() => {
    if (status === 'verified') return { label: '\u2713 ID Verified', color: COLORS.status.success, icon: 'checkmark-circle' };
    if (status === 'meta_verified') return { label: '\u2713 Meta Verified', color: COLORS.status.success, icon: 'checkmark-circle' };
    if (status === 'pending') return { label: 'Pending Review', color: COLORS.status.warning, icon: 'time' };
    if (status === 'rejected') return { label: 'Rejected — please re-submit', color: COLORS.status.error, icon: 'close-circle' };
    return { label: 'Unverified', color: COLORS.text.muted, icon: 'shield-outline' };
  })();
  const isLocked = status === 'verified' || status === 'meta_verified' || status === 'pending';

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.modalHeader}>
        <TouchableOpacity testID="close-verify-btn" onPress={onClose}>
          <Ionicons name="close" size={28} color={COLORS.text.primary} />
        </TouchableOpacity>
        <Text style={styles.modalTitle}>Get Verified</Text>
        <View style={{ width: 28 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: 20 }}>
        <View style={styles.verifyCard}>
          <Ionicons name={statusMeta.icon as any} size={48} color={statusMeta.color} />
          <Text style={styles.verifyTitle}>Current Status</Text>
          <Text style={[styles.verifyStatus, { color: statusMeta.color }]}>
            {statusMeta.label}
          </Text>
        </View>

        <Text style={styles.sectionHeader}>Photo ID Verification</Text>
        <Text style={styles.sectionHint}>
          We compare your live selfie with the photo on your ID. Submission stays pending until an admin reviews it.
        </Text>

        <View style={styles.verifyPhotoRow}>
          {/* ID Photo */}
          <TouchableOpacity testID="pick-id-btn" style={styles.verifyPhotoBox}
            onPress={pickIdPhoto} disabled={isLocked}>
            {idPhoto ? (
              <Image source={{ uri: idPhoto }} style={styles.verifyPhoto} />
            ) : (
              <>
                <Ionicons name="card" size={36} color={COLORS.brand.primary} />
                <Text style={styles.verifyPhotoLabel}>ID Photo</Text>
                <Text style={styles.verifyPhotoSub}>Tap to upload</Text>
              </>
            )}
          </TouchableOpacity>
          {/* Selfie via real-time camera */}
          <TouchableOpacity testID="pick-selfie-btn" style={styles.verifyPhotoBox}
            onPress={openSelfieCamera} disabled={isLocked}>
            {selfie ? (
              <>
                <Image source={{ uri: selfie }} style={styles.verifyPhoto} />
                <View style={styles.liveBadge}><Text style={styles.liveBadgeText}>LIVE</Text></View>
              </>
            ) : (
              <>
                <Ionicons name="camera" size={36} color={COLORS.brand.primary} />
                <Text style={styles.verifyPhotoLabel}>Live Selfie</Text>
                <Text style={styles.verifyPhotoSub}>Tap to capture</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {isLocked && status === 'pending' ? (
          <View style={styles.pendingBox}>
            <Ionicons name="hourglass" size={20} color={COLORS.status.warning} />
            <Text style={styles.pendingBoxText}>Your submission is being reviewed. You\u2019ll be notified.</Text>
          </View>
        ) : null}

        <TouchableOpacity
          testID="submit-verify-btn"
          style={[styles.primaryButton, (!idPhoto || !selfie || submitting || isLocked) && styles.disabledButton]}
          onPress={handleSubmit}
          disabled={!idPhoto || !selfie || submitting || isLocked}
        >
          {submitting ? <ActivityIndicator color={COLORS.text.inverse} /> : (
            <Text style={styles.primaryButtonText}>
              {status === 'rejected' ? 'Resubmit for Review' : 'Submit for Review'}
            </Text>
          )}
        </TouchableOpacity>

        <View style={styles.dividerContainer}>
          <View style={styles.divider} /><Text style={styles.dividerText}>or</Text><View style={styles.divider} />
        </View>

        <Text style={styles.sectionHeader}>Meta Verified</Text>
        <Text style={styles.sectionHint}>If you have Meta Verified on Facebook, link your account for an instant badge.</Text>

        <TouchableOpacity
          testID="meta-verify-btn"
          style={[styles.primaryButton, { backgroundColor: '#4267B2' }]}
          onPress={handleMetaVerify}
        >
          <Ionicons name="logo-facebook" size={20} color="#fff" />
          <Text style={[styles.primaryButtonText, { color: '#fff', marginLeft: 8 }]}>Verify with Meta</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Live Selfie Camera Modal */}
      <Modal visible={cameraOpen} animationType="slide" presentationStyle="fullScreen">
        <View style={styles.cameraScreen}>
          {Platform.OS === 'web' ? (
            <View style={styles.cameraFallback}>
              <Ionicons name="videocam-off" size={64} color={COLORS.text.muted} />
              <Text style={styles.cameraFallbackTitle}>Live camera works on mobile</Text>
              <Text style={styles.cameraFallbackSub}>
                On the web preview we can&apos;t access your front camera. Open the app on your phone (Expo Go) to capture a real-time selfie. For now, you can pick a photo from your library.
              </Text>
              <TouchableOpacity
                testID="web-fallback-pick-selfie"
                style={[styles.primaryButton, { marginTop: 16 }]}
                onPress={async () => {
                  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
                  if (!perm.granted) { Alert.alert('Permission needed'); return; }
                  const r = await ImagePicker.launchImageLibraryAsync({ quality: 0.5, base64: true, allowsEditing: true });
                  if (!r.canceled && r.assets[0]) {
                    setSelfie(`data:image/jpeg;base64,${r.assets[0].base64}`);
                    setCameraOpen(false);
                  }
                }}>
                <Text style={styles.primaryButtonText}>Choose from Library</Text>
              </TouchableOpacity>
              <TouchableOpacity style={{ marginTop: 14 }} onPress={() => setCameraOpen(false)}>
                <Text style={{ color: COLORS.text.muted }}>Cancel</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <ExpoCamera.CameraView
                ref={cameraRef}
                style={styles.cameraView}
                facing="front"
              />
              {/* Overlay frame guide */}
              <View pointerEvents="none" style={styles.cameraOverlay}>
                <View style={styles.cameraOval} />
                <Text style={styles.cameraHint}>Center your face in the oval</Text>
              </View>
              {/* Controls */}
              <View style={styles.cameraControls}>
                <TouchableOpacity testID="cancel-camera-btn" onPress={() => setCameraOpen(false)} style={styles.cameraCancelBtn}>
                  <Ionicons name="close" size={28} color="#fff" />
                </TouchableOpacity>
                <TouchableOpacity testID="capture-selfie-btn" onPress={captureSelfie} style={styles.cameraShutter} disabled={capturing}>
                  {capturing ? <ActivityIndicator color="#000" /> : <View style={styles.cameraShutterInner} />}
                </TouchableOpacity>
                <View style={{ width: 50 }} />
              </View>
            </>
          )}
        </View>
      </Modal>
    </SafeAreaView>
  );
};

// ==================== VENUE / CHECK-IN SCREEN ====================
const VenueCheckInScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { token, user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [venues, setVenues] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [category, setCategory] = useState('coffee_shop');
  const [userLocation, setUserLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [activeCheckin, setActiveCheckin] = useState<any>(null);
  const [tab, setTab] = useState<'venues' | 'events'>('venues');

  const categories = [
    { id: 'coffee_shop', label: 'Coffee', icon: 'cafe' },
    { id: 'bar', label: 'Bars', icon: 'wine' },
    { id: 'restaurant', label: 'Dining', icon: 'restaurant' },
    { id: 'park', label: 'Parks', icon: 'leaf' },
    { id: 'athletic_field', label: 'Athletic', icon: 'fitness' },
    { id: 'shopping_mall', label: 'Shopping', icon: 'bag' },
    { id: 'amusement_park', label: 'Fun', icon: 'happy' },
    { id: 'concert_venue', label: 'Concerts', icon: 'musical-notes' },
  ];

  useEffect(() => { loadData(); }, [category]);

  const loadData = async () => {
    setLoading(true);
    try {
      let loc = user?.location ? { lat: user.location.latitude, lon: user.location.longitude } : null;
      if (Platform.OS !== 'web') {
        try {
          const perm = await Location.requestForegroundPermissionsAsync();
          if (perm.status === 'granted') {
            const pos = await Location.getCurrentPositionAsync({});
            loc = { lat: pos.coords.latitude, lon: pos.coords.longitude };
          }
        } catch { }
      }
      if (!loc) loc = { lat: 40.7128, lon: -74.0060 };  // fallback NYC
      setUserLocation(loc);

      const [venuesRes, eventsRes, activeRes] = await Promise.all([
        api.request(`/venues/nearby?latitude=${loc.lat}&longitude=${loc.lon}&radius=5000&category=${category}`, {}, token),
        api.request(`/events/nearby?latitude=${loc.lat}&longitude=${loc.lon}&radius=25`, {}, token),
        api.request('/checkins/active', {}, token).catch(() => null),
      ]);

      setVenues(venuesRes.venues || []);
      setEvents(eventsRes.events || []);
      setActiveCheckin(activeRes);
    } catch (e: any) {
      console.log('Load error', e);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckIn = async (venue: any, isEvent: boolean = false) => {
    if (!userLocation) { Alert.alert('Location needed'); return; }
    // Distance check
    const distance = venue.distance || 0;
    if (distance > 0.1) {
      Alert.alert(
        'Too Far',
        `You need to be within 0.1 miles to check in. You are ${distance} miles away.`
      );
      return;
    }
    try {
      await api.request('/checkin', {
        method: 'POST',
        body: JSON.stringify({
          venue_id: isEvent ? null : venue.id,
          event_id: isEvent ? venue.event_id : null,
          venue_name: venue.name,
          latitude: venue.latitude,
          longitude: venue.longitude,
        }),
      }, token);
      Alert.alert('Checked In!', `You're now at ${venue.name}`);
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const handleCheckOut = async () => {
    try {
      await api.request('/checkout', { method: 'POST' }, token);
      Alert.alert('Checked Out');
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const data = tab === 'venues' ? venues : events;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.modalHeader}>
        <TouchableOpacity testID="close-venue-btn" onPress={onClose}>
          <Ionicons name="close" size={28} color={COLORS.text.primary} />
        </TouchableOpacity>
        <Text style={styles.modalTitle}>Check In Now?</Text>
        <View style={{ width: 28 }} />
      </View>

      {activeCheckin && (
        <View style={styles.activeCheckinCard}>
          <Ionicons name="location" size={20} color={COLORS.brand.primary} />
          <Text style={styles.activeCheckinText}>Checked in at {activeCheckin.venue_name}</Text>
          <TouchableOpacity testID="checkout-btn" onPress={handleCheckOut}>
            <Text style={styles.checkoutText}>Check Out</Text>
          </TouchableOpacity>
        </View>
      )}

      {userLocation && (
        <View style={styles.locationBanner}>
          <Ionicons name="navigate" size={16} color={COLORS.brand.primary} />
          <Text style={styles.locationText}>
            Your location: {userLocation.lat.toFixed(4)}, {userLocation.lon.toFixed(4)}
          </Text>
        </View>
      )}

      {/* Tabs */}
      <View style={styles.subTabs}>
        <TouchableOpacity
          testID="sub-tab-venues"
          style={[styles.subTab, tab === 'venues' && styles.subTabActive]}
          onPress={() => setTab('venues')}>
          <Text style={[styles.subTabText, tab === 'venues' && styles.subTabTextActive]}>Venues</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="sub-tab-events"
          style={[styles.subTab, tab === 'events' && styles.subTabActive]}
          onPress={() => setTab('events')}>
          <Text style={[styles.subTabText, tab === 'events' && styles.subTabTextActive]}>Events</Text>
        </TouchableOpacity>
      </View>

      {tab === 'venues' && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
          {categories.map(c => (
            <TouchableOpacity
              key={c.id}
              testID={`cat-${c.id}`}
              style={[styles.catChip, category === c.id && styles.catChipActive]}
              onPress={() => setCategory(c.id)}>
              <Ionicons name={c.icon as any} size={16} color={category === c.id ? COLORS.text.inverse : COLORS.text.primary} />
              <Text style={[styles.catChipText, category === c.id && styles.catChipTextActive]}>{c.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {loading ? (
        <ActivityIndicator color={COLORS.brand.primary} style={{ marginTop: 40 }} />
      ) : data.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="search" size={48} color={COLORS.text.muted} />
          <Text style={styles.emptyTitle}>No {tab} found nearby</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          {data.map((item, idx) => (
            <View key={item.id || idx} style={styles.venueCard} testID={`venue-item-${idx}`}>
              {item.photo_url || item.image_url ? (
                <Image source={{ uri: item.photo_url || item.image_url }} style={styles.venueImage} />
              ) : (
                <View style={[styles.venueImage, styles.placeholderImage]}>
                  <Ionicons name={tab === 'events' ? 'calendar' : 'location'} size={36} color={COLORS.text.muted} />
                </View>
              )}
              <View style={styles.venueInfo}>
                <Text style={styles.venueName}>{item.name}</Text>
                {item.venue_name && <Text style={styles.venueSub}>@ {item.venue_name}</Text>}
                {item.address && <Text style={styles.venueSub}>{item.address}</Text>}
                {item.start_date && <Text style={styles.venueSub}>📅 {item.start_date}</Text>}
                <View style={styles.venueFooter}>
                  <Text style={styles.venueDistance}>
                    <Ionicons name="location" size={12} /> {item.distance} mi
                  </Text>
                  {item.rating && <Text style={styles.venueRating}>⭐ {item.rating}</Text>}
                </View>
                <TouchableOpacity
                  testID={`checkin-venue-${idx}`}
                  style={[styles.checkinBtn, item.distance > 0.1 && { opacity: 0.4 }]}
                  onPress={() => handleCheckIn(item, tab === 'events')}>
                  <Ionicons name="checkmark-circle" size={16} color={COLORS.text.inverse} />
                  <Text style={styles.checkinBtnText}>
                    {item.distance > 0.1 ? 'Too Far' : 'Check In'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

// ==================== MATCH DETAIL SCREEN ====================
const MatchDetailScreen: React.FC<{
  match: any;
  onClose: () => void;
  onUpgraded: () => void;
  onOpenChat: (match: any) => void;
}> = ({ match, onClose, onUpgraded, onOpenChat }) => {
  const { token, user } = useAuth();
  const [fullProfile, setFullProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [upgrading, setUpgrading] = useState(false);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [liveMatch, setLiveMatch] = useState(match);

  useEffect(() => { load(); }, []);

  const load = async () => {
    setLoading(true);
    try {
      const profile = await api.request(`/users/${match.user.id}`, {}, token);
      setFullProfile(profile);
      // Refresh match to get latest approval flags
      const all = await api.request('/matches', {}, token);
      const fresh = all.find((m: any) => m.match_id === match.match_id);
      if (fresh) setLiveMatch(fresh);
    } catch (e: any) {
      console.log('load err', e);
    } finally {
      setLoading(false);
    }
  };

  const handleUpgrade = async () => {
    setUpgrading(true);
    try {
      const r = await api.request(`/matches/${match.match_id}/upgrade`, { method: 'POST' }, token);
      if (r.both_approved) {
        Alert.alert('🔥 Getting Spicy!', `You and ${match.user.first_name} are now in the Spicy tier. Messaging unlocked!`);
        onUpgraded();
        // Re-fetch to transition to spicy view
        await load();
      } else {
        Alert.alert('Approved ✓', `Waiting for ${match.user.first_name} to approve too. You'll be notified when they do.`);
        await load();
      }
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setUpgrading(false);
    }
  };

  const [showMenu, setShowMenu] = useState(false);
  const [reportReason, setReportReason] = useState<string | null>(null);
  const [reportDesc, setReportDesc] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const REPORT_REASONS = [
    { id: 'inappropriate_photos', label: 'Inappropriate photos' },
    { id: 'harassment', label: 'Harassment or bullying' },
    { id: 'spam', label: 'Spam or scam' },
    { id: 'fake_profile', label: 'Fake profile' },
    { id: 'underage', label: 'Underage user' },
    { id: 'other', label: 'Other' },
  ];

  const handleBlock = () => {
    setShowMenu(false);
    Alert.alert(
      'Block this user?',
      `You won't see ${fullProfile?.first_name || 'this person'} again and they won't see you. Any existing match will be removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.request('/block', {
                method: 'POST',
                body: JSON.stringify({ user_id: match.user.id }),
              }, token);
              Alert.alert('Blocked', 'User has been blocked.');
              onUpgraded();  // refresh matches list (will no longer include this match)
              onClose();
            } catch (e: any) { Alert.alert('Error', e.message); }
          },
        },
      ]
    );
  };

  const submitReport = async () => {
    if (!reportReason) return;
    setReportSubmitting(true);
    try {
      await api.request('/report', {
        method: 'POST',
        body: JSON.stringify({
          user_id: match.user.id,
          reason: reportReason,
          description: reportDesc || undefined,
        }),
      }, token);
      Alert.alert(
        'Report submitted',
        'Thank you. Our team will review this profile within 24 hours.',
        [{ text: 'OK', onPress: () => { setReportReason(null); setReportDesc(''); } }]
      );
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setReportSubmitting(false);
    }
  };

  if (loading || !fullProfile) {
    return (
      <SafeAreaView style={[styles.container, styles.centerContent]}>
        <ActivityIndicator size="large" color={COLORS.brand.primary} />
      </SafeAreaView>
    );
  }

  // Determine which photos to show (primary + additional_photos from Tier 2+)
  const photos: string[] = [];
  if (fullProfile.primary_photo) photos.push(fullProfile.primary_photo);
  if (Array.isArray(fullProfile.additional_photos)) {
    for (const p of fullProfile.additional_photos) if (p) photos.push(p);
  }
  if (photos.length === 0) photos.push('');

  const tier = liveMatch.tier;
  const tierIndex = tier === 'spicy' ? 2 : tier === 'possible' ? 1 : 0;

  // Did THIS user already approve the upgrade?
  const isUser = liveMatch.user_id === user?.id;
  const iApproved = isUser ? liveMatch.user_approved : liveMatch.target_approved;
  const theyApproved = isUser ? liveMatch.target_approved : liveMatch.user_approved;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.modalHeader}>
        <TouchableOpacity testID="close-match-detail-btn" onPress={onClose}>
          <Ionicons name="arrow-back" size={26} color={COLORS.text.primary} />
        </TouchableOpacity>
        <Text style={styles.modalTitle}>{fullProfile.first_name}{fullProfile.age ? `, ${fullProfile.age}` : ''}</Text>
        <TouchableOpacity testID="match-menu-btn" onPress={() => setShowMenu(!showMenu)}>
          <Ionicons name="ellipsis-vertical" size={24} color={COLORS.text.primary} />
        </TouchableOpacity>
      </View>

      {showMenu && (
        <>
          <TouchableOpacity style={styles.menuBackdrop} onPress={() => setShowMenu(false)} />
          <View style={styles.menuDropdown}>
            <TouchableOpacity
              testID="menu-report-btn"
              style={styles.menuRow}
              onPress={() => { setShowMenu(false); setReportReason(''); }}>
              <Ionicons name="flag-outline" size={18} color={COLORS.status.warning} />
              <Text style={[styles.menuRowText, { color: COLORS.status.warning }]}>Report Profile</Text>
            </TouchableOpacity>
            <View style={styles.menuDivider} />
            <TouchableOpacity testID="menu-block-btn" style={styles.menuRow} onPress={handleBlock}>
              <Ionicons name="ban-outline" size={18} color={COLORS.status.error} />
              <Text style={[styles.menuRowText, { color: COLORS.status.error }]}>Block User</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* Report Modal */}
      <Modal visible={reportReason !== null} animationType="slide" transparent={true} onRequestClose={() => setReportReason(null)}>
        <View style={styles.reportOverlay}>
          <View style={styles.reportSheet}>
            <View style={styles.reportHeader}>
              <TouchableOpacity testID="close-report-btn" onPress={() => setReportReason(null)}>
                <Ionicons name="close" size={26} color={COLORS.text.primary} />
              </TouchableOpacity>
              <Text style={styles.modalTitle}>Report {fullProfile.first_name}</Text>
              <View style={{ width: 26 }} />
            </View>
            <ScrollView contentContainerStyle={{ padding: 20 }}>
              <Text style={styles.sectionHint}>Your report is anonymous. We review every submission within 24 hours.</Text>
              <Text style={styles.sectionHeader}>Reason</Text>
              {REPORT_REASONS.map(r => (
                <TouchableOpacity
                  key={r.id}
                  testID={`report-reason-${r.id}`}
                  style={[styles.optionRow, reportReason === r.id && styles.optionRowActive]}
                  onPress={() => setReportReason(r.id)}>
                  <Text style={[styles.optionText, reportReason === r.id && styles.optionTextActive]}>{r.label}</Text>
                  {reportReason === r.id && <Ionicons name="checkmark-circle" size={22} color={COLORS.brand.primary} />}
                </TouchableOpacity>
              ))}
              <Text style={styles.sectionHeader}>Additional details (optional)</Text>
              <TextInput
                testID="report-description-input"
                style={[styles.input, { height: 100, textAlignVertical: 'top' }]}
                placeholder="Tell us more..."
                placeholderTextColor={COLORS.text.muted}
                value={reportDesc}
                onChangeText={setReportDesc}
                multiline
              />
              <TouchableOpacity
                testID="submit-report-btn"
                style={[styles.primaryButton, (!reportReason || reportSubmitting) && styles.disabledButton, { marginTop: 20 }]}
                onPress={submitReport}
                disabled={!reportReason || reportSubmitting}>
                {reportSubmitting ? (
                  <ActivityIndicator color={COLORS.text.inverse} />
                ) : (
                  <Text style={styles.primaryButtonText}>Submit Report</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Photo carousel */}
        <View style={styles.detailPhotoContainer}>
          {photos[photoIdx] ? (
            <Image source={{ uri: photos[photoIdx] }} style={styles.detailPhoto} />
          ) : (
            <View style={[styles.detailPhoto, styles.placeholderImage]}>
              <Ionicons name="person" size={100} color={COLORS.text.muted} />
            </View>
          )}
          {photos.length > 1 && (
            <View style={styles.photoIndicators}>
              {photos.map((_, i) => (
                <View key={i} style={[styles.photoDot, i === photoIdx && styles.photoDotActive]} />
              ))}
            </View>
          )}
          {photos.length > 1 && (
            <>
              <TouchableOpacity
                testID="photo-prev-btn"
                style={[styles.photoNav, { left: 0 }]}
                onPress={() => setPhotoIdx((photoIdx - 1 + photos.length) % photos.length)}>
                <Ionicons name="chevron-back" size={32} color="rgba(255,255,255,0.8)" />
              </TouchableOpacity>
              <TouchableOpacity
                testID="photo-next-btn"
                style={[styles.photoNav, { right: 0 }]}
                onPress={() => setPhotoIdx((photoIdx + 1) % photos.length)}>
                <Ionicons name="chevron-forward" size={32} color="rgba(255,255,255,0.8)" />
              </TouchableOpacity>
            </>
          )}
          {fullProfile.verification_status === 'verified' && (
            <View style={[styles.badge, styles.detailBadge]}>
              <Ionicons name="checkmark-circle" size={14} color={COLORS.status.success} />
              <Text style={styles.badgeText}>Verified</Text>
            </View>
          )}
          {fullProfile.verification_status === 'meta_verified' && (
            <View style={[styles.badge, styles.detailBadge, { backgroundColor: 'rgba(66,103,178,0.4)' }]}>
              <Ionicons name="logo-facebook" size={14} color="#fff" />
              <Text style={styles.badgeText}>Meta Verified</Text>
            </View>
          )}
        </View>

        {/* Tier progression indicator */}
        <View style={styles.tierTrack}>
          {['Matched', 'Possible', 'Getting Spicy'].map((label, i) => (
            <View key={label} style={styles.tierStep}>
              <View style={[styles.tierCircle, i <= tierIndex && styles.tierCircleActive]}>
                {i < tierIndex ? (
                  <Ionicons name="checkmark" size={16} color={COLORS.text.inverse} />
                ) : i === tierIndex ? (
                  <Ionicons name="flame" size={14} color={COLORS.text.inverse} />
                ) : (
                  <Text style={styles.tierStepNum}>{i + 1}</Text>
                )}
              </View>
              <Text style={[styles.tierStepLabel, i === tierIndex && styles.tierStepLabelActive]}>
                {label}
              </Text>
              {i < 2 && <View style={[styles.tierLine, i < tierIndex && styles.tierLineActive]} />}
            </View>
          ))}
        </View>

        {/* Profile fields based on tier */}
        <View style={{ paddingHorizontal: 16 }}>
          {fullProfile.caption_type && (
            <Text style={styles.detailCaption}>"{fullProfile.caption_type}"</Text>
          )}

          {fullProfile.conversation_starter?.question && (
            <View style={styles.conversationStarter}>
              <Text style={styles.starterQuestion}>{fullProfile.conversation_starter.question}</Text>
              {fullProfile.conversation_starter.answer && (
                <Text style={styles.starterAnswer}>"{fullProfile.conversation_starter.answer}"</Text>
              )}
            </View>
          )}

          {/* Tier 2+ info */}
          {tier !== 'initial' && (
            <>
              <Text style={styles.sectionHeader}>Essentials</Text>
              {fullProfile.occupation && renderDetailRow('briefcase', 'Occupation', fullProfile.occupation)}
              {fullProfile.company && renderDetailRow('business', 'Company', fullProfile.company)}
              {fullProfile.education && renderDetailRow('school', 'Education', fullProfile.education)}
              {fullProfile.height && renderDetailRow('resize', 'Height', fullProfile.height)}
              {fullProfile.body_type && renderDetailRow('body', 'Body Type', fullProfile.body_type)}
              {fullProfile.ethnicity && renderDetailRow('globe', 'Ethnicity', fullProfile.ethnicity)}
              {fullProfile.religion && renderDetailRow('heart-circle', 'Religion', fullProfile.religion)}
              {fullProfile.gender && renderDetailRow('person', 'Gender', fullProfile.gender)}
              {fullProfile.looking_for && renderDetailRow('search', 'Looking For', fullProfile.looking_for)}
            </>
          )}

          {/* Tier 3 (SPICY) — full profile */}
          {tier === 'spicy' && (
            <>
              <Text style={styles.sectionHeader}>About</Text>
              {fullProfile.bio && <Text style={styles.bioText}>{fullProfile.bio}</Text>}

              <Text style={styles.sectionHeader}>Lifestyle</Text>
              {fullProfile.drinking && renderDetailRow('wine', 'Drinking', fullProfile.drinking)}
              {fullProfile.smoking && renderDetailRow('ban', 'Smoking', fullProfile.smoking)}
              {fullProfile.kids && renderDetailRow('people', 'Kids', fullProfile.kids)}
              {fullProfile.pets && renderDetailRow('paw', 'Pets', fullProfile.pets)}
              {fullProfile.zodiac_sign && renderDetailRow('star', 'Zodiac', fullProfile.zodiac_sign)}
              {fullProfile.relationship_goal && renderDetailRow('heart', 'Goal', fullProfile.relationship_goal)}
              {fullProfile.fitness_level && renderDetailRow('barbell', 'Fitness', fullProfile.fitness_level)}
              {fullProfile.walking_speed && renderDetailRow('walk', 'Walking Speed', `${fullProfile.walking_speed} mph`)}
              {fullProfile.running_speed && renderDetailRow('speedometer', 'Running Speed', `${fullProfile.running_speed} mph`)}

              <Text style={styles.sectionHeader}>Favorites</Text>
              {fullProfile.favorite_music && renderDetailRow('musical-notes', 'Music', fullProfile.favorite_music)}
              {fullProfile.favorite_movies && renderDetailRow('film', 'Movies', fullProfile.favorite_movies)}
              {fullProfile.favorite_books && renderDetailRow('book', 'Books', fullProfile.favorite_books)}
              {fullProfile.favorite_foods && renderDetailRow('restaurant', 'Foods', fullProfile.favorite_foods)}
            </>
          )}

          {fullProfile.member_types && fullProfile.member_types.length > 0 && (
            <>
              <Text style={styles.sectionHeader}>Interests</Text>
              <View style={styles.tagsGrid}>
                {fullProfile.member_types.map((t: string) => (
                  <View key={t} style={[styles.memberTag, styles.memberTagActive]}>
                    <Text style={styles.memberTagTextActive}>{t.replace(/_/g, ' ')}</Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </View>
      </ScrollView>

      {/* Sticky CTA footer */}
      <View style={styles.detailFooter}>
        {tier === 'spicy' ? (
          <TouchableOpacity
            testID="open-chat-btn"
            style={styles.primaryButton}
            onPress={() => { onClose(); setTimeout(() => onOpenChat(liveMatch), 200); }}>
            <Ionicons name="chatbubbles" size={20} color={COLORS.text.inverse} />
            <Text style={[styles.primaryButtonText, { marginLeft: 8 }]}>Open Chat</Text>
          </TouchableOpacity>
        ) : tier === 'possible' && iApproved ? (
          <View style={styles.pendingBanner}>
            <ActivityIndicator color={COLORS.brand.primary} size="small" />
            <Text style={styles.pendingText}>
              Waiting for {fullProfile.first_name} to approve the upgrade to Spicy tier
            </Text>
          </View>
        ) : tier === 'possible' ? (
          <>
            <Text style={styles.upgradeHint}>
              {theyApproved
                ? `🔥 ${fullProfile.first_name} wants to upgrade! Approve to unlock full profile & chat.`
                : `Like what you see? Approve to unlock their full profile and messaging.`}
            </Text>
            <TouchableOpacity
              testID="upgrade-spicy-btn"
              style={[styles.spicyButton, upgrading && styles.disabledButton]}
              onPress={handleUpgrade}
              disabled={upgrading}>
              {upgrading ? (
                <ActivityIndicator color={COLORS.text.primary} />
              ) : (
                <>
                  <Ionicons name="flame" size={20} color={COLORS.text.primary} />
                  <Text style={styles.spicyButtonText}>Approve → Getting Spicy</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        ) : null}
      </View>
    </SafeAreaView>
  );
};

const renderDetailRow = (icon: string, label: string, value: string) => (
  <View style={styles.detailRow} key={label}>
    <Ionicons name={icon as any} size={18} color={COLORS.brand.primary} />
    <Text style={styles.detailLabel}>{label}</Text>
    <Text style={styles.detailValue}>{value}</Text>
  </View>
);

// ==================== CHAT SCREEN WITH KLIPY GIFS ====================
const ChatScreen: React.FC<{ match: any; onClose: () => void }> = ({ match, onClose }) => {
  const { token, user } = useAuth();
  const [messages, setMessages] = useState<any[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [showGifs, setShowGifs] = useState(false);
  const [gifQuery, setGifQuery] = useState('');
  const [gifs, setGifs] = useState<any[]>([]);
  const [gifLoading, setGifLoading] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const listRef = useRef<ScrollView>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const typingTimeoutRef = useRef<any>(null);

  useEffect(() => { loadMessages(); }, []);

  // WebSocket for real-time messaging
  useEffect(() => {
    if (!user || !token) return;
    const wsUrl = BACKEND_URL.replace(/^http/, 'ws') + `/api/ws/${user.id}?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => { setWsStatus('connected'); };

    ws.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === 'new_message' && payload.message?.match_id === match.match_id) {
          setMessages(prev => {
            // Avoid duplicates (we might have already added our own sent message optimistically)
            if (prev.some(m => m.id === payload.message.id)) return prev;
            return [...prev, payload.message];
          });
          setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
        } else if (payload.type === 'typing' && payload.match_id === match.match_id && payload.from !== user.id) {
          setOtherTyping(payload.is_typing);
          if (payload.is_typing) {
            setTimeout(() => setOtherTyping(false), 3000);
          }
        }
      } catch (e) { console.log('WS parse error', e); }
    };

    ws.onclose = () => { setWsStatus('disconnected'); };
    ws.onerror = (e) => { console.log('WS error', e); setWsStatus('disconnected'); };

    // Keepalive ping every 30s
    const pingInterval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify({ type: 'ping' })); } catch {}
      }
    }, 30000);

    return () => {
      clearInterval(pingInterval);
      try { ws.close(); } catch {}
      wsRef.current = null;
    };
  }, [user?.id, token, match.match_id]);

  const sendTypingIndicator = (isTyping: boolean) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({
          type: 'typing',
          match_id: match.match_id,
          to: match.user.id,
          is_typing: isTyping,
        }));
      } catch {}
    }
  };

  const handleInputChange = (text: string) => {
    setInput(text);
    sendTypingIndicator(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => sendTypingIndicator(false), 2000);
  };

  const loadMessages = async () => {
    try {
      const msgs = await api.request(`/matches/${match.match_id}/messages`, {}, token);
      setMessages(msgs);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setLoading(false);
    }
  };

  const sendMessage = async (content: string, contentType: string = 'text', gifUrl?: string) => {
    if (!content && !gifUrl) return;
    try {
      await api.request(`/matches/${match.match_id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          match_id: match.match_id,
          receiver_id: match.user.id,
          content: content || 'Sent a GIF',
          content_type: contentType,
          gif_url: gifUrl,
        }),
      }, token);
      // Message will arrive via WebSocket broadcast (sent to both sender & receiver)
      setInput('');
      setShowGifs(false);
      sendTypingIndicator(false);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const loadGifs = async (query: string = '') => {
    setGifLoading(true);
    try {
      const endpoint = query ? `/gifs/search?query=${encodeURIComponent(query)}&limit=20` : `/gifs/trending?limit=20`;
      const data = await api.request(endpoint, {}, token);
      const gifList = data.data?.data || data.gifs || [];
      setGifs(Array.isArray(gifList) ? gifList : []);
    } catch {
      setGifs([]);
    } finally {
      setGifLoading(false);
    }
  };

  useEffect(() => {
    if (showGifs) loadGifs(gifQuery);
  }, [showGifs]);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.chatHeader}>
        <TouchableOpacity testID="back-chat-btn" onPress={onClose}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text.primary} />
        </TouchableOpacity>
        {match.user.primary_photo ? (
          <Image source={{ uri: match.user.primary_photo }} style={styles.chatAvatar} />
        ) : (
          <View style={[styles.chatAvatar, styles.placeholderImage]}>
            <Ionicons name="person" size={20} color={COLORS.text.muted} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.chatName}>{match.user.first_name}</Text>
          {otherTyping ? (
            <Text style={styles.typingIndicator}>typing...</Text>
          ) : (
            <Text style={styles.wsStatusText}>
              {wsStatus === 'connected' ? '● online' : wsStatus === 'connecting' ? '○ connecting...' : '○ offline'}
            </Text>
          )}
        </View>
        <View style={styles.spicyBadge}>
          <Ionicons name="flame" size={14} color={COLORS.brand.secondary} />
          <Text style={styles.spicyBadgeText}>Spicy</Text>
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.brand.primary} style={{ marginTop: 40 }} />
      ) : (
        <ScrollView ref={listRef} contentContainerStyle={{ padding: 16 }}>
          {messages.length === 0 && (
            <Text style={styles.emptyTitle}>Say hi 👋</Text>
          )}
          {messages.map((msg, i) => {
            const isMe = msg.sender_id === user?.id;
            return (
              <View key={msg.id || i} style={[styles.messageRow, isMe && styles.messageRowMe]}>
                <View style={[styles.messageBubble, isMe ? styles.messageBubbleMe : styles.messageBubbleThem]}>
                  {msg.content_type === 'gif' && msg.gif_url ? (
                    <Image source={{ uri: msg.gif_url }} style={styles.messageGif} />
                  ) : (
                    <Text style={[styles.messageText, isMe && styles.messageTextMe]}>{msg.content}</Text>
                  )}
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      {showGifs && (
        <View style={styles.gifPanel}>
          <View style={styles.gifSearchRow}>
            <TextInput
              testID="gif-search-input"
              style={[styles.input, { flex: 1, marginBottom: 0 }]}
              placeholder="Search GIFs..."
              placeholderTextColor={COLORS.text.muted}
              value={gifQuery}
              onChangeText={setGifQuery}
              onSubmitEditing={() => loadGifs(gifQuery)}
            />
            <TouchableOpacity testID="gif-search-btn" style={styles.gifSearchBtn} onPress={() => loadGifs(gifQuery)}>
              <Ionicons name="search" size={20} color={COLORS.text.primary} />
            </TouchableOpacity>
          </View>
          {gifLoading ? <ActivityIndicator color={COLORS.brand.primary} style={{ marginTop: 20 }} /> : (
            <FlatList
              data={gifs}
              numColumns={3}
              keyExtractor={(_, i) => String(i)}
              contentContainerStyle={{ padding: 8 }}
              renderItem={({ item, index }) => {
                const gifUrl = item.url || item.gif?.url || item.images?.fixed_height?.url;
                return (
                  <TouchableOpacity
                    testID={`gif-${index}`}
                    style={styles.gifItem}
                    onPress={() => sendMessage('', 'gif', gifUrl)}>
                    {gifUrl ? <Image source={{ uri: gifUrl }} style={styles.gifThumb} /> : (
                      <View style={[styles.gifThumb, styles.placeholderImage]}>
                        <Ionicons name="image" size={24} color={COLORS.text.muted} />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={<Text style={styles.emptyTitle}>No GIFs found. Try trending!</Text>}
            />
          )}
        </View>
      )}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.chatInputRow}>
          <TouchableOpacity testID="toggle-gifs-btn" style={styles.gifBtn} onPress={() => setShowGifs(!showGifs)}>
            <Ionicons name={showGifs ? 'close' : 'happy'} size={24} color={COLORS.brand.primary} />
          </TouchableOpacity>
          <TextInput
            testID="message-input"
            style={styles.chatInput}
            placeholder="Type a message..."
            placeholderTextColor={COLORS.text.muted}
            value={input}
            onChangeText={handleInputChange}
            multiline
          />
          <TouchableOpacity testID="send-btn" style={styles.sendBtn} onPress={() => sendMessage(input)}>
            <Ionicons name="send" size={20} color={COLORS.text.inverse} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

// ==================== TRIVIA GAMES SCREEN ====================
const TriviaGamesScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { token } = useAuth();
  const [gameType, setGameType] = useState<'general' | 'music' | null>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [currentQ, setCurrentQ] = useState(0);
  const [score, setScore] = useState(0);
  const [userAnswer, setUserAnswer] = useState('');
  const [showAnswer, setShowAnswer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [finished, setFinished] = useState(false);

  const startGame = async (type: 'general' | 'music') => {
    setLoading(true);
    setGameType(type);
    setCurrentQ(0);
    setScore(0);
    setFinished(false);
    try {
      const endpoint = type === 'general' ? '/games/trivia?count=5' : '/games/music-trivia';
      const data = await api.request(endpoint, {}, token);
      const qs = type === 'general' ? data.questions : data.trivia;
      setQuestions(qs || []);
    } catch (e: any) {
      Alert.alert('Error loading game', e.message);
    } finally {
      setLoading(false);
    }
  };

  const checkAnswer = () => {
    const correct = questions[currentQ].answer?.toString().toLowerCase().trim();
    const user = userAnswer.toLowerCase().trim();
    if (user && (correct.includes(user) || user.includes(correct))) {
      setScore(score + 1);
    }
    setShowAnswer(true);
  };

  const nextQuestion = () => {
    setShowAnswer(false);
    setUserAnswer('');
    if (currentQ + 1 >= questions.length) {
      setFinished(true);
    } else {
      setCurrentQ(currentQ + 1);
    }
  };

  if (gameType === null) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.modalHeader}>
          <TouchableOpacity testID="close-games-btn" onPress={onClose}>
            <Ionicons name="close" size={28} color={COLORS.text.primary} />
          </TouchableOpacity>
          <Text style={styles.modalTitle}>Trivia Games</Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={{ padding: 20 }}>
          <Text style={styles.sectionHint}>Challenge your matches with trivia!</Text>
          <TouchableOpacity testID="game-general-btn" style={styles.gameCard} onPress={() => startGame('general')}>
            <Ionicons name="bulb" size={48} color={COLORS.brand.primary} />
            <Text style={styles.gameCardTitle}>General Trivia</Text>
            <Text style={styles.gameCardSub}>Powered by jService - 5 questions</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="game-music-btn" style={styles.gameCard} onPress={() => startGame('music')}>
            <Ionicons name="musical-notes" size={48} color={COLORS.brand.primary} />
            <Text style={styles.gameCardTitle}>Music Trivia</Text>
            <Text style={styles.gameCardSub}>Powered by TheAudioDB</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, styles.centerContent]}>
        <ActivityIndicator size="large" color={COLORS.brand.primary} />
      </SafeAreaView>
    );
  }

  if (finished || questions.length === 0) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.modalHeader}>
          <TouchableOpacity onPress={onClose}><Ionicons name="close" size={28} color={COLORS.text.primary} /></TouchableOpacity>
          <Text style={styles.modalTitle}>Game Over</Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={styles.centerContent}>
          <Ionicons name="trophy" size={80} color={COLORS.brand.primary} />
          <Text style={styles.scoreTitle}>{score} / {questions.length}</Text>
          <Text style={styles.scoreSub}>
            {score === questions.length ? 'Perfect! 🎉' : score >= questions.length / 2 ? 'Good job! 👏' : 'Keep practicing!'}
          </Text>
          <TouchableOpacity style={styles.primaryButton} onPress={() => setGameType(null)}>
            <Text style={styles.primaryButtonText}>Play Again</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const q = questions[currentQ];

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.modalHeader}>
        <TouchableOpacity onPress={() => setGameType(null)}>
          <Ionicons name="arrow-back" size={28} color={COLORS.text.primary} />
        </TouchableOpacity>
        <Text style={styles.modalTitle}>Q {currentQ + 1}/{questions.length}</Text>
        <Text style={[styles.modalTitle, { color: COLORS.brand.primary }]}>Score: {score}</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20 }}>
        {q.category && <Text style={styles.triviaCategory}>{q.category}</Text>}
        <Text style={styles.triviaQuestion}>{q.question}</Text>
        {!showAnswer ? (
          <>
            <TextInput
              testID="trivia-answer-input"
              style={[styles.input, { marginTop: 20 }]}
              placeholder="Your answer..."
              placeholderTextColor={COLORS.text.muted}
              value={userAnswer}
              onChangeText={setUserAnswer}
            />
            <TouchableOpacity testID="submit-answer-btn" style={styles.primaryButton} onPress={checkAnswer}>
              <Text style={styles.primaryButtonText}>Submit</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View style={styles.answerBox}>
              <Text style={styles.answerLabel}>Correct answer:</Text>
              <Text style={styles.answerText}>{q.answer}</Text>
            </View>
            <TouchableOpacity testID="next-question-btn" style={styles.primaryButton} onPress={nextQuestion}>
              <Text style={styles.primaryButtonText}>
                {currentQ + 1 >= questions.length ? 'Finish' : 'Next Question'}
              </Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

// ==================== BLOCKED USERS SCREEN ====================
const BlockedUsersScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { token } = useAuth();
  const [blocked, setBlocked] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { load(); }, []);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.request('/blocked', {}, token);
      setBlocked(Array.isArray(data) ? data : []);
    } catch (e) { console.log(e); }
    finally { setLoading(false); }
  };

  const handleUnblock = (b: any) => {
    Alert.alert(
      'Unblock user?',
      `${b.user.first_name} will be able to see your profile again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unblock',
          onPress: async () => {
            try {
              await api.request('/unblock', {
                method: 'POST',
                body: JSON.stringify({ user_id: b.user.id }),
              }, token);
              await load();
            } catch (e: any) { Alert.alert('Error', e.message); }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.modalHeader}>
        <TouchableOpacity testID="close-blocked-btn" onPress={onClose}>
          <Ionicons name="arrow-back" size={26} color={COLORS.text.primary} />
        </TouchableOpacity>
        <Text style={styles.modalTitle}>Blocked Users</Text>
        <View style={{ width: 26 }} />
      </View>
      {loading ? (
        <ActivityIndicator color={COLORS.brand.primary} style={{ marginTop: 40 }} />
      ) : blocked.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="shield-checkmark" size={64} color={COLORS.text.muted} />
          <Text style={styles.emptyTitle}>No blocked users</Text>
          <Text style={styles.sectionHint}>Users you block will appear here.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          {blocked.map((b, i) => (
            <View key={b.block_id} style={styles.blockedRow} testID={`blocked-item-${i}`}>
              {b.user.primary_photo ? (
                <Image source={{ uri: b.user.primary_photo }} style={styles.blockedAvatar} />
              ) : (
                <View style={[styles.blockedAvatar, styles.placeholderImage]}>
                  <Ionicons name="person" size={24} color={COLORS.text.muted} />
                </View>
              )}
              <Text style={styles.blockedName}>{b.user.first_name}</Text>
              <TouchableOpacity
                testID={`unblock-btn-${i}`}
                style={styles.unblockBtn}
                onPress={() => handleUnblock(b)}>
                <Text style={styles.unblockBtnText}>Unblock</Text>
              </TouchableOpacity>
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

// ==================== ADMIN MODERATION DASHBOARD ====================
const AdminDashboardScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { token } = useAuth();
  const [adminTab, setAdminTab] = useState<'reports' | 'verifications'>('reports');
  const [stats, setStats] = useState<any>(null);
  const [reports, setReports] = useState<any[]>([]);
  const [filter, setFilter] = useState<'pending' | 'resolved' | 'all'>('pending');
  const [loading, setLoading] = useState(true);
  const [actioningId, setActioningId] = useState<string | null>(null);

  // Verifications state
  const [verifStats, setVerifStats] = useState<any>(null);
  const [verifications, setVerifications] = useState<any[]>([]);
  const [verifFilter, setVerifFilter] = useState<'pending' | 'verified' | 'rejected'>('pending');
  const [verifActioningId, setVerifActioningId] = useState<string | null>(null);

  useEffect(() => {
    if (adminTab === 'reports') load();
    else loadVerifications();
  }, [filter, verifFilter, adminTab]);

  const load = async () => {
    setLoading(true);
    try {
      const [s, r] = await Promise.all([
        api.request('/admin/reports/stats', {}, token),
        api.request(filter === 'all' ? '/admin/reports' : `/admin/reports?status=${filter}`, {}, token),
      ]);
      setStats(s);
      setReports(Array.isArray(r) ? r : []);
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  };

  const handleAction = (report: any, action: 'dismiss' | 'ban_user') => {
    const title = action === 'ban_user' ? 'Ban this user?' : 'Dismiss this report?';
    const msg = action === 'ban_user'
      ? `${report.reported?.first_name || 'User'} will be banned and all their pending reports will be resolved. This cannot be undone from here.`
      : `Mark this report as resolved without taking action.`;
    Alert.alert(title, msg, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action === 'ban_user' ? 'Ban User' : 'Dismiss',
        style: action === 'ban_user' ? 'destructive' : 'default',
        onPress: async () => {
          setActioningId(report.id);
          try {
            await api.request(`/admin/reports/${report.id}/resolve`, {
              method: 'POST',
              body: JSON.stringify({
                action,
                admin_note: action === 'ban_user'
                  ? `Banned: ${report.reason}`
                  : 'Reviewed - no action',
              }),
            }, token);
            await load();
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Action failed');
          } finally {
            setActioningId(null);
          }
        },
      },
    ]);
  };

  const loadVerifications = async () => {
    setLoading(true);
    try {
      const [s, v] = await Promise.all([
        api.request('/admin/verifications/stats', {}, token),
        api.request(`/admin/verifications?status=${verifFilter}`, {}, token),
      ]);
      setVerifStats(s);
      setVerifications(Array.isArray(v) ? v : []);
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Failed to load verifications');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAction = (record: any, action: 'approve' | 'reject') => {
    const title = action === 'approve' ? 'Approve verification?' : 'Reject verification?';
    const msg = action === 'approve'
      ? `Mark ${record.first_name || 'this user'} as ID-verified. They\u2019ll get a Verified badge.`
      : `Reject this submission. Their photos will be cleared and they can resubmit.`;
    Alert.alert(title, msg, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action === 'approve' ? 'Approve' : 'Reject',
        style: action === 'reject' ? 'destructive' : 'default',
        onPress: async () => {
          setVerifActioningId(record.id);
          try {
            await api.request(`/admin/verifications/${record.id}/review`, {
              method: 'POST',
              body: JSON.stringify({
                action,
                admin_note: action === 'reject' ? 'ID and selfie did not match' : 'Verified',
              }),
            }, token);
            await loadVerifications();
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Action failed');
          } finally {
            setVerifActioningId(null);
          }
        },
      },
    ]);
  };

  const renderFilterChip = (key: 'pending' | 'resolved' | 'all', label: string, count?: number) => (
    <TouchableOpacity
      testID={`admin-filter-${key}`}
      onPress={() => setFilter(key)}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 20,
        backgroundColor: filter === key ? COLORS.brand.primary : COLORS.background.secondary,
        borderWidth: 1,
        borderColor: filter === key ? COLORS.brand.primary : COLORS.borders.default,
        marginRight: 8,
      }}>
      <Text style={{
        color: filter === key ? COLORS.background.primary : COLORS.text.primary,
        fontWeight: '600',
        fontSize: 13,
      }}>
        {label}{typeof count === 'number' ? ` (${count})` : ''}
      </Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.modalHeader}>
        <TouchableOpacity testID="close-admin-btn" onPress={onClose}>
          <Ionicons name="arrow-back" size={26} color={COLORS.text.primary} />
        </TouchableOpacity>
        <Text style={styles.modalTitle}>Moderation</Text>
        <TouchableOpacity testID="refresh-admin-btn" onPress={adminTab === 'reports' ? load : loadVerifications}>
          <Ionicons name="refresh" size={22} color={COLORS.text.primary} />
        </TouchableOpacity>
      </View>

      {/* Top-level tabs */}
      <View style={styles.adminTabBar}>
        <TouchableOpacity
          testID="admin-tab-reports"
          style={[styles.adminTab, adminTab === 'reports' && styles.adminTabActive]}
          onPress={() => setAdminTab('reports')}>
          <Text style={[styles.adminTabText, adminTab === 'reports' && styles.adminTabTextActive]}>
            Reports{stats?.pending ? ` · ${stats.pending}` : ''}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="admin-tab-verifications"
          style={[styles.adminTab, adminTab === 'verifications' && styles.adminTabActive]}
          onPress={() => setAdminTab('verifications')}>
          <Text style={[styles.adminTabText, adminTab === 'verifications' && styles.adminTabTextActive]}>
            Verifications{verifStats?.pending ? ` · ${verifStats.pending}` : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {adminTab === 'reports' && (<>
      {/* Stats cards */}
      {stats && (
        <View style={styles.adminStatsRow}>
          <View style={styles.adminStatCard}>
            <Text style={[styles.adminStatVal, { color: COLORS.status.warning }]}>{stats.pending}</Text>
            <Text style={styles.adminStatLabel}>PENDING</Text>
          </View>
          <View style={styles.adminStatCard}>
            <Text style={[styles.adminStatVal, { color: COLORS.status.error }]}>{stats.banned_users}</Text>
            <Text style={styles.adminStatLabel}>BANNED</Text>
          </View>
          <View style={styles.adminStatCard}>
            <Text style={styles.adminStatVal}>{stats.total_users}</Text>
            <Text style={styles.adminStatLabel}>USERS</Text>
          </View>
        </View>
      )}

      {/* Filter chips */}
      <View style={{ flexDirection: 'row', paddingHorizontal: 12, paddingBottom: 8 }}>
        {renderFilterChip('pending', 'Pending', stats?.pending)}
        {renderFilterChip('resolved', 'Resolved', stats?.resolved)}
        {renderFilterChip('all', 'All')}
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.brand.primary} style={{ marginTop: 40 }} />
      ) : reports.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="shield-checkmark" size={64} color={COLORS.text.muted} />
          <Text style={styles.emptyTitle}>
            {filter === 'pending' ? 'No pending reports' : 'No reports'}
          </Text>
          <Text style={styles.sectionHint}>
            {filter === 'pending' ? 'All caught up. Nice work!' : 'Nothing to show here yet.'}
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 12 }}>
          {reports.map((r, i) => (
            <View key={r.id} style={styles.reportCard} testID={`report-card-${i}`}>
              <View style={styles.reportTop}>
                <View style={styles.reportReasonBadge}>
                  <Ionicons name="flag" size={13} color={COLORS.status.warning} />
                  <Text style={styles.reportReasonText}>{(r.reason || 'other').toUpperCase()}</Text>
                </View>
                {r.total_reports_against > 1 && (
                  <View style={styles.repeatBadge}>
                    <Text style={styles.repeatBadgeText}>{r.total_reports_against}x REPORTED</Text>
                  </View>
                )}
              </View>

              {/* Reported user */}
              <View style={styles.reportUserRow}>
                {r.reported?.primary_photo ? (
                  <Image source={{ uri: r.reported.primary_photo }} style={styles.reportUserAvatar} />
                ) : (
                  <View style={[styles.reportUserAvatar, styles.placeholderImage]}>
                    <Ionicons name="person" size={20} color={COLORS.text.muted} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.reportUserLabel}>Reported</Text>
                  <Text style={styles.reportUserName}>
                    {r.reported?.first_name || 'Unknown'}
                    {r.reported?.is_banned && <Text style={{ color: COLORS.status.error }}>  • BANNED</Text>}
                  </Text>
                </View>
              </View>

              {/* Description */}
              {r.description ? (
                <View style={styles.reportDescBox}>
                  <Text style={styles.reportDescText}>&ldquo;{r.description}&rdquo;</Text>
                </View>
              ) : null}

              {/* Meta */}
              <View style={styles.reportMetaRow}>
                <Ionicons name="person-outline" size={12} color={COLORS.text.muted} />
                <Text style={styles.reportMetaText}>
                  by {r.reporter?.first_name || 'Anonymous'} • {r.created_at ? new Date(r.created_at).toLocaleDateString() : 'Unknown date'}
                </Text>
              </View>

              {/* Resolved note */}
              {r.status === 'resolved' && r.admin_note ? (
                <View style={styles.adminNoteBox}>
                  <Text style={styles.adminNoteLabel}>Admin Note</Text>
                  <Text style={styles.adminNoteText}>{r.admin_note}</Text>
                </View>
              ) : null}

              {/* Actions */}
              {r.status === 'pending' && (
                <View style={styles.reportActions}>
                  <TouchableOpacity
                    testID={`dismiss-report-${i}`}
                    style={[styles.reportActionBtn, styles.reportDismissBtn]}
                    onPress={() => handleAction(r, 'dismiss')}
                    disabled={actioningId === r.id}>
                    {actioningId === r.id ? (
                      <ActivityIndicator color={COLORS.text.primary} size="small" />
                    ) : (
                      <>
                        <Ionicons name="checkmark" size={16} color={COLORS.text.primary} />
                        <Text style={styles.reportActionText}>Dismiss</Text>
                      </>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID={`ban-user-${i}`}
                    style={[styles.reportActionBtn, styles.reportBanBtn]}
                    onPress={() => handleAction(r, 'ban_user')}
                    disabled={actioningId === r.id}>
                    {actioningId === r.id ? (
                      <ActivityIndicator color={COLORS.text.primary} size="small" />
                    ) : (
                      <>
                        <Ionicons name="ban" size={16} color={COLORS.text.primary} />
                        <Text style={styles.reportActionText}>Ban User</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}
      </>)}

      {/* === VERIFICATIONS TAB === */}
      {adminTab === 'verifications' && (<>
        {verifStats && (
          <View style={styles.adminStatsRow}>
            <View style={styles.adminStatCard}>
              <Text style={[styles.adminStatVal, { color: COLORS.status.warning }]}>{verifStats.pending}</Text>
              <Text style={styles.adminStatLabel}>PENDING</Text>
            </View>
            <View style={styles.adminStatCard}>
              <Text style={[styles.adminStatVal, { color: COLORS.status.success }]}>{verifStats.verified}</Text>
              <Text style={styles.adminStatLabel}>VERIFIED</Text>
            </View>
            <View style={styles.adminStatCard}>
              <Text style={[styles.adminStatVal, { color: COLORS.status.error }]}>{verifStats.rejected}</Text>
              <Text style={styles.adminStatLabel}>REJECTED</Text>
            </View>
          </View>
        )}

        <View style={{ flexDirection: 'row', paddingHorizontal: 12, paddingBottom: 8 }}>
          {(['pending', 'verified', 'rejected'] as const).map(s => (
            <TouchableOpacity
              key={s}
              testID={`verif-filter-${s}`}
              onPress={() => setVerifFilter(s)}
              style={{
                paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20,
                backgroundColor: verifFilter === s ? COLORS.brand.primary : COLORS.background.secondary,
                borderWidth: 1,
                borderColor: verifFilter === s ? COLORS.brand.primary : COLORS.borders.default,
                marginRight: 8,
              }}>
              <Text style={{
                color: verifFilter === s ? COLORS.background.primary : COLORS.text.primary,
                fontWeight: '600', fontSize: 13,
              }}>
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {loading ? (
          <ActivityIndicator color={COLORS.brand.primary} style={{ marginTop: 40 }} />
        ) : verifications.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="shield-checkmark" size={64} color={COLORS.text.muted} />
            <Text style={styles.emptyTitle}>
              {verifFilter === 'pending' ? 'No pending verifications' : `No ${verifFilter} verifications`}
            </Text>
            <Text style={styles.sectionHint}>
              {verifFilter === 'pending' ? 'Inbox zero. Well done.' : 'Nothing to show here.'}
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 12 }}>
            {verifications.map((v, i) => (
              <View key={v.id} style={styles.verifyAdminCard} testID={`verif-card-${i}`}>
                <Text style={styles.verifyAdminName}>
                  {v.first_name} {v.last_name || ''}
                  {v.age ? <Text style={{ color: COLORS.text.muted, fontWeight: '400' }}>{`  ·  ${v.age}`}</Text> : null}
                </Text>
                <Text style={styles.verifyAdminSub}>
                  Submitted {v.verification_submitted_at ? new Date(v.verification_submitted_at).toLocaleString() : 'unknown'}
                </Text>

                <View style={[styles.verifyAdminRow, { marginTop: 12 }]}>
                  <View style={styles.verifyAdminCol}>
                    <Text style={styles.verifyAdminColLabel}>ID Photo</Text>
                    {v.id_photo ? (
                      <Image source={{ uri: v.id_photo }} style={styles.verifyAdminPhoto} resizeMode="cover" />
                    ) : (
                      <View style={[styles.verifyAdminPhoto, { justifyContent: 'center', alignItems: 'center' }]}>
                        <Ionicons name="image-outline" size={28} color={COLORS.text.muted} />
                      </View>
                    )}
                  </View>
                  <View style={styles.verifyAdminCol}>
                    <Text style={styles.verifyAdminColLabel}>Live Selfie</Text>
                    {v.selfie_photo ? (
                      <Image source={{ uri: v.selfie_photo }} style={styles.verifyAdminPhoto} resizeMode="cover" />
                    ) : (
                      <View style={[styles.verifyAdminPhoto, { justifyContent: 'center', alignItems: 'center' }]}>
                        <Ionicons name="image-outline" size={28} color={COLORS.text.muted} />
                      </View>
                    )}
                  </View>
                  <View style={styles.verifyAdminCol}>
                    <Text style={styles.verifyAdminColLabel}>Profile</Text>
                    {v.primary_photo ? (
                      <Image source={{ uri: v.primary_photo }} style={styles.verifyAdminPhoto} resizeMode="cover" />
                    ) : (
                      <View style={[styles.verifyAdminPhoto, { justifyContent: 'center', alignItems: 'center' }]}>
                        <Ionicons name="person" size={28} color={COLORS.text.muted} />
                      </View>
                    )}
                  </View>
                </View>

                {v.verification_admin_note ? (
                  <View style={styles.adminNoteBox}>
                    <Text style={styles.adminNoteLabel}>Admin Note</Text>
                    <Text style={styles.adminNoteText}>{v.verification_admin_note}</Text>
                  </View>
                ) : null}

                {v.verification_status === 'pending' && (
                  <View style={styles.verifyAdminActions}>
                    <TouchableOpacity
                      testID={`reject-verif-${i}`}
                      style={[styles.reportActionBtn, styles.reportBanBtn]}
                      onPress={() => handleVerifyAction(v, 'reject')}
                      disabled={verifActioningId === v.id}>
                      {verifActioningId === v.id ? (
                        <ActivityIndicator color="#fff" size="small" />
                      ) : (
                        <>
                          <Ionicons name="close" size={16} color="#fff" />
                          <Text style={styles.reportActionText}>Reject</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID={`approve-verif-${i}`}
                      style={[styles.reportActionBtn, { backgroundColor: COLORS.status.success }]}
                      onPress={() => handleVerifyAction(v, 'approve')}
                      disabled={verifActioningId === v.id}>
                      {verifActioningId === v.id ? (
                        <ActivityIndicator color="#fff" size="small" />
                      ) : (
                        <>
                          <Ionicons name="checkmark" size={16} color="#fff" />
                          <Text style={styles.reportActionText}>Approve</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))}
          </ScrollView>
        )}
      </>)}
    </SafeAreaView>
  );
};
const PROMPT_OPTIONS = [
  "What's the best trip you've ever taken?",
  "What would your perfect weekend look like?",
  "If you could have dinner with anyone, who would it be?",
  "What's your go-to comfort food?",
  "What's a skill you'd love to learn?",
  "What's the last show you binged?",
  "Beach vacation or mountain getaway?",
  "What's your hidden talent?",
  "Coffee or tea person?",
  "What's your favorite way to unwind?",
  "What's on your bucket list?",
  "If you won the lottery, what's first?",
  "What's your guilty pleasure song?",
  "Early bird or night owl?",
  "Best advice you've ever received?",
];

type PromptAnswer = { question: string; answer: string };

const OnboardingScreen: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const { user, token } = useAuth();
  const [section, setSection] = useState(0); // 0=Welcome, 1=Initial, 2=Possible, 3=Spicy
  const [saving, setSaving] = useState(false);

  // === Section 1: Initial ===
  const [primaryPhoto, setPrimaryPhoto] = useState<string | null>(user?.primary_photo || null);
  const [age, setAge] = useState<string>(user?.age ? String(user.age) : '');
  const [gender, setGender] = useState<string>(user?.gender || '');
  const [lookingFor, setLookingFor] = useState<string>(user?.looking_for || '');
  const [prompt1, setPrompt1] = useState<PromptAnswer>({ question: PROMPT_OPTIONS[0], answer: '' });

  // === Section 2: Possible ===
  const [photo2, setPhoto2] = useState<string | null>(user?.additional_photos?.[0] || null);
  const [photo3, setPhoto3] = useState<string | null>(user?.additional_photos?.[1] || null);
  const [bio, setBio] = useState<string>(user?.bio || '');
  const [prompt2, setPrompt2] = useState<PromptAnswer>({ question: PROMPT_OPTIONS[1], answer: '' });
  const [prompt3, setPrompt3] = useState<PromptAnswer>({ question: PROMPT_OPTIONS[2], answer: '' });

  // === Section 3: Spicy ===
  const [photo4, setPhoto4] = useState<string | null>(user?.additional_photos?.[2] || null);
  const [photo5, setPhoto5] = useState<string | null>(user?.additional_photos?.[3] || null);
  const [prompt4, setPrompt4] = useState<PromptAnswer>({ question: PROMPT_OPTIONS[3], answer: '' });
  const [prompt5, setPrompt5] = useState<PromptAnswer>({ question: PROMPT_OPTIONS[4], answer: '' });

  // Modal state for picking a prompt question
  const [promptPickerIdx, setPromptPickerIdx] = useState<number | null>(null);

  const pickPhoto = async (setter: (uri: string) => void) => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permission needed', 'Grant photo library access'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.5, base64: true, allowsEditing: true, aspect: [1, 1],
    });
    if (!result.canceled && result.assets[0]) {
      setter(`data:image/jpeg;base64,${result.assets[0].base64}`);
    }
  };

  const setPromptQuestion = (idx: number, q: string) => {
    if (idx === 0) setPrompt1({ ...prompt1, question: q });
    else if (idx === 1) setPrompt2({ ...prompt2, question: q });
    else if (idx === 2) setPrompt3({ ...prompt3, question: q });
    else if (idx === 3) setPrompt4({ ...prompt4, question: q });
    else if (idx === 4) setPrompt5({ ...prompt5, question: q });
    setPromptPickerIdx(null);
  };

  const canAdvance = () => {
    if (section === 0) return true;
    if (section === 1) {
      const ageNum = parseInt(age, 10);
      return !!primaryPhoto && ageNum >= 18 && ageNum <= 99 && !!gender && !!lookingFor && prompt1.answer.trim().length > 0;
    }
    if (section === 2) {
      return !!photo2 && !!photo3 && bio.trim().length > 0 && prompt2.answer.trim().length > 0 && prompt3.answer.trim().length > 0;
    }
    if (section === 3) {
      return !!photo4 && !!photo5 && prompt4.answer.trim().length > 0 && prompt5.answer.trim().length > 0;
    }
    return true;
  };

  const handleNext = async () => {
    if (section < 3) {
      setSection(section + 1);
      return;
    }
    // Final save
    setSaving(true);
    try {
      const conversation_starters = [prompt1, prompt2, prompt3, prompt4, prompt5]
        .filter(p => p.answer.trim().length > 0);
      const additional_photos = [photo2, photo3, photo4, photo5].filter((p): p is string => !!p);
      const payload: any = {
        primary_photo: primaryPhoto,
        age: parseInt(age, 10),
        gender,
        looking_for: lookingFor,
        bio,
        conversation_starter: prompt1,
        conversation_starters,
        additional_photos,
        onboarded: true,
      };
      await api.request('/users/me', { method: 'PUT', body: JSON.stringify(payload) }, token);
      onDone();
    } catch (e: any) {
      Alert.alert('Could not save', e.message || 'Try again');
    } finally {
      setSaving(false);
    }
  };

  const tierMeta = [
    { num: 0, label: 'Welcome', color: COLORS.text.muted },
    { num: 1, label: 'Initial', color: COLORS.text.secondary, tier: 'INITIAL' },
    { num: 2, label: 'Possible', color: COLORS.brand.primary, tier: 'POSSIBLE' },
    { num: 3, label: 'Getting Spicy', color: COLORS.brand.secondary, tier: 'SPICY' },
  ];
  const meta = tierMeta[section];

  // Reusable photo slot
  const renderPhotoSlot = (uri: string | null, setter: (s: string) => void, testID: string, label?: string) => (
    <TouchableOpacity
      testID={testID}
      style={styles.onboardPhotoSlotSm}
      onPress={() => pickPhoto(setter)}>
      {uri ? (
        <Image source={{ uri }} style={styles.onboardPhotoImg} />
      ) : (
        <View style={styles.onboardPhotoEmptySm}>
          <Ionicons name="camera-outline" size={32} color={COLORS.brand.primary} />
          {label ? <Text style={styles.onboardPhotoLabelSm}>{label}</Text> : null}
        </View>
      )}
    </TouchableOpacity>
  );

  // Reusable prompt block
  const renderPromptBlock = (idx: number, value: PromptAnswer, setter: (v: PromptAnswer) => void) => (
    <View style={styles.promptBlock} testID={`prompt-block-${idx}`}>
      <TouchableOpacity
        testID={`prompt-question-${idx}`}
        style={styles.promptQuestionBtn}
        onPress={() => setPromptPickerIdx(idx)}>
        <Text style={styles.promptQuestionText} numberOfLines={2}>{value.question}</Text>
        <Ionicons name="swap-horizontal" size={16} color={COLORS.brand.primary} />
      </TouchableOpacity>
      <TextInput
        testID={`prompt-answer-${idx}`}
        value={value.answer}
        onChangeText={t => setter({ ...value, answer: t })}
        placeholder="Your answer..."
        placeholderTextColor={COLORS.text.muted}
        multiline
        maxLength={120}
        style={styles.promptAnswerInput}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* Progress */}
      <View style={styles.onboardProgress}>
        {[0, 1, 2, 3].map(i => (
          <View
            key={i}
            style={[
              styles.onboardProgressDot,
              i <= section && { backgroundColor: i === 0 ? COLORS.brand.primary : tierMeta[i].color, width: 32 },
            ]}
          />
        ))}
      </View>
      <Text style={styles.onboardStepLabel}>
        {section === 0 ? 'WELCOME' : `TIER ${section} OF 3 · ${meta.label.toUpperCase()}`}
      </Text>

      <ScrollView contentContainerStyle={styles.onboardContent} keyboardShouldPersistTaps="handled">
        {/* === Section 0: Welcome === */}
        {section === 0 && (
          <View>
            <Text style={styles.onboardTitle}>Welcome, {user?.first_name}!</Text>
            <Text style={styles.onboardSubtitle}>
              Your profile reveals in 3 stages as connections deepen. Let&apos;s build all three now.
            </Text>
            <View style={styles.onboardTierBox}>
              <Text style={styles.onboardTierTitle}>Progressive reveal</Text>
              <View style={styles.onboardTierRow}>
                <View style={[styles.onboardTierDot, { backgroundColor: COLORS.text.muted }]}>
                  <Text style={styles.onboardTierNum}>1</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.onboardTierName}>Initial</Text>
                  <Text style={styles.onboardTierDesc}>Photo + 1 prompt. What swipers see.</Text>
                </View>
              </View>
              <View style={styles.onboardTierRow}>
                <View style={[styles.onboardTierDot, { backgroundColor: COLORS.brand.primary }]}>
                  <Text style={[styles.onboardTierNum, { color: COLORS.background.primary }]}>2</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.onboardTierName, { color: COLORS.brand.primary }]}>Possible</Text>
                  <Text style={styles.onboardTierDesc}>+2 photos, bio, +2 prompts. After you pick them.</Text>
                </View>
              </View>
              <View style={styles.onboardTierRow}>
                <View style={[styles.onboardTierDot, { backgroundColor: COLORS.brand.secondary }]}>
                  <Text style={[styles.onboardTierNum, { color: COLORS.text.primary }]}>3</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.onboardTierName, { color: COLORS.brand.secondary }]}>Getting Spicy</Text>
                  <Text style={styles.onboardTierDesc}>+2 photos, +2 prompts. When both match.</Text>
                </View>
              </View>
            </View>
          </View>
        )}

        {/* === Section 1: INITIAL === */}
        {section === 1 && (
          <View>
            <View style={styles.tierHeaderBox}>
              <View style={[styles.tierHeaderDot, { backgroundColor: COLORS.text.muted }]}>
                <Text style={styles.onboardTierNum}>1</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.tierHeaderTitle}>Initial Profile</Text>
                <Text style={styles.tierHeaderSub}>What swipers see first</Text>
              </View>
            </View>

            <Text style={styles.onboardFieldLabel}>Primary Photo</Text>
            <TouchableOpacity
              testID="onboard-photo-1"
              style={styles.onboardPhotoSlot}
              onPress={() => pickPhoto(setPrimaryPhoto)}>
              {primaryPhoto ? (
                <>
                  <Image source={{ uri: primaryPhoto }} style={styles.onboardPhotoImg} />
                  <View style={styles.onboardPhotoOverlay}>
                    <Ionicons name="camera" size={20} color="#fff" />
                    <Text style={styles.onboardPhotoOverlayText}>Tap to change</Text>
                  </View>
                </>
              ) : (
                <View style={styles.onboardPhotoEmpty}>
                  <Ionicons name="camera-outline" size={48} color={COLORS.brand.primary} />
                  <Text style={styles.onboardPhotoEmptyText}>Tap to add photo</Text>
                </View>
              )}
            </TouchableOpacity>

            <Text style={styles.onboardFieldLabel}>Age</Text>
            <TextInput
              testID="onboard-age"
              value={age} onChangeText={setAge}
              placeholder="25" placeholderTextColor={COLORS.text.muted}
              keyboardType="number-pad" maxLength={2}
              style={styles.onboardInput}
            />

            <Text style={styles.onboardFieldLabel}>I am</Text>
            <View style={styles.onboardChipRow}>
              {['woman', 'man', 'non-binary', 'other'].map(g => (
                <TouchableOpacity key={g} testID={`onboard-gender-${g}`} onPress={() => setGender(g)}
                  style={[styles.onboardChip, gender === g && styles.onboardChipActive]}>
                  <Text style={[styles.onboardChipText, gender === g && styles.onboardChipTextActive]}>
                    {g.charAt(0).toUpperCase() + g.slice(1)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.onboardFieldLabel}>Looking for</Text>
            <View style={styles.onboardChipRow}>
              {['women', 'men', 'everyone'].map(g => (
                <TouchableOpacity key={g} testID={`onboard-looking-${g}`} onPress={() => setLookingFor(g)}
                  style={[styles.onboardChip, lookingFor === g && styles.onboardChipActive]}>
                  <Text style={[styles.onboardChipText, lookingFor === g && styles.onboardChipTextActive]}>
                    {g.charAt(0).toUpperCase() + g.slice(1)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.onboardFieldLabel}>Conversation Starter</Text>
            {renderPromptBlock(0, prompt1, setPrompt1)}
          </View>
        )}

        {/* === Section 2: POSSIBLE === */}
        {section === 2 && (
          <View>
            <View style={[styles.tierHeaderBox, { borderColor: COLORS.brand.primary }]}>
              <View style={[styles.tierHeaderDot, { backgroundColor: COLORS.brand.primary }]}>
                <Text style={[styles.onboardTierNum, { color: COLORS.background.primary }]}>2</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tierHeaderTitle, { color: COLORS.brand.primary }]}>Possible</Text>
                <Text style={styles.tierHeaderSub}>Unlocked when you pick someone</Text>
              </View>
            </View>

            <Text style={styles.onboardFieldLabel}>Photos 2 &amp; 3</Text>
            <View style={styles.photoRow}>
              {renderPhotoSlot(photo2, setPhoto2, 'onboard-photo-2', 'Photo 2')}
              {renderPhotoSlot(photo3, setPhoto3, 'onboard-photo-3', 'Photo 3')}
            </View>

            <Text style={styles.onboardFieldLabel}>Short Bio</Text>
            <TextInput
              testID="onboard-bio"
              value={bio} onChangeText={setBio}
              placeholder="What makes you, you?"
              placeholderTextColor={COLORS.text.muted}
              multiline maxLength={140}
              style={[styles.onboardInput, { height: 90, textAlignVertical: 'top' }]}
            />
            <Text style={styles.onboardCharCount}>{bio.length}/140</Text>

            <Text style={styles.onboardFieldLabel}>2 More Prompts</Text>
            {renderPromptBlock(1, prompt2, setPrompt2)}
            <View style={{ height: 12 }} />
            {renderPromptBlock(2, prompt3, setPrompt3)}
          </View>
        )}

        {/* === Section 3: SPICY === */}
        {section === 3 && (
          <View>
            <View style={[styles.tierHeaderBox, { borderColor: COLORS.brand.secondary }]}>
              <View style={[styles.tierHeaderDot, { backgroundColor: COLORS.brand.secondary }]}>
                <Text style={styles.onboardTierNum}>3</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tierHeaderTitle, { color: COLORS.brand.secondary }]}>Getting Spicy</Text>
                <Text style={styles.tierHeaderSub}>Both match to unlock chat &amp; this</Text>
              </View>
            </View>

            <Text style={styles.onboardFieldLabel}>Photos 4 &amp; 5</Text>
            <View style={styles.photoRow}>
              {renderPhotoSlot(photo4, setPhoto4, 'onboard-photo-4', 'Photo 4')}
              {renderPhotoSlot(photo5, setPhoto5, 'onboard-photo-5', 'Photo 5')}
            </View>

            <Text style={styles.onboardFieldLabel}>Final 2 Prompts</Text>
            {renderPromptBlock(3, prompt4, setPrompt4)}
            <View style={{ height: 12 }} />
            {renderPromptBlock(4, prompt5, setPrompt5)}
          </View>
        )}
      </ScrollView>

      {/* Footer */}
      <View style={styles.onboardFooter}>
        {section > 0 && (
          <TouchableOpacity testID="onboard-back-btn" style={styles.onboardBackBtn}
            onPress={() => setSection(section - 1)} disabled={saving}>
            <Ionicons name="arrow-back" size={20} color={COLORS.text.primary} />
            <Text style={styles.onboardBackText}>Back</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          testID="onboard-next-btn"
          style={[styles.onboardNextBtn, !canAdvance() && styles.onboardNextDisabled]}
          onPress={handleNext}
          disabled={!canAdvance() || saving}>
          {saving ? (
            <ActivityIndicator color={COLORS.background.primary} />
          ) : (
            <>
              <Text style={styles.onboardNextText}>
                {section === 0 ? "Let's start"
                  : section === 1 ? 'Next: Possible'
                  : section === 2 ? 'Next: Spicy'
                  : 'Finish & Start Swiping'}
              </Text>
              <Ionicons
                name={section === 3 ? 'flame' : 'arrow-forward'}
                size={20}
                color={COLORS.background.primary}
              />
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Prompt picker modal */}
      <Modal visible={promptPickerIdx !== null} animationType="slide" transparent>
        <View style={styles.promptPickerOverlay}>
          <View style={styles.promptPickerSheet}>
            <View style={styles.promptPickerHeader}>
              <Text style={styles.promptPickerTitle}>Pick a prompt</Text>
              <TouchableOpacity onPress={() => setPromptPickerIdx(null)}>
                <Ionicons name="close" size={26} color={COLORS.text.primary} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 16 }}>
              {PROMPT_OPTIONS.map((q, i) => (
                <TouchableOpacity
                  key={i}
                  testID={`pick-prompt-${i}`}
                  style={styles.promptPickerOption}
                  onPress={() => promptPickerIdx !== null && setPromptQuestion(promptPickerIdx, q)}>
                  <Text style={styles.promptPickerOptionText}>{q}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

// ==================== MAIN APP ====================
const MainApp: React.FC = () => {
  const { user, token, logout, refreshUser } = useAuth();
  const [activeTab, setActiveTab] = useState('discover');
  const [profiles, setProfiles] = useState<any[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [matches, setMatches] = useState<any[]>([]);
  const [matchFilter, setMatchFilter] = useState<'all' | 'initial' | 'possible' | 'spicy'>('all');
  const [metrics, setMetrics] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Modals
  const [showEditor, setShowEditor] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [showCheckin, setShowCheckin] = useState(false);
  const [showGames, setShowGames] = useState(false);
  const [showBlocked, setShowBlocked] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [activeChat, setActiveChat] = useState<any>(null);
  const [activeMatchDetail, setActiveMatchDetail] = useState<any>(null);

  useEffect(() => { loadData(); }, []);

  // Refresh matches whenever the user focuses the Matches tab — keeps unread counts fresh
  useEffect(() => {
    if (!token) return;
    if (activeTab !== 'matches') return;
    (async () => {
      try {
        const mt = await api.request('/matches', {}, token);
        setMatches(mt);
      } catch (e) { /* ignore */ }
    })();
  }, [activeTab, token]);

  // Light-weight refresh helper (matches only) — used after closing a chat
  const refreshMatches = async () => {
    try {
      const mt = await api.request('/matches', {}, token);
      setMatches(mt);
    } catch (e) { /* ignore */ }
  };

  // Register for push notifications after login & set up notification tap handler
  useEffect(() => {
    if (!token) return;

    (async () => {
      const pushToken = await registerForPushNotifications();
      if (pushToken) {
        try {
          await api.request('/users/me/push-token', {
            method: 'POST',
            body: JSON.stringify({ push_token: pushToken }),
          }, token);
          console.log('Push token registered:', pushToken.substring(0, 40) + '...');
        } catch (e) {
          console.log('Failed to register push token:', e);
        }
      }
    })();

    // Listen for notification taps (when user taps a push notification)
    const subscription = Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data as any;
      if (data?.type === 'message' && data?.match_id) {
        // Find match by id and open chat
        const match = matches.find(m => m.match_id === data.match_id);
        if (match) setActiveChat(match);
        else setActiveTab('matches');
      } else if (data?.type === 'match') {
        setActiveTab('matches');
      }
    });

    return () => { subscription.remove(); };
  }, [token, matches]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [pf, mt, me] = await Promise.all([
        api.request('/discover?limit=20', {}, token),
        api.request('/matches', {}, token),
        api.request('/users/me/metrics', {}, token),
      ]);
      setProfiles(pf);
      setMatches(mt);
      setMetrics(me);
    } catch (e) { console.log('Load error', e); }
    finally { setLoading(false); }
  };

  const handleSwipe = async (direction: string) => {
    if (currentIndex >= profiles.length) return;
    const target = profiles[currentIndex];
    try {
      const r = await api.request(
        `/swipe?target_user_id=${target.id}&direction=${direction}`,
        { method: 'POST' }, token
      );
      if (r.matched) {
        Alert.alert("It's a Match!", `You and ${target.first_name} both liked each other!`);
        loadData();
      }
      setCurrentIndex(currentIndex + 1);
    } catch (e: any) {
      if (e.message.includes('limit')) Alert.alert('Daily Limit', 'You hit the 10/day swipe limit!');
    }
  };

  const handleUpgradeMatch = async (match: any) => {
    try {
      const r = await api.request(`/matches/${match.match_id}/upgrade`, { method: 'POST' }, token);
      if (r.both_approved) {
        Alert.alert('Upgraded!', `Match upgraded to ${r.tier}!`);
      } else {
        Alert.alert('Approved', 'Waiting for them to approve too');
      }
      loadData();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const renderDiscover = () => {
    if (loading) return <View style={styles.centerContent}><ActivityIndicator size="large" color={COLORS.brand.primary} /></View>;
    if (currentIndex >= profiles.length) {
      return (
        <View style={styles.centerContent}>
          <Ionicons name="search" size={64} color={COLORS.text.muted} />
          <Text style={styles.emptyTitle}>No More Profiles</Text>
          <TouchableOpacity testID="refresh-profiles-btn" style={styles.primaryButton}
            onPress={() => { setCurrentIndex(0); loadData(); }}>
            <Text style={styles.primaryButtonText}>Refresh</Text>
          </TouchableOpacity>
        </View>
      );
    }
    const p = profiles[currentIndex];
    return (
      <View style={styles.discoverContainer}>
        <View style={styles.swipeCard}>
          {p.primary_photo ? <Image source={{ uri: p.primary_photo }} style={styles.profileImage} />
            : <View style={[styles.profileImage, styles.placeholderImage]}><Ionicons name="person" size={80} color={COLORS.text.muted} /></View>}
          <View style={styles.cardOverlay}>
            <View style={{ flexDirection: 'row' }}>
              {p.verification_status === 'verified' && (
                <View style={styles.badge}><Ionicons name="checkmark-circle" size={14} color={COLORS.status.success} /><Text style={styles.badgeText}>Verified</Text></View>
              )}
              {p.verification_status === 'meta_verified' && (
                <View style={[styles.badge, { backgroundColor: 'rgba(66,103,178,0.2)' }]}><Ionicons name="logo-facebook" size={14} color="#4267B2" /><Text style={styles.badgeText}>Meta</Text></View>
              )}
            </View>
            <Text style={styles.profileName}>{p.first_name}{p.age ? `, ${p.age}` : ''}</Text>
            <Text style={styles.profileCaption}>{p.caption_type}</Text>
            {p.conversation_starter && (
              <View style={styles.conversationStarter}>
                <Text style={styles.starterQuestion}>{p.conversation_starter.question}</Text>
                {p.conversation_starter.answer && <Text style={styles.starterAnswer}>"{p.conversation_starter.answer}"</Text>}
              </View>
            )}
            {p.member_types && p.member_types.length > 0 && (
              <View style={styles.tagsContainer}>
                {p.member_types.slice(0, 3).map((t: string, i: number) => (
                  <View key={i} style={styles.tag}><Text style={styles.tagText}>{t.replace(/_/g, ' ')}</Text></View>
                ))}
              </View>
            )}
            {p.distance !== undefined && <Text style={styles.distanceText}>📍 {p.distance} mi away</Text>}
          </View>
        </View>
        <View style={styles.swipeButtons}>
          <TouchableOpacity testID="swipe-left-btn" style={[styles.swipeButton, styles.rejectButton]} onPress={() => handleSwipe('left')}>
            <Ionicons name="close" size={32} color={COLORS.status.error} />
          </TouchableOpacity>
          <TouchableOpacity testID="swipe-right-btn" style={[styles.swipeButton, styles.likeButton]} onPress={() => handleSwipe('right')}>
            <Ionicons name="heart" size={32} color={COLORS.brand.primary} />
          </TouchableOpacity>
        </View>
        <Text style={styles.swipesRemaining}>{metrics?.swipes_remaining ?? 10} swipes left today</Text>
      </View>
    );
  };

  const renderMatches = () => {
    const tierColors: any = { initial: COLORS.borders.default, possible: COLORS.brand.primary, spicy: COLORS.brand.secondary };

    // Counts per tier (for chip badges)
    const counts = {
      all: matches.length,
      initial: matches.filter((m: any) => m.tier === 'initial').length,
      possible: matches.filter((m: any) => m.tier === 'possible').length,
      spicy: matches.filter((m: any) => m.tier === 'spicy').length,
    };

    // Filtered list based on active chip
    const filtered = matchFilter === 'all'
      ? matches
      : matches.filter((m: any) => m.tier === matchFilter);

    const filterTabs: { id: typeof matchFilter; label: string; icon: any }[] = [
      { id: 'all', label: 'All', icon: 'infinite' },
      { id: 'initial', label: 'New', icon: 'sparkles' },
      { id: 'possible', label: 'Possible', icon: 'heart' },
      { id: 'spicy', label: 'Spicy', icon: 'flame' },
    ];

    return (
      <View style={{ flex: 1 }}>
        <Text style={[styles.sectionTitle, { paddingHorizontal: 16, paddingTop: 16 }]}>Your Matches</Text>

        {/* Filter chips row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipsRow}
          style={{ flexGrow: 0 }}>
          {filterTabs.map(t => {
            const active = matchFilter === t.id;
            const count = counts[t.id];
            const tierColor = t.id === 'spicy' ? COLORS.brand.secondary
              : t.id === 'possible' ? COLORS.brand.primary
              : t.id === 'initial' ? COLORS.text.secondary
              : COLORS.brand.primary;
            return (
              <TouchableOpacity
                key={t.id}
                testID={`match-filter-${t.id}`}
                onPress={() => setMatchFilter(t.id)}
                style={[
                  styles.filterChip,
                  active && { backgroundColor: tierColor, borderColor: tierColor },
                ]}>
                <Ionicons
                  name={t.icon}
                  size={14}
                  color={active ? COLORS.background.primary : COLORS.text.secondary} />
                <Text style={[
                  styles.filterChipText,
                  active && { color: COLORS.background.primary, fontWeight: '700' },
                ]}>
                  {t.label}
                </Text>
                {count > 0 && (
                  <View style={[
                    styles.filterChipCount,
                    active && { backgroundColor: 'rgba(0,0,0,0.2)' },
                  ]}>
                    <Text style={[
                      styles.filterChipCountText,
                      active && { color: COLORS.background.primary },
                    ]}>
                      {count}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <ScrollView style={styles.tabContent}>
          {filtered.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons
                name={matchFilter === 'spicy' ? 'flame-outline' : 'heart-outline'}
                size={64}
                color={COLORS.text.muted} />
              <Text style={styles.emptyTitle}>
                {matches.length === 0
                  ? 'No matches yet'
                  : matchFilter === 'initial' ? 'No new matches'
                  : matchFilter === 'possible' ? 'No Possible matches'
                  : matchFilter === 'spicy' ? 'No Spicy matches yet'
                  : 'No matches yet'}
              </Text>
              <Text style={styles.sectionHint}>
                {matchFilter === 'spicy'
                  ? 'Upgrade a Possible match from both sides to unlock chat.'
                  : matchFilter === 'possible'
                  ? 'New matches become Possible once both of you approve.'
                  : 'Keep swiping to find your spark!'}
              </Text>
            </View>
          ) : (
            <View style={styles.matchesGrid}>
              {filtered.map((m, i) => {
                const unread = m.unread_count || 0;
                const lm = m.last_message;
                const preview = lm
                  ? (lm.content_type === 'gif' ? '🎞 GIF' : (lm.content || '').slice(0, 40))
                  : null;
                return (
                  <TouchableOpacity
                    testID={`match-${i}`}
                    key={m.match_id}
                    style={[styles.matchCard, { borderColor: unread > 0 ? COLORS.status.error : tierColors[m.tier] }]}
                    onPress={() => setActiveMatchDetail(m)}>
                    <View>
                      {m.user.primary_photo ? <Image source={{ uri: m.user.primary_photo }} style={styles.matchImage} />
                        : <View style={[styles.matchImage, styles.placeholderImage]}><Ionicons name="person" size={40} color={COLORS.text.muted} /></View>}
                      {unread > 0 && (
                        <View style={styles.matchUnreadBadge} testID={`match-unread-${i}`}>
                          <Text style={styles.matchUnreadText}>{unread > 99 ? '99+' : unread}</Text>
                        </View>
                      )}
                    </View>
                    <View style={styles.matchInfo}>
                      <Text style={styles.matchName}>{m.user.first_name}</Text>
                      <Text style={[styles.tierText, { color: tierColors[m.tier] }]}>{m.tier.toUpperCase()}</Text>
                      {preview ? (
                        <Text
                          style={[styles.matchPreview, unread > 0 && styles.matchPreviewUnread]}
                          numberOfLines={1}>
                          {preview}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </ScrollView>
      </View>
    );
  };

  const renderVenues = () => (
    <View style={styles.tabContent}>
      <TouchableOpacity testID="checkin-btn" style={styles.checkinButton} onPress={() => setShowCheckin(true)}>
        <Ionicons name="location" size={24} color={COLORS.text.inverse} />
        <Text style={styles.checkinButtonText}>Check In Now?</Text>
      </TouchableOpacity>
      <Text style={styles.sectionTitle}>Discover Nearby</Text>
      <View style={styles.venueCategories}>
        {[
          { label: 'Coffee Shops', icon: 'cafe' },
          { label: 'Bars', icon: 'wine' },
          { label: 'Restaurants', icon: 'restaurant' },
          { label: 'Parks', icon: 'leaf' },
          { label: 'Athletic', icon: 'fitness' },
          { label: 'Events', icon: 'calendar' },
        ].map((c, i) => (
          <TouchableOpacity
            key={c.label}
            testID={`venue-category-${c.label.toLowerCase().replace(' ', '-')}`}
            style={styles.categoryCard}
            onPress={() => setShowCheckin(true)}>
            <Ionicons name={c.icon as any} size={32} color={COLORS.brand.primary} />
            <Text style={styles.categoryText}>{c.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  const renderProfile = () => (
    <ScrollView style={styles.tabContent}>
      <View style={styles.profileHeader}>
        {user?.primary_photo ? <Image source={{ uri: user.primary_photo }} style={styles.profileAvatar} />
          : <View style={[styles.profileAvatar, styles.placeholderImage]}><Ionicons name="person" size={60} color={COLORS.text.muted} /></View>}
        <Text style={styles.profileNameLarge}>{user?.first_name}</Text>
        <Text style={styles.profileEmail}>{user?.email}</Text>
        {user?.verification_status !== 'unverified' && (
          <View style={[styles.badge, { marginTop: 8 }]}>
            <Ionicons name="shield-checkmark" size={14} color={COLORS.brand.primary} />
            <Text style={[styles.badgeText, { color: COLORS.brand.primary }]}>
              {user?.verification_status === 'meta_verified' ? 'Meta Verified' : 'Verified'}
            </Text>
          </View>
        )}
      </View>

      <Text style={styles.sectionTitle}>Your Metrics</Text>
      <View style={styles.metricsGrid}>
        <View style={styles.metricCard}><Text style={styles.metricValue}>{metrics?.profile_views || 0}</Text><Text style={styles.metricLabel}>Views</Text></View>
        <View style={styles.metricCard}><Text style={styles.metricValue}>{metrics?.likes_received || 0}</Text><Text style={styles.metricLabel}>Likes</Text></View>
        <View style={styles.metricCard}><Text style={styles.metricValue}>{metrics?.matches_possible || 0}</Text><Text style={styles.metricLabel}>Possible</Text></View>
        <View style={styles.metricCard}><Text style={[styles.metricValue, { color: COLORS.brand.secondary }]}>{metrics?.matches_spicy || 0}</Text><Text style={styles.metricLabel}>Spicy</Text></View>
      </View>

      <View style={styles.ratioCard}>
        <Text style={styles.ratioTitle}>Conversion Rates</Text>
        <View style={styles.ratioRow}><Text style={styles.ratioLabel}>Views → Likes</Text><Text style={styles.ratioValue}>{metrics?.views_to_likes_ratio || 0}%</Text></View>
        <View style={styles.ratioRow}><Text style={styles.ratioLabel}>Likes → Spicy</Text><Text style={styles.ratioValue}>{metrics?.likes_to_spicy_ratio || 0}%</Text></View>
      </View>

      <TouchableOpacity testID="edit-profile-btn" style={styles.menuItem} onPress={() => setShowEditor(true)}>
        <Ionicons name="create-outline" size={24} color={COLORS.text.primary} />
        <Text style={styles.menuItemText}>Edit Profile (30 fields)</Text>
        <Ionicons name="chevron-forward" size={20} color={COLORS.text.muted} />
      </TouchableOpacity>

      <TouchableOpacity testID="verification-btn" style={styles.menuItem} onPress={() => setShowVerify(true)}>
        <Ionicons name="shield-checkmark-outline" size={24} color={COLORS.text.primary} />
        <Text style={styles.menuItemText}>Get Verified</Text>
        <Ionicons name="chevron-forward" size={20} color={COLORS.text.muted} />
      </TouchableOpacity>

      <TouchableOpacity testID="games-btn" style={styles.menuItem} onPress={() => setShowGames(true)}>
        <Ionicons name="game-controller-outline" size={24} color={COLORS.text.primary} />
        <Text style={styles.menuItemText}>Trivia Games</Text>
        <Ionicons name="chevron-forward" size={20} color={COLORS.text.muted} />
      </TouchableOpacity>

      <TouchableOpacity testID="blocked-users-btn" style={styles.menuItem} onPress={() => setShowBlocked(true)}>
        <Ionicons name="shield-outline" size={24} color={COLORS.text.primary} />
        <Text style={styles.menuItemText}>Blocked Users</Text>
        <Ionicons name="chevron-forward" size={20} color={COLORS.text.muted} />
      </TouchableOpacity>

      {user?.is_admin && (
        <TouchableOpacity testID="admin-dashboard-btn" style={[styles.menuItem, { borderColor: COLORS.brand.primary, borderWidth: 1 }]} onPress={() => setShowAdmin(true)}>
          <Ionicons name="shield-checkmark" size={24} color={COLORS.brand.primary} />
          <Text style={[styles.menuItemText, { color: COLORS.brand.primary, fontWeight: '600' }]}>Moderation Dashboard</Text>
          <Ionicons name="chevron-forward" size={20} color={COLORS.brand.primary} />
        </TouchableOpacity>
      )}

      <TouchableOpacity testID="logout-btn" style={[styles.menuItem, { marginTop: 24 }]} onPress={logout}>
        <Ionicons name="log-out-outline" size={24} color={COLORS.status.error} />
        <Text style={[styles.menuItemText, { color: COLORS.status.error }]}>Log Out</Text>
      </TouchableOpacity>
    </ScrollView>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>HERE & NOW</Text>
        <TouchableOpacity testID="notifications-btn"><Ionicons name="notifications-outline" size={24} color={COLORS.text.primary} /></TouchableOpacity>
      </View>

      <View style={styles.mainContent}>
        {activeTab === 'discover' && renderDiscover()}
        {activeTab === 'matches' && renderMatches()}
        {activeTab === 'venues' && renderVenues()}
        {activeTab === 'profile' && renderProfile()}
      </View>

      <View style={styles.tabBar}>
        {[
          { id: 'discover', icon: 'flame', label: 'Discover' },
          { id: 'matches', icon: 'heart', label: 'Matches' },
          { id: 'venues', icon: 'location', label: 'Venues' },
          { id: 'profile', icon: 'person', label: 'Profile' },
        ].map(t => {
          const totalUnread = t.id === 'matches'
            ? matches.reduce((sum: number, m: any) => sum + (m.unread_count || 0), 0)
            : 0;
          return (
            <TouchableOpacity
              key={t.id}
              testID={`tab-${t.id}`}
              style={styles.tabItem}
              onPress={() => setActiveTab(t.id)}>
              <View>
                <Ionicons
                  name={(activeTab === t.id ? t.icon : `${t.icon}-outline`) as any}
                  size={24}
                  color={activeTab === t.id ? COLORS.brand.primary : COLORS.text.muted} />
                {totalUnread > 0 && (
                  <View style={styles.tabBadge} testID="tab-unread-badge">
                    <Text style={styles.tabBadgeText}>
                      {totalUnread > 99 ? '99+' : totalUnread}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={[styles.tabLabel, activeTab === t.id && styles.activeTabLabel]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Modals */}
      <Modal visible={showEditor} animationType="slide" presentationStyle="fullScreen">
        <ProfileEditorScreen onClose={() => setShowEditor(false)} />
      </Modal>
      <Modal visible={showVerify} animationType="slide" presentationStyle="fullScreen">
        <VerificationScreen onClose={() => setShowVerify(false)} />
      </Modal>
      <Modal visible={showCheckin} animationType="slide" presentationStyle="fullScreen">
        <VenueCheckInScreen onClose={() => setShowCheckin(false)} />
      </Modal>
      <Modal visible={showGames} animationType="slide" presentationStyle="fullScreen">
        <TriviaGamesScreen onClose={() => setShowGames(false)} />
      </Modal>
      <Modal visible={showBlocked} animationType="slide" presentationStyle="fullScreen">
        <BlockedUsersScreen onClose={() => setShowBlocked(false)} />
      </Modal>
      <Modal visible={showAdmin} animationType="slide" presentationStyle="fullScreen">
        <AdminDashboardScreen onClose={() => setShowAdmin(false)} />
      </Modal>
      <Modal visible={!!activeChat} animationType="slide" presentationStyle="fullScreen">
        {activeChat && <ChatScreen match={activeChat} onClose={() => { setActiveChat(null); refreshMatches(); }} />}
      </Modal>
      {/* Onboarding gate — shown for any user who hasn't finished setup yet */}
      <Modal
        visible={!!user && !user.onboarded}
        animationType="slide"
        presentationStyle="fullScreen">
        <OnboardingScreen onDone={refreshUser} />
      </Modal>
      <Modal visible={!!activeMatchDetail} animationType="slide" presentationStyle="fullScreen">
        {activeMatchDetail && (
          <MatchDetailScreen
            match={activeMatchDetail}
            onClose={() => setActiveMatchDetail(null)}
            onUpgraded={() => loadData()}
            onOpenChat={(m) => setActiveChat(m)}
          />
        )}
      </Modal>

      <StatusBar style="light" />
    </SafeAreaView>
  );
};

// ==================== ROOT ====================
export default function Index() {
  const [authScreen, setAuthScreen] = useState('welcome');
  return (
    <AuthProvider>
      <AppContent authScreen={authScreen} setAuthScreen={setAuthScreen} />
    </AuthProvider>
  );
}

const AppContent: React.FC<{ authScreen: string; setAuthScreen: (s: string) => void }> = ({ authScreen, setAuthScreen }) => {
  const { user, loading } = useAuth();
  if (loading) return <View style={[styles.container, styles.centerContent]}><ActivityIndicator size="large" color={COLORS.brand.primary} /></View>;
  if (user) return <MainApp />;
  switch (authScreen) {
    case 'login': return <LoginScreen onNavigate={setAuthScreen} />;
    case 'register': return <RegisterScreen onNavigate={setAuthScreen} />;
    default: return <WelcomeScreen onNavigate={setAuthScreen} />;
  }
};

// ==================== STYLES ====================
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background.primary },
  centerContent: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },

  welcomeContainer: { flex: 1, padding: 24, justifyContent: 'center', alignItems: 'center' },
  logoContainer: { alignItems: 'center', marginBottom: 40 },
  logoEmber: { fontSize: 32, fontWeight: '800', color: COLORS.brand.primary, letterSpacing: 4, textAlign: 'center' },
  logoTagline: { fontSize: 13, color: COLORS.text.secondary, letterSpacing: 1, marginTop: 8, textAlign: 'center', paddingHorizontal: 20 },
  welcomeImageContainer: { marginBottom: 40 },
  goldCircle: { width: 160, height: 160, borderRadius: 80, backgroundColor: COLORS.background.secondary, borderWidth: 2, borderColor: COLORS.brand.primary, justifyContent: 'center', alignItems: 'center' },
  welcomeTitle: { fontSize: 32, fontWeight: '700', color: COLORS.text.primary, marginBottom: 12, textAlign: 'center' },
  welcomeSubtitle: { fontSize: 16, color: COLORS.text.secondary, textAlign: 'center', lineHeight: 24, marginBottom: 40, paddingHorizontal: 20 },

  primaryButton: { backgroundColor: COLORS.brand.primary, paddingVertical: 16, paddingHorizontal: 32, borderRadius: 30, width: '100%', alignItems: 'center', marginBottom: 16, flexDirection: 'row', justifyContent: 'center', ...shadow(COLORS.brand.primary) },
  primaryButtonText: { color: COLORS.text.inverse, fontSize: 18, fontWeight: '600' },
  secondaryButton: { backgroundColor: 'transparent', borderWidth: 1, borderColor: COLORS.borders.default, paddingVertical: 16, paddingHorizontal: 32, borderRadius: 30, width: '100%', alignItems: 'center' },
  secondaryButtonText: { color: COLORS.text.primary, fontSize: 16, fontWeight: '500' },
  disabledButton: { opacity: 0.6 },

  authContainer: { flexGrow: 1, padding: 24 },
  backButton: { marginBottom: 24 },
  authTitle: { fontSize: 28, fontWeight: '700', color: COLORS.text.primary, marginBottom: 8 },
  authSubtitle: { fontSize: 16, color: COLORS.text.secondary, marginBottom: 32 },
  inputContainer: { marginBottom: 20 },
  inputLabel: { fontSize: 12, color: COLORS.text.secondary, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 },
  input: { backgroundColor: COLORS.background.secondary, borderWidth: 1, borderColor: COLORS.borders.default, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 16, fontSize: 16, color: COLORS.text.primary },
  dividerContainer: { flexDirection: 'row', alignItems: 'center', marginVertical: 24 },
  divider: { flex: 1, height: 1, backgroundColor: COLORS.borders.default },
  dividerText: { color: COLORS.text.muted, marginHorizontal: 16, fontSize: 14 },
  socialButtonsContainer: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginBottom: 24 },
  socialButton: { width: 56, height: 56, borderRadius: 28, backgroundColor: COLORS.background.secondary, borderWidth: 1, borderColor: COLORS.borders.default, justifyContent: 'center', alignItems: 'center' },
  linkButton: { alignItems: 'center', paddingVertical: 16 },
  linkText: { color: COLORS.text.secondary, fontSize: 14 },
  linkTextHighlight: { color: COLORS.brand.primary, fontWeight: '600' },

  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.borders.default },
  headerTitle: { fontSize: 18, fontWeight: '800', color: COLORS.brand.primary, letterSpacing: 2 },
  mainContent: { flex: 1 },

  discoverContainer: { flex: 1, padding: 16 },
  swipeCard: { flex: 1, borderRadius: 24, overflow: 'hidden', backgroundColor: COLORS.background.secondary, marginBottom: 16 },
  profileImage: { width: '100%', height: '100%' },
  placeholderImage: { justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.background.tertiary },
  cardOverlay: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: 20, paddingBottom: 24, backgroundColor: 'rgba(0,0,0,0.7)' },
  badge: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, marginRight: 8, marginBottom: 4 },
  badgeText: { color: COLORS.text.primary, fontSize: 11, marginLeft: 4 },
  profileName: { fontSize: 28, fontWeight: '700', color: COLORS.text.primary, marginBottom: 4 },
  profileCaption: { fontSize: 15, color: COLORS.text.secondary, fontStyle: 'italic', marginBottom: 12 },
  conversationStarter: { backgroundColor: 'rgba(212,175,55,0.1)', borderRadius: 12, padding: 12, marginBottom: 12 },
  starterQuestion: { fontSize: 13, color: COLORS.brand.primary, fontWeight: '600', marginBottom: 4 },
  starterAnswer: { fontSize: 13, color: COLORS.text.primary },
  tagsContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  tag: { backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14, borderWidth: 1, borderColor: COLORS.borders.glass },
  tagText: { color: COLORS.text.secondary, fontSize: 11, textTransform: 'capitalize' },
  distanceText: { color: COLORS.text.secondary, fontSize: 13 },
  swipeButtons: { flexDirection: 'row', justifyContent: 'center', gap: 40, marginBottom: 8 },
  swipeButton: { width: 64, height: 64, borderRadius: 32, justifyContent: 'center', alignItems: 'center', borderWidth: 2 },
  rejectButton: { borderColor: COLORS.status.error, backgroundColor: 'rgba(239,68,68,0.1)' },
  likeButton: { borderColor: COLORS.brand.primary, backgroundColor: 'rgba(212,175,55,0.1)' },
  swipesRemaining: { textAlign: 'center', color: COLORS.text.muted, fontSize: 13 },

  tabContent: { flex: 1, padding: 16 },
  sectionTitle: { fontSize: 20, fontWeight: '700', color: COLORS.text.primary, marginBottom: 16 },
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingTop: 60 },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: COLORS.text.primary, marginTop: 16, marginBottom: 8, textAlign: 'center' },

  matchesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  filterChipsRow: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  filterChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: COLORS.background.secondary, borderWidth: 1, borderColor: COLORS.borders.default },
  filterChipText: { color: COLORS.text.secondary, fontSize: 13, fontWeight: '600' },
  filterChipCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: COLORS.background.tertiary, justifyContent: 'center', alignItems: 'center' },
  filterChipCountText: { color: COLORS.text.secondary, fontSize: 11, fontWeight: '700' },
  matchCard: { width: (width - 44) / 2, borderRadius: 16, backgroundColor: COLORS.background.secondary, borderWidth: 2, overflow: 'hidden' },
  matchImage: { width: '100%', height: 180 },
  matchInfo: { padding: 12 },
  matchName: { fontSize: 16, fontWeight: '600', color: COLORS.text.primary, marginBottom: 4 },
  matchPreview: { marginTop: 6, fontSize: 12, color: COLORS.text.muted },
  matchPreviewUnread: { color: COLORS.text.primary, fontWeight: '600' },
  matchUnreadBadge: { position: 'absolute', top: 8, right: 8, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: COLORS.status.error, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: COLORS.background.secondary },
  matchUnreadText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  tabBadge: { position: 'absolute', top: -4, right: -10, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: COLORS.status.error, justifyContent: 'center', alignItems: 'center', borderWidth: 1.5, borderColor: COLORS.background.secondary },
  tabBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  tierText: { fontSize: 10, fontWeight: '700', letterSpacing: 1 },

  checkinButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.brand.primary, paddingVertical: 18, borderRadius: 16, marginBottom: 24 },
  checkinButtonText: { color: COLORS.text.inverse, fontSize: 18, fontWeight: '600' },
  venueCategories: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  categoryCard: { width: (width - 44) / 2, backgroundColor: COLORS.background.secondary, borderRadius: 16, padding: 20, alignItems: 'center', borderWidth: 1, borderColor: COLORS.borders.default },
  categoryText: { color: COLORS.text.primary, fontSize: 14, fontWeight: '500', marginTop: 12 },

  profileHeader: { alignItems: 'center', paddingVertical: 24, borderBottomWidth: 1, borderBottomColor: COLORS.borders.default, marginBottom: 24 },
  profileAvatar: { width: 120, height: 120, borderRadius: 60, marginBottom: 16, borderWidth: 3, borderColor: COLORS.brand.primary },
  profileNameLarge: { fontSize: 24, fontWeight: '700', color: COLORS.text.primary, marginBottom: 4 },
  profileEmail: { fontSize: 14, color: COLORS.text.secondary },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 24 },
  metricCard: { width: (width - 44) / 2, backgroundColor: COLORS.background.secondary, borderRadius: 16, padding: 16, alignItems: 'center', borderWidth: 1, borderColor: COLORS.borders.default },
  metricValue: { fontSize: 28, fontWeight: '700', color: COLORS.brand.primary, marginBottom: 4 },
  metricLabel: { fontSize: 12, color: COLORS.text.secondary },
  ratioCard: { backgroundColor: COLORS.background.secondary, borderRadius: 16, padding: 16, marginBottom: 24, borderWidth: 1, borderColor: COLORS.borders.default },
  ratioTitle: { fontSize: 14, fontWeight: '600', color: COLORS.text.primary, marginBottom: 12 },
  ratioRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  ratioLabel: { fontSize: 14, color: COLORS.text.secondary },
  ratioValue: { fontSize: 14, fontWeight: '600', color: COLORS.brand.primary },
  menuItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.background.secondary, paddingVertical: 16, paddingHorizontal: 16, borderRadius: 12, marginBottom: 8 },
  menuItemText: { flex: 1, fontSize: 16, color: COLORS.text.primary, marginLeft: 12 },

  tabBar: { flexDirection: 'row', backgroundColor: COLORS.background.secondary, borderTopWidth: 1, borderTopColor: COLORS.borders.default, paddingBottom: 8 },
  tabItem: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  tabLabel: { fontSize: 10, color: COLORS.text.muted, marginTop: 4 },
  activeTabLabel: { color: COLORS.brand.primary },

  // Modal common
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.borders.default },
  modalTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text.primary },
  saveText: { color: COLORS.brand.primary, fontSize: 16, fontWeight: '600' },
  sectionHeader: { fontSize: 16, fontWeight: '700', color: COLORS.brand.primary, marginTop: 20, marginBottom: 8, letterSpacing: 0.5 },
  sectionHint: { fontSize: 13, color: COLORS.text.secondary, marginBottom: 12 },

  // Profile Editor
  photoUpload: { width: '100%', aspectRatio: 1, backgroundColor: COLORS.background.secondary, borderRadius: 16, overflow: 'hidden', marginBottom: 16, borderWidth: 2, borderColor: COLORS.borders.default, borderStyle: 'dashed' },
  uploadedPhoto: { width: '100%', height: '100%' },
  photoPlaceholder: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  photoPlaceholderText: { color: COLORS.text.secondary, marginTop: 8 },
  additionalPhotosGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  additionalPhotoWrap: { width: (width - 48) / 3, aspectRatio: 1, backgroundColor: COLORS.background.secondary, borderRadius: 12, overflow: 'hidden', position: 'relative', borderWidth: 1, borderColor: COLORS.borders.default },
  additionalPhotoImg: { width: '100%', height: '100%' },
  photoRemoveBtn: { position: 'absolute', top: 4, right: 4, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center' },
  photoReorderBar: { position: 'absolute', bottom: 4, left: 4, right: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 12, paddingHorizontal: 4 },
  photoReorderBtn: { width: 22, height: 22, justifyContent: 'center', alignItems: 'center' },
  photoReorderDisabled: { opacity: 0.25 },
  photoOrderNum: { color: COLORS.brand.primary, fontSize: 11, fontWeight: '700' },
  addPhotoPlaceholder: { borderStyle: 'dashed', borderColor: COLORS.brand.primary, borderWidth: 2, justifyContent: 'center', alignItems: 'center' },
  addPhotoText: { color: COLORS.brand.primary, fontSize: 11, marginTop: 4 },
  optionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, backgroundColor: COLORS.background.secondary, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: COLORS.borders.default },
  optionRowActive: { borderColor: COLORS.brand.primary, backgroundColor: 'rgba(212,175,55,0.1)' },
  optionText: { color: COLORS.text.primary, fontSize: 14 },
  optionTextActive: { color: COLORS.brand.primary, fontWeight: '600' },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, backgroundColor: COLORS.background.secondary, borderWidth: 1, borderColor: COLORS.borders.default, marginRight: 8 },
  chipActive: { borderColor: COLORS.brand.primary, backgroundColor: 'rgba(212,175,55,0.15)' },
  chipText: { color: COLORS.text.secondary, fontSize: 12 },
  chipTextActive: { color: COLORS.brand.primary },
  tagsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  memberTag: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, backgroundColor: COLORS.background.secondary, borderWidth: 1, borderColor: COLORS.borders.default },
  memberTagActive: { borderColor: COLORS.brand.primary, backgroundColor: 'rgba(212,175,55,0.15)' },
  memberTagText: { color: COLORS.text.secondary, fontSize: 13 },
  memberTagTextActive: { color: COLORS.brand.primary, fontWeight: '600' },

  // Verification
  verifyCard: { backgroundColor: COLORS.background.secondary, borderRadius: 16, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: COLORS.borders.default, marginBottom: 16 },
  verifyTitle: { color: COLORS.text.secondary, fontSize: 12, marginTop: 8, letterSpacing: 1, textTransform: 'uppercase' },
  verifyStatus: { color: COLORS.brand.primary, fontSize: 20, fontWeight: '700', marginTop: 8 },
  verifyPhotoRow: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  verifyPhotoBox: { flex: 1, aspectRatio: 1, backgroundColor: COLORS.background.secondary, borderRadius: 16, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: COLORS.borders.default, borderStyle: 'dashed', overflow: 'hidden' },
  verifyPhoto: { width: '100%', height: '100%' },
  verifyPhotoLabel: { color: COLORS.text.secondary, marginTop: 8, fontSize: 13 },

  // Venue / Check-in
  activeCheckinCard: { flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: 'rgba(212,175,55,0.1)', marginHorizontal: 16, marginTop: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.brand.primary },
  activeCheckinText: { flex: 1, color: COLORS.text.primary, marginLeft: 8, fontSize: 14, fontWeight: '600' },
  checkoutText: { color: COLORS.status.error, fontSize: 13, fontWeight: '600' },
  locationBanner: { flexDirection: 'row', alignItems: 'center', padding: 10, backgroundColor: COLORS.background.secondary, marginHorizontal: 16, marginTop: 8, borderRadius: 8 },
  locationText: { color: COLORS.text.secondary, marginLeft: 6, fontSize: 12 },
  subTabs: { flexDirection: 'row', marginTop: 12, marginHorizontal: 16, backgroundColor: COLORS.background.secondary, borderRadius: 10, padding: 4 },
  subTab: { flex: 1, padding: 10, alignItems: 'center', borderRadius: 8 },
  subTabActive: { backgroundColor: COLORS.brand.primary },
  subTabText: { color: COLORS.text.secondary, fontWeight: '600', fontSize: 13 },
  subTabTextActive: { color: COLORS.text.inverse },
  catScroll: { paddingHorizontal: 16, paddingVertical: 12, maxHeight: 60 },
  catChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: COLORS.background.secondary, borderWidth: 1, borderColor: COLORS.borders.default, marginRight: 8, height: 36 },
  catChipActive: { backgroundColor: COLORS.brand.primary, borderColor: COLORS.brand.primary },
  catChipText: { color: COLORS.text.primary, fontSize: 13 },
  catChipTextActive: { color: COLORS.text.inverse, fontWeight: '600' },
  venueCard: { flexDirection: 'row', backgroundColor: COLORS.background.secondary, borderRadius: 16, overflow: 'hidden', marginBottom: 12, borderWidth: 1, borderColor: COLORS.borders.default },
  venueImage: { width: 120, height: 120 },
  venueInfo: { flex: 1, padding: 12 },
  venueName: { color: COLORS.text.primary, fontSize: 16, fontWeight: '700', marginBottom: 4 },
  venueSub: { color: COLORS.text.secondary, fontSize: 12, marginBottom: 2 },
  venueFooter: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6, marginBottom: 8 },
  venueDistance: { color: COLORS.text.secondary, fontSize: 12 },
  venueRating: { color: COLORS.brand.primary, fontSize: 12 },
  checkinBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: COLORS.brand.primary, paddingVertical: 8, borderRadius: 20 },
  checkinBtnText: { color: COLORS.text.inverse, fontWeight: '600', fontSize: 13 },

  // Chat
  chatHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.borders.default, gap: 12 },
  chatAvatar: { width: 40, height: 40, borderRadius: 20 },
  chatName: { color: COLORS.text.primary, fontSize: 16, fontWeight: '600' },
  typingIndicator: { color: COLORS.brand.primary, fontSize: 11, fontStyle: 'italic', marginTop: 2 },
  wsStatusText: { color: COLORS.text.muted, fontSize: 11, marginTop: 2 },
  spicyBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(139,0,0,0.15)', borderWidth: 1, borderColor: COLORS.brand.secondary },
  spicyBadgeText: { color: COLORS.brand.secondary, fontSize: 11, fontWeight: '600' },
  messageRow: { flexDirection: 'row', marginBottom: 8 },
  messageRowMe: { justifyContent: 'flex-end' },
  messageBubble: { maxWidth: '75%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  messageBubbleMe: { backgroundColor: COLORS.brand.primary, borderBottomRightRadius: 4 },
  messageBubbleThem: { backgroundColor: COLORS.background.secondary, borderBottomLeftRadius: 4 },
  messageText: { color: COLORS.text.primary, fontSize: 15 },
  messageTextMe: { color: COLORS.text.inverse },
  messageGif: { width: 180, height: 180, borderRadius: 12 },
  chatInputRow: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: COLORS.borders.default, backgroundColor: COLORS.background.secondary },
  gifBtn: { padding: 8 },
  chatInput: { flex: 1, backgroundColor: COLORS.background.primary, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, color: COLORS.text.primary, maxHeight: 100, borderWidth: 1, borderColor: COLORS.borders.default },
  sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.brand.primary, justifyContent: 'center', alignItems: 'center' },
  gifPanel: { height: 300, backgroundColor: COLORS.background.secondary, borderTopWidth: 1, borderTopColor: COLORS.borders.default },
  gifSearchRow: { flexDirection: 'row', padding: 12, gap: 8 },
  gifSearchBtn: { width: 48, height: 48, borderRadius: 12, backgroundColor: COLORS.background.tertiary, justifyContent: 'center', alignItems: 'center' },
  gifItem: { width: (width - 32) / 3, aspectRatio: 1, padding: 4 },
  gifThumb: { width: '100%', height: '100%', borderRadius: 8, backgroundColor: COLORS.background.tertiary },

  // Trivia Games
  gameCard: { backgroundColor: COLORS.background.secondary, borderRadius: 20, padding: 32, alignItems: 'center', marginBottom: 16, borderWidth: 1, borderColor: COLORS.borders.default },
  gameCardTitle: { color: COLORS.text.primary, fontSize: 22, fontWeight: '700', marginTop: 12 },
  gameCardSub: { color: COLORS.text.secondary, fontSize: 13, marginTop: 4 },
  triviaCategory: { color: COLORS.brand.primary, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 12 },
  triviaQuestion: { color: COLORS.text.primary, fontSize: 20, lineHeight: 28 },
  answerBox: { backgroundColor: 'rgba(212,175,55,0.1)', borderRadius: 12, padding: 16, marginTop: 20, marginBottom: 20, borderWidth: 1, borderColor: COLORS.brand.primary },
  answerLabel: { color: COLORS.text.secondary, fontSize: 12, marginBottom: 4 },
  answerText: { color: COLORS.brand.primary, fontSize: 18, fontWeight: '600' },
  scoreTitle: { color: COLORS.brand.primary, fontSize: 48, fontWeight: '800', marginTop: 16 },
  scoreSub: { color: COLORS.text.secondary, fontSize: 16, marginTop: 8, marginBottom: 32 },

  // Match Detail Screen
  detailPhotoContainer: { width: '100%', aspectRatio: 1, backgroundColor: COLORS.background.secondary },
  detailPhoto: { width: '100%', height: '100%' },
  photoIndicators: { position: 'absolute', top: 12, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  photoDot: { width: 30, height: 3, backgroundColor: 'rgba(255,255,255,0.35)', borderRadius: 2 },
  photoDotActive: { backgroundColor: COLORS.brand.primary },
  photoNav: { position: 'absolute', top: 0, bottom: 0, width: 60, justifyContent: 'center', alignItems: 'center' },
  detailBadge: { position: 'absolute', top: 36, right: 12 },
  tierTrack: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingHorizontal: 24, paddingVertical: 20, backgroundColor: COLORS.background.secondary, borderBottomWidth: 1, borderBottomColor: COLORS.borders.default },
  tierStep: { flex: 1, alignItems: 'center', position: 'relative' },
  tierCircle: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: COLORS.borders.default, backgroundColor: COLORS.background.tertiary, justifyContent: 'center', alignItems: 'center', zIndex: 2 },
  tierCircleActive: { backgroundColor: COLORS.brand.primary, borderColor: COLORS.brand.primary },
  tierStepNum: { color: COLORS.text.muted, fontSize: 13, fontWeight: '600' },
  tierStepLabel: { color: COLORS.text.muted, fontSize: 11, marginTop: 6, textAlign: 'center', fontWeight: '500' },
  tierStepLabelActive: { color: COLORS.brand.primary, fontWeight: '700' },
  tierLine: { position: 'absolute', top: 16, right: '-50%', width: '100%', height: 2, backgroundColor: COLORS.borders.default, zIndex: 1 },
  tierLineActive: { backgroundColor: COLORS.brand.primary },
  detailCaption: { color: COLORS.text.secondary, fontSize: 16, fontStyle: 'italic', marginTop: 16, marginBottom: 8, textAlign: 'center' },
  detailRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.borders.default },
  detailLabel: { color: COLORS.text.secondary, fontSize: 14, marginLeft: 12, minWidth: 110 },
  detailValue: { flex: 1, color: COLORS.text.primary, fontSize: 14, fontWeight: '500', textAlign: 'right' },
  bioText: { color: COLORS.text.primary, fontSize: 15, lineHeight: 22, marginBottom: 8 },
  detailFooter: { padding: 16, borderTopWidth: 1, borderTopColor: COLORS.borders.default, backgroundColor: COLORS.background.secondary },
  upgradeHint: { color: COLORS.text.secondary, fontSize: 13, textAlign: 'center', marginBottom: 12, lineHeight: 18 },
  spicyButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.brand.secondary, paddingVertical: 16, borderRadius: 30, ...shadow(COLORS.brand.secondary, 0.4) },
  spicyButtonText: { color: COLORS.text.primary, fontSize: 17, fontWeight: '700', letterSpacing: 0.3 },
  pendingBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: 'rgba(212,175,55,0.1)', borderRadius: 12, borderWidth: 1, borderColor: COLORS.brand.primary },
  pendingText: { flex: 1, color: COLORS.text.primary, fontSize: 13 },

  // Block/Report
  menuBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 5 },
  menuDropdown: { position: 'absolute', top: 56, right: 12, backgroundColor: COLORS.background.secondary, borderRadius: 12, borderWidth: 1, borderColor: COLORS.borders.default, minWidth: 180, zIndex: 10, ...shadow('#000', 0.4) },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 14 },
  menuRowText: { fontSize: 14, fontWeight: '500' },
  menuDivider: { height: 1, backgroundColor: COLORS.borders.default },
  reportOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  reportSheet: { backgroundColor: COLORS.background.primary, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '90%' },
  reportHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: COLORS.borders.default },
  blockedRow: { flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: COLORS.background.secondary, borderRadius: 12, marginBottom: 8, gap: 12 },
  blockedAvatar: { width: 48, height: 48, borderRadius: 24 },
  blockedName: { flex: 1, color: COLORS.text.primary, fontSize: 16, fontWeight: '500' },
  unblockBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: COLORS.brand.primary },
  unblockBtnText: { color: COLORS.brand.primary, fontSize: 13, fontWeight: '600' },

  // Admin Moderation Dashboard
  adminStatsRow: { flexDirection: 'row', padding: 12, gap: 8 },
  adminStatCard: { flex: 1, backgroundColor: COLORS.background.secondary, padding: 12, borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: COLORS.borders.default },
  adminStatVal: { color: COLORS.brand.primary, fontSize: 22, fontWeight: '800' },
  adminStatLabel: { color: COLORS.text.secondary, fontSize: 11, marginTop: 2, letterSpacing: 0.5 },
  reportCard: { backgroundColor: COLORS.background.secondary, borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: COLORS.borders.default },
  reportTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  reportReasonBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(245,158,11,0.15)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  reportReasonText: { color: COLORS.status.warning, fontSize: 12, fontWeight: '600' },
  repeatBadge: { backgroundColor: 'rgba(239,68,68,0.2)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  repeatBadgeText: { color: COLORS.status.error, fontSize: 11, fontWeight: '700' },
  reportUserRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8, padding: 8, backgroundColor: 'rgba(239,68,68,0.08)', borderRadius: 10 },
  reportUserAvatar: { width: 40, height: 40, borderRadius: 20 },
  reportUserLabel: { color: COLORS.text.muted, fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase' },
  reportUserName: { color: COLORS.text.primary, fontSize: 14, fontWeight: '600' },
  reportMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  reportMetaText: { color: COLORS.text.muted, fontSize: 12, flex: 1 },
  reportDescBox: { marginTop: 8, padding: 10, backgroundColor: COLORS.background.tertiary, borderRadius: 8, borderLeftWidth: 3, borderLeftColor: COLORS.brand.primary },
  reportDescText: { color: COLORS.text.primary, fontSize: 13, fontStyle: 'italic' },
  reportActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  reportActionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 10 },
  reportDismissBtn: { backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: COLORS.borders.default },
  reportBanBtn: { backgroundColor: COLORS.status.error },
  reportActionText: { color: COLORS.text.primary, fontWeight: '600', fontSize: 13 },
  adminNoteBox: { marginTop: 8, padding: 10, backgroundColor: COLORS.background.tertiary, borderRadius: 8 },
  adminNoteLabel: { color: COLORS.text.muted, fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 3 },
  adminNoteText: { color: COLORS.text.primary, fontSize: 13 },
  spareStyle1: { backgroundColor: COLORS.background.tertiary },

  // Trivia Games
  gameCard: { backgroundColor: COLORS.background.secondary, borderRadius: 20, padding: 32, alignItems: 'center', marginBottom: 16, borderWidth: 1, borderColor: COLORS.borders.default },
  gameCardTitle: { color: COLORS.text.primary, fontSize: 22, fontWeight: '700', marginTop: 12 },
  gameCardSub: { color: COLORS.text.secondary, fontSize: 13, marginTop: 4 },
  triviaCategory: { color: COLORS.brand.primary, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 12 },
  triviaQuestion: { color: COLORS.text.primary, fontSize: 20, lineHeight: 28 },
  answerBox: { backgroundColor: 'rgba(212,175,55,0.1)', borderRadius: 12, padding: 16, marginTop: 20, marginBottom: 20, borderWidth: 1, borderColor: COLORS.brand.primary },
  answerLabel: { color: COLORS.text.secondary, fontSize: 12, marginBottom: 4 },
  answerText: { color: COLORS.brand.primary, fontSize: 18, fontWeight: '600' },
  scoreTitle: { color: COLORS.brand.primary, fontSize: 48, fontWeight: '800', marginTop: 16 },
  scoreSub: { color: COLORS.text.secondary, fontSize: 16, marginTop: 8, marginBottom: 32 },

  // Onboarding
  onboardProgress: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingTop: 16, paddingBottom: 4 },
  onboardProgressDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.borders.default },
  onboardStepLabel: { textAlign: 'center', color: COLORS.text.muted, fontSize: 11, letterSpacing: 1.5, marginBottom: 8 },
  onboardContent: { padding: 24, paddingBottom: 40 },
  onboardTitle: { color: COLORS.text.primary, fontSize: 28, fontWeight: '800', marginBottom: 8 },
  onboardSubtitle: { color: COLORS.text.secondary, fontSize: 15, lineHeight: 22, marginBottom: 24 },
  onboardTierBox: { backgroundColor: COLORS.background.secondary, borderRadius: 16, padding: 20, gap: 16, marginTop: 8, borderWidth: 1, borderColor: COLORS.borders.default },
  onboardTierTitle: { color: COLORS.text.muted, fontSize: 12, letterSpacing: 1.5, fontWeight: '700', marginBottom: 4 },
  onboardTierRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  onboardTierDot: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  onboardTierNum: { color: COLORS.text.primary, fontWeight: '800', fontSize: 15 },
  onboardTierName: { color: COLORS.text.primary, fontSize: 16, fontWeight: '700' },
  onboardTierDesc: { color: COLORS.text.secondary, fontSize: 13, marginTop: 2 },
  onboardPhotoSlot: { width: '100%', aspectRatio: 1, borderRadius: 20, overflow: 'hidden', backgroundColor: COLORS.background.secondary, borderWidth: 2, borderColor: COLORS.brand.primary, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center' },
  onboardPhotoImg: { width: '100%', height: '100%' },
  onboardPhotoOverlay: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, backgroundColor: 'rgba(0,0,0,0.6)' },
  onboardPhotoOverlayText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  onboardPhotoEmpty: { alignItems: 'center', gap: 8, padding: 24 },
  onboardPhotoEmptyText: { color: COLORS.brand.primary, fontSize: 17, fontWeight: '600', marginTop: 4 },
  onboardPhotoHint: { color: COLORS.text.muted, fontSize: 12, marginTop: 4 },
  onboardFieldLabel: { color: COLORS.text.secondary, fontSize: 13, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase', marginTop: 20, marginBottom: 10 },
  onboardInput: { backgroundColor: COLORS.background.secondary, color: COLORS.text.primary, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16, borderWidth: 1, borderColor: COLORS.borders.default },
  onboardChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  onboardChip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 22, backgroundColor: COLORS.background.secondary, borderWidth: 1, borderColor: COLORS.borders.default },
  onboardChipActive: { backgroundColor: COLORS.brand.primary, borderColor: COLORS.brand.primary },
  onboardChipText: { color: COLORS.text.primary, fontSize: 14, fontWeight: '500' },
  onboardChipTextActive: { color: COLORS.background.primary, fontWeight: '700' },
  onboardCharCount: { color: COLORS.text.muted, fontSize: 11, textAlign: 'right', marginTop: 6 },
  onboardLocationBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16, borderRadius: 12, borderWidth: 1, borderColor: COLORS.brand.primary, backgroundColor: 'rgba(212,175,55,0.08)' },
  onboardLocationBtnText: { color: COLORS.brand.primary, fontSize: 15, fontWeight: '600' },
  onboardLocationBox: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: COLORS.background.secondary, borderRadius: 12, borderWidth: 1, borderColor: COLORS.status.success },
  onboardLocationLabel: { color: COLORS.text.primary, fontSize: 14, fontWeight: '600' },
  onboardLocationCoords: { color: COLORS.text.muted, fontSize: 12, marginTop: 2 },
  onboardSkipNote: { color: COLORS.text.muted, fontSize: 12, textAlign: 'center', marginTop: 20, fontStyle: 'italic' },
  onboardFooter: { flexDirection: 'row', gap: 12, padding: 16, borderTopWidth: 1, borderTopColor: COLORS.borders.default, backgroundColor: COLORS.background.primary },
  onboardBackBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 14, borderRadius: 30, borderWidth: 1, borderColor: COLORS.borders.default },
  onboardBackText: { color: COLORS.text.primary, fontSize: 15, fontWeight: '600' },
  onboardNextBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 30, backgroundColor: COLORS.brand.primary, ...shadow(COLORS.brand.primary, 0.4) },
  onboardNextDisabled: { backgroundColor: COLORS.borders.default, opacity: 0.5 },
  onboardNextText: { color: COLORS.background.primary, fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },

  // Onboarding extras (3-tier)
  tierHeaderBox: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: COLORS.background.secondary, borderRadius: 14, borderWidth: 1, borderColor: COLORS.borders.default, marginBottom: 16 },
  tierHeaderDot: { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center' },
  tierHeaderTitle: { color: COLORS.text.primary, fontSize: 18, fontWeight: '800' },
  tierHeaderSub: { color: COLORS.text.muted, fontSize: 12, marginTop: 2 },
  onboardPhotoSlotSm: { flex: 1, aspectRatio: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: COLORS.background.secondary, borderWidth: 2, borderColor: COLORS.brand.primary, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center' },
  onboardPhotoEmptySm: { alignItems: 'center', gap: 4 },
  onboardPhotoLabelSm: { color: COLORS.text.muted, fontSize: 12, fontWeight: '600' },
  photoRow: { flexDirection: 'row', gap: 10 },
  promptBlock: { backgroundColor: COLORS.background.secondary, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: COLORS.borders.default },
  promptQuestionBtn: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: COLORS.borders.default },
  promptQuestionText: { flex: 1, color: COLORS.brand.primary, fontSize: 14, fontWeight: '600' },
  promptAnswerInput: { color: COLORS.text.primary, fontSize: 15, minHeight: 56, paddingTop: 10, textAlignVertical: 'top' },
  promptPickerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  promptPickerSheet: { backgroundColor: COLORS.background.primary, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%' },
  promptPickerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: COLORS.borders.default },
  promptPickerTitle: { color: COLORS.text.primary, fontSize: 18, fontWeight: '700' },
  promptPickerOption: { padding: 16, backgroundColor: COLORS.background.secondary, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: COLORS.borders.default },
  promptPickerOptionText: { color: COLORS.text.primary, fontSize: 15 },

  // ID Verification Screen extras
  verifyPhotoSub: { color: COLORS.text.muted, fontSize: 11, marginTop: 2 },
  liveBadge: { position: 'absolute', top: 8, right: 8, backgroundColor: COLORS.status.error, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  liveBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  pendingBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginTop: 12, marginBottom: 4, backgroundColor: 'rgba(245,158,11,0.12)', borderWidth: 1, borderColor: COLORS.status.warning, borderRadius: 12 },
  pendingBoxText: { flex: 1, color: COLORS.text.primary, fontSize: 13 },

  // Live Selfie Camera Modal
  cameraScreen: { flex: 1, backgroundColor: '#000' },
  cameraView: { flex: 1 },
  cameraOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center' },
  cameraOval: { width: 240, height: 320, borderWidth: 3, borderColor: 'rgba(212,175,55,0.85)', borderRadius: 160 },
  cameraHint: { color: '#fff', fontSize: 14, fontWeight: '600', marginTop: 16, backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
  cameraControls: { position: 'absolute', bottom: 40, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: 24 },
  cameraCancelBtn: { width: 50, height: 50, borderRadius: 25, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' },
  cameraShutter: { width: 78, height: 78, borderRadius: 39, backgroundColor: '#fff', borderWidth: 4, borderColor: 'rgba(255,255,255,0.5)', justifyContent: 'center', alignItems: 'center' },
  cameraShutterInner: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#fff', borderWidth: 2, borderColor: '#000' },
  cameraFallback: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32, backgroundColor: COLORS.background.primary },
  cameraFallbackTitle: { color: COLORS.text.primary, fontSize: 20, fontWeight: '700', marginTop: 16 },
  cameraFallbackSub: { color: COLORS.text.secondary, fontSize: 14, marginTop: 8, textAlign: 'center', lineHeight: 20 },

  // Admin verifications
  verifyAdminCard: { backgroundColor: COLORS.background.secondary, borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: COLORS.borders.default },
  verifyAdminRow: { flexDirection: 'row', gap: 8 },
  verifyAdminCol: { flex: 1, alignItems: 'center' },
  verifyAdminColLabel: { color: COLORS.text.muted, fontSize: 11, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 },
  verifyAdminPhoto: { width: '100%', aspectRatio: 1, borderRadius: 10, backgroundColor: COLORS.background.tertiary },
  verifyAdminName: { color: COLORS.text.primary, fontSize: 16, fontWeight: '700', marginTop: 12 },
  verifyAdminSub: { color: COLORS.text.muted, fontSize: 12, marginTop: 2 },
  verifyAdminActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  adminTabBar: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: COLORS.borders.default, marginBottom: 8 },
  adminTab: { flex: 1, paddingVertical: 12, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  adminTabActive: { borderBottomColor: COLORS.brand.primary },
  adminTabText: { color: COLORS.text.muted, fontSize: 14, fontWeight: '600' },
  adminTabTextActive: { color: COLORS.brand.primary },
});

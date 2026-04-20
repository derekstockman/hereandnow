# Ember Dating App - Product Requirements Document

## Overview
Ember is a premium dating application with a 3-tiered profile system, designed with a luxurious black, red, and gold aesthetic. The app features swipe-based matching, venue/event discovery with check-in functionality, and gamification elements.

## Core Features

### 1. Authentication System
- Email/password registration and login
- Google Sign-In (planned)
- Apple Sign-In (planned)
- Biometric authentication (Face ID/Touch ID)
- JWT-based session management (30-day expiry)

### 2. 3-Tiered Profile System

#### Tier 1 - Initial (Swiping)
- Single primary photo
- Caption (3 options: gym, binging, errands)
- Conversation starter question & answer
- Member types tags
- Verification badge

#### Tier 2 - Possible (After Mutual Swipe)
- 2-3 additional photos
- Last name
- Essential fields: age, gender, looking_for, height, body_type, ethnicity, religion, education, occupation, company, location

#### Tier 3 - Getting Spicy (Full Access)
- Complete profile: bio, interests, hobbies, favorites, languages, zodiac, lifestyle preferences
- In-app messaging enabled
- Games access (trivia)
- All 30 profile fields visible

### 3. Swipe & Matching
- Location-based discovery with distance filtering
- 10 right swipes per day limit (per tier)
- Mutual swipe creates "Possible" match
- Both users must approve to upgrade to "Spicy" tier

### 4. User Metrics Dashboard
- Profile views count
- Likes received/given
- Possible matches count
- Spicy matches count
- Views → Likes conversion ratio
- Likes → Spicy conversion ratio
- Daily swipes remaining

### 5. Member Types (User Categories)
- Gamer
- Workout Junkie
- Avid Reader
- World Traveler
- Foodie
- Music Lover
- Outdoor Adventurer
- Creative Artist
- Tech Enthusiast
- Movie Buff

### 6. Venues & Events (Planned/Partial)
- Google Places API integration for nearby venues
- Ticketmaster API for events
- Categories: Bars, Restaurants, Coffee Shops, Parks, Athletic Fields, Concert Venues, Amusement Parks, Shopping Malls
- Geolocation check-in (0.1 miles radius required)

### 7. Messaging (Tier 3 Only)
- Text messages
- Klipy GIF integration
- Read receipts

### 8. Games (Tier 3 Only)
- General trivia via jService API
- Music trivia via TheAudioDB API
- Score tracking per match

### 9. Verification System
- Basic ID + Selfie verification
- Meta/Facebook verified status check

## Technical Stack

### Backend
- FastAPI (Python)
- MongoDB (Motor async driver)
- JWT authentication
- External APIs: Google Places, Ticketmaster, Klipy, Meta Graph API

### Frontend
- React Native with Expo SDK 54
- Expo Router for navigation
- StyleSheet-based styling
- Black/Red/Gold luxury theme

## API Endpoints

### Authentication
- POST /api/auth/register
- POST /api/auth/login
- POST /api/auth/google
- POST /api/auth/apple

### Users
- GET /api/users/me
- PUT /api/users/me
- GET /api/users/{user_id}
- GET /api/users/me/metrics

### Discovery & Matching
- GET /api/discover
- POST /api/swipe
- GET /api/matches
- POST /api/matches/{match_id}/upgrade

### Messaging
- GET /api/matches/{match_id}/messages
- POST /api/matches/{match_id}/messages

### Venues & Check-in
- GET /api/venues/nearby
- GET /api/events/nearby
- POST /api/checkin
- POST /api/checkout
- GET /api/checkins/active
- GET /api/checkins/nearby

### Games
- GET /api/games/trivia
- GET /api/games/music-trivia
- POST /api/games/score

### GIFs
- GET /api/gifs/search
- GET /api/gifs/trending

### Verification
- POST /api/verify/id
- POST /api/verify/meta

### Utilities
- GET /api/conversation-starters
- GET /api/member-types

## Design System
- Background: #050505 (primary), #121212 (secondary), #1A1A1A (tertiary)
- Brand: #D4AF37 (gold primary), #8B0000 (red secondary), #FFD700 (gold accent)
- Text: #FFFFFF (primary), #A1A1AA (secondary), #71717A (muted)
- Borders: #27272A (default), #D4AF37 (active)
- Status: #10B981 (success), #EF4444 (error), #F59E0B (warning)

## Current Status
- ✅ Authentication (email/password + biometric)
- ✅ **Firebase Google Sign-In** (verified working end-to-end)
- ✅ **Firebase Apple Sign-In** (verified working end-to-end with Services ID `com.hereandnowapp.hereandnow.signin`)
- ✅ Meta OAuth button (UI wired, ready for full OAuth flow)
- ✅ User profiles with 30 fields (full editor with photo upload)
- ✅ 3-tier profile system
- ✅ Swipe-based matching
- ✅ Daily swipe limits (10/day)
- ✅ Location-based discovery
- ✅ User metrics tracking
- ✅ Member types categorization
- ✅ Profile Editor (30 fields modal)
- ✅ Identity Verification (ID+Selfie + Meta OAuth)
- ✅ Venues/Events Check-In with Google Places + Ticketmaster
- ✅ 0.1 mile geolocation enforcement for check-ins
- ✅ Chat UI with Klipy GIF picker
- ✅ **Real-time messaging via WebSocket** (`/api/ws/{user_id}`) with typing indicators & online/offline status
- ✅ Trivia Games (General via jService, Music via TheAudioDB)
- ✅ **Push notifications via expo-notifications + Expo Push Service** — fires on new messages & matches when recipient is OFFLINE (no active WebSocket). Tap handler navigates to match/chat.
- ✅ **Match Detail screen with Tier upgrade UI** — photo carousel, tier progression indicator, context-aware CTAs (Approve → Spicy / Waiting for them / Open Chat)
- ✅ **Multi-photo uploader** for Tier 2 `additional_photos` in Profile Editor (add/remove/reorder, max 3, base64 encoded)
- ✅ **Safety features: Block User & Report Profile** (App Store compliant) — kebab menu in Match Detail, 6 report reasons, blocked users list with unblock, block filters out users from discover bidirectionally and removes existing matches
- ⏳ Message read receipts via WebSocket

## Bundle Identifiers
- iOS Bundle ID: `com.hereandnowapp.hereandnow`
- Android Package: `com.hereandnowapp.hereandnow`
- Apple Services ID (Sign in with Apple): `com.hereandnowapp.hereandnow.signin`

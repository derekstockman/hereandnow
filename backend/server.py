from fastapi import FastAPI, APIRouter, HTTPException, Depends, Query, UploadFile, File, WebSocket, WebSocketDisconnect
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional, Dict, Any
import uuid
from datetime import datetime, timezone, timedelta
import jwt
import bcrypt
import httpx
import math
from enum import Enum
import base64
import random

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ.get('DB_NAME', 'ember_dating')]

# External API Keys
GOOGLE_PLACES_API_KEY = os.environ.get('GOOGLE_PLACES_API_KEY', 'AIzaSyDgMiVaxD_LpvCBNt07SI6ppzTf5L8rm0U')
TICKETMASTER_API_KEY = os.environ.get('TICKETMASTER_API_KEY', 'yGxqfRWL6whI5euH7hsAsr2xKdXQau1A')
KLIPY_API_KEY = os.environ.get('KLIPY_API_KEY', 'ZDIgmhjYikNJKk0C3chqAAQcB2uygu1N26FVW1BTGrLbZVk2ZqYDd9gMMkKCwAwl')
FACEBOOK_APP_ID = os.environ.get('FACEBOOK_APP_ID', '602501115970826')

JWT_SECRET = os.environ.get('JWT_SECRET', 'ember_dating_super_secret_key_2024')
JWT_ALGORITHM = "HS256"

# Create the main app
app = FastAPI(title="Here and Now Dating API", version="1.0.0")

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

security = HTTPBearer(auto_error=False)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# ==================== ENUMS ====================
class MemberType(str, Enum):
    GAMER = "gamer"
    WORKOUT_JUNKIE = "workout_junkie"
    AVID_READER = "avid_reader"
    WORLD_TRAVELER = "world_traveler"
    FOODIE = "foodie"
    MUSIC_LOVER = "music_lover"
    OUTDOOR_ADVENTURER = "outdoor_adventurer"
    CREATIVE_ARTIST = "creative_artist"
    TECH_ENTHUSIAST = "tech_enthusiast"
    MOVIE_BUFF = "movie_buff"

class ProfileTier(str, Enum):
    INITIAL = "initial"  # Single pic + caption + conversation starter
    POSSIBLE = "possible"  # 2-3 more photos + essential fields
    SPICY = "spicy"  # Full profile + messaging

class CaptionType(str, Enum):
    GYM = "me heading to the gym"
    BINGING = "me getting comfy for some binging"
    ERRANDS = "me everyday running errands"

class VerificationStatus(str, Enum):
    UNVERIFIED = "unverified"
    PENDING = "pending"
    VERIFIED = "verified"
    META_VERIFIED = "meta_verified"
    REJECTED = "rejected"

# ==================== MODELS ====================
class ConversationStarter(BaseModel):
    question: str
    answer: str

class UserLocation(BaseModel):
    latitude: float
    longitude: float
    city: Optional[str] = None
    country: Optional[str] = None

class UserProfile(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    email: EmailStr
    password_hash: Optional[str] = None
    
    # Tier 1 - Initial Profile (for swiping)
    first_name: str
    primary_photo: Optional[str] = None  # base64 encoded
    caption_type: CaptionType = CaptionType.ERRANDS
    conversation_starter: Optional[ConversationStarter] = None
    conversation_starters: List[ConversationStarter] = []  # up to 5 progressive prompts
    
    # Tier 2 - Possible (after mutual swipe)
    last_name: Optional[str] = None
    additional_photos: List[str] = []  # 2-3 more photos, base64 encoded
    age: Optional[int] = None
    gender: Optional[str] = None
    looking_for: Optional[str] = None
    height: Optional[str] = None
    body_type: Optional[str] = None
    ethnicity: Optional[str] = None
    religion: Optional[str] = None
    education: Optional[str] = None
    occupation: Optional[str] = None
    company: Optional[str] = None
    income_range: Optional[str] = None
    
    # Tier 3 - Getting Spicy (full profile + messaging)
    bio: Optional[str] = None
    interests: List[str] = []
    hobbies: List[str] = []
    favorite_music: Optional[str] = None
    favorite_movies: Optional[str] = None
    favorite_books: Optional[str] = None
    favorite_foods: Optional[str] = None
    languages: List[str] = []
    zodiac_sign: Optional[str] = None
    drinking: Optional[str] = None
    smoking: Optional[str] = None
    kids: Optional[str] = None
    pets: Optional[str] = None
    relationship_goal: Optional[str] = None
    
    # Activity & Fitness
    walking_speed: Optional[float] = None  # mph
    running_speed: Optional[float] = None  # mph
    fitness_level: Optional[str] = None
    
    # Location & Settings
    location: Optional[UserLocation] = None
    max_distance: int = 50  # miles
    age_range_min: int = 18
    age_range_max: int = 99
    
    # Member Type & Preferences
    member_types: List[MemberType] = []
    preferred_member_types: List[MemberType] = []
    
    # Verification
    verification_status: VerificationStatus = VerificationStatus.UNVERIFIED
    id_photo: Optional[str] = None
    selfie_photo: Optional[str] = None
    meta_access_token: Optional[str] = None
    
    # Push notifications
    push_token: Optional[str] = None
    
    # Moderation
    is_admin: bool = False
    is_banned: bool = False
    banned_reason: Optional[str] = None
    banned_at: Optional[datetime] = None
    
    # Metrics
    profile_views: int = 0
    likes_received: int = 0
    likes_given: int = 0
    matches_possible: int = 0
    matches_spicy: int = 0
    
    # Swipe limits (resets daily)
    swipes_today: int = 0
    last_swipe_reset: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    
    # Onboarding
    onboarded: bool = False
    
    # Timestamps
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    last_active: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class UserCreate(BaseModel):
    email: EmailStr
    password: str
    first_name: str
    caption_type: CaptionType = CaptionType.ERRANDS

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class UserUpdate(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    primary_photo: Optional[str] = None
    additional_photos: Optional[List[str]] = None
    caption_type: Optional[CaptionType] = None
    conversation_starter: Optional[ConversationStarter] = None
    conversation_starters: Optional[List[ConversationStarter]] = None
    age: Optional[int] = None
    gender: Optional[str] = None
    looking_for: Optional[str] = None
    height: Optional[str] = None
    body_type: Optional[str] = None
    ethnicity: Optional[str] = None
    religion: Optional[str] = None
    education: Optional[str] = None
    occupation: Optional[str] = None
    company: Optional[str] = None
    income_range: Optional[str] = None
    bio: Optional[str] = None
    interests: Optional[List[str]] = None
    hobbies: Optional[List[str]] = None
    favorite_music: Optional[str] = None
    favorite_movies: Optional[str] = None
    favorite_books: Optional[str] = None
    favorite_foods: Optional[str] = None
    languages: Optional[List[str]] = None
    zodiac_sign: Optional[str] = None
    drinking: Optional[str] = None
    smoking: Optional[str] = None
    kids: Optional[str] = None
    pets: Optional[str] = None
    relationship_goal: Optional[str] = None
    walking_speed: Optional[float] = None
    running_speed: Optional[float] = None
    fitness_level: Optional[str] = None
    location: Optional[UserLocation] = None
    max_distance: Optional[int] = None
    age_range_min: Optional[int] = None
    age_range_max: Optional[int] = None
    member_types: Optional[List[MemberType]] = None
    preferred_member_types: Optional[List[MemberType]] = None
    onboarded: Optional[bool] = None

class Match(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    target_user_id: str
    tier: ProfileTier = ProfileTier.INITIAL
    user_approved: bool = False
    target_approved: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Swipe(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    target_user_id: str
    direction: str  # "left" or "right"
    tier: ProfileTier = ProfileTier.INITIAL
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Message(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    match_id: str
    sender_id: str
    receiver_id: str
    content: str
    content_type: str = "text"  # text, gif, image
    gif_url: Optional[str] = None
    read: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MessageCreate(BaseModel):
    match_id: str
    receiver_id: str
    content: str
    content_type: str = "text"
    gif_url: Optional[str] = None

class Venue(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    place_id: str  # Google Places ID
    name: str
    category: str  # bar, restaurant, coffee_shop, park, athletic_field, etc.
    address: str
    latitude: float
    longitude: float
    rating: Optional[float] = None
    photo_url: Optional[str] = None
    cached_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Event(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    event_id: str  # Ticketmaster event ID
    name: str
    venue_name: str
    category: str
    start_date: datetime
    latitude: float
    longitude: float
    image_url: Optional[str] = None
    ticket_url: Optional[str] = None
    cached_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class CheckIn(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    venue_id: Optional[str] = None
    event_id: Optional[str] = None
    venue_name: str
    latitude: float
    longitude: float
    checked_in_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    checked_out_at: Optional[datetime] = None

class CheckInCreate(BaseModel):
    venue_id: Optional[str] = None
    event_id: Optional[str] = None
    venue_name: str
    latitude: float
    longitude: float

class GameScore(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    match_id: str
    game_type: str  # trivia, music_trivia
    score: int
    questions_answered: int
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class BlockRequest(BaseModel):
    user_id: str

class ReportRequest(BaseModel):
    user_id: str
    reason: str  # inappropriate_photos | harassment | spam | fake_profile | underage | other
    description: Optional[str] = None

class Block(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    blocker_id: str
    blocked_id: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Report(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    reporter_id: str
    reported_id: str
    reason: str
    description: Optional[str] = None
    status: str = "pending"  # pending | reviewed | resolved
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

# ==================== HELPER FUNCTIONS ====================
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()

def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode(), password_hash.encode())

def create_token(user_id: str, email: str) -> str:
    payload = {
        "sub": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(days=30),
        "iat": datetime.now(timezone.utc)
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def decode_token(token: str) -> Dict:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)) -> Dict:
    if not credentials:
        raise HTTPException(status_code=401, detail="Not authenticated")
    payload = decode_token(credentials.credentials)
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.get("is_banned"):
        raise HTTPException(status_code=403, detail="Account has been suspended")
    return user

async def get_current_admin(current_user: Dict = Depends(get_current_user)) -> Dict:
    """Dependency that requires the current user to be an admin."""
    if not current_user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user

def calculate_distance(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate distance between two points in miles using Haversine formula"""
    R = 3959  # Earth's radius in miles
    
    lat1_rad = math.radians(lat1)
    lat2_rad = math.radians(lat2)
    delta_lat = math.radians(lat2 - lat1)
    delta_lon = math.radians(lon2 - lon1)
    
    a = math.sin(delta_lat/2)**2 + math.cos(lat1_rad) * math.cos(lat2_rad) * math.sin(delta_lon/2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))
    
    return R * c

# ==================== WEBSOCKET CONNECTION MANAGER ====================
class ConnectionManager:
    def __init__(self):
        # user_id -> list of WebSocket connections (user can have multiple tabs/devices)
        self.active_connections: Dict[str, List[WebSocket]] = {}

    async def connect(self, user_id: str, websocket: WebSocket):
        await websocket.accept()
        if user_id not in self.active_connections:
            self.active_connections[user_id] = []
        self.active_connections[user_id].append(websocket)
        logger.info(f"WebSocket connected for user {user_id}. Total connections: {len(self.active_connections[user_id])}")

    def disconnect(self, user_id: str, websocket: WebSocket):
        if user_id in self.active_connections:
            try:
                self.active_connections[user_id].remove(websocket)
                if not self.active_connections[user_id]:
                    del self.active_connections[user_id]
            except ValueError:
                pass
            logger.info(f"WebSocket disconnected for user {user_id}")

    async def send_to_user(self, user_id: str, payload: dict):
        """Send a JSON payload to all active connections of a specific user."""
        if user_id not in self.active_connections:
            return
        dead = []
        for ws in self.active_connections[user_id]:
            try:
                await ws.send_json(payload)
            except Exception as e:
                logger.warning(f"Failed to send WS message to {user_id}: {e}")
                dead.append(ws)
        for ws in dead:
            self.disconnect(user_id, ws)

manager = ConnectionManager()

# ==================== PUSH NOTIFICATIONS (Expo Push Service) ====================
EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"

async def send_push_notification(
    push_token: str,
    title: str,
    body: str,
    data: Optional[Dict] = None,
):
    """Send a push notification via Expo Push Service.
    Only fires for valid ExponentPushToken[...] format tokens.
    """
    if not push_token or not push_token.startswith("ExponentPushToken"):
        return
    
    payload = {
        "to": push_token,
        "title": title,
        "body": body,
        "sound": "default",
        "priority": "high",
        "data": data or {},
    }
    
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(
                EXPO_PUSH_URL,
                json=payload,
                headers={"Content-Type": "application/json", "Accept": "application/json"},
            )
            if response.status_code != 200:
                logger.warning(f"Push notification failed: {response.status_code} {response.text[:200]}")
            else:
                logger.info(f"Push notification sent to {push_token[:30]}...")
    except Exception as e:
        logger.warning(f"Push notification error: {e}")

async def notify_user(user_id: str, title: str, body: str, data: Optional[Dict] = None):
    """Send push notification to user ONLY if they don't have an active WebSocket connection."""
    if user_id in manager.active_connections:
        # User is online via WebSocket, no push needed
        return
    user = await db.users.find_one({"id": user_id}, {"push_token": 1, "_id": 0})
    if user and user.get("push_token"):
        await send_push_notification(user["push_token"], title, body, data)

# ==================== CONVERSATION STARTERS ====================
CONVERSATION_STARTERS = [
    "What's the best trip you've ever taken?",
    "What would your perfect weekend look like?",
    "If you could have dinner with anyone, living or dead, who would it be?",
    "What's your go-to comfort food?",
    "What's a skill you'd love to learn?",
    "What's the last show you binge-watched?",
    "Beach vacation or mountain getaway?",
    "What's your hidden talent?",
    "Coffee or tea person?",
    "What's your favorite way to unwind after a long day?",
    "What's on your bucket list?",
    "If you won the lottery, what's the first thing you'd do?",
    "What's your guilty pleasure song?",
    "Early bird or night owl?",
    "What's the best advice you've ever received?"
]

# ==================== AUTH ENDPOINTS ====================
@api_router.post("/auth/register")
async def register(user_data: UserCreate):
    """Register a new user"""
    existing = await db.users.find_one({"email": user_data.email}, {"_id": 0})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    user = UserProfile(
        email=user_data.email,
        password_hash=hash_password(user_data.password),
        first_name=user_data.first_name,
        caption_type=user_data.caption_type,
        conversation_starter=ConversationStarter(
            question=random.choice(CONVERSATION_STARTERS),
            answer=""
        )
    )
    
    await db.users.insert_one(user.model_dump())
    token = create_token(user.id, user.email)
    
    return {
        "token": token,
        "user": {k: v for k, v in user.model_dump().items() if k != "password_hash" and k != "_id"}
    }

@api_router.post("/auth/login")
async def login(login_data: UserLogin):
    """Login with email and password"""
    user = await db.users.find_one({"email": login_data.email}, {"_id": 0})
    if not user or not verify_password(login_data.password, user.get("password_hash", "")):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    
    # Update last active
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"last_active": datetime.now(timezone.utc)}}
    )
    
    token = create_token(user["id"], user["email"])
    user_response = {k: v for k, v in user.items() if k != "password_hash" and k != "_id"}
    
    return {"token": token, "user": user_response}

class SocialAuthRequest(BaseModel):
    id_token: Optional[str] = None
    email: EmailStr
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    photo_url: Optional[str] = None
    provider: str = "google"  # "google" or "apple"
    firebase_uid: Optional[str] = None

@api_router.post("/auth/google")
async def google_auth(req: SocialAuthRequest):
    """Authenticate with Google (via Firebase)"""
    email = req.email
    existing = await db.users.find_one({"email": email}, {"_id": 0})
    
    if existing:
        token = create_token(existing["id"], existing["email"])
        return {"token": token, "user": {k: v for k, v in existing.items() if k != "password_hash" and k != "_id"}}
    
    # Create new user from Google info
    user = UserProfile(
        email=email,
        first_name=req.first_name or email.split("@")[0],
        last_name=req.last_name,
        primary_photo=req.photo_url,
        conversation_starter=ConversationStarter(
            question=random.choice(CONVERSATION_STARTERS),
            answer=""
        )
    )
    
    await db.users.insert_one(user.model_dump())
    token = create_token(user.id, user.email)
    
    return {
        "token": token,
        "user": {k: v for k, v in user.model_dump().items() if k != "password_hash" and k != "_id"}
    }

@api_router.post("/auth/apple")
async def apple_auth(req: SocialAuthRequest):
    """Authenticate with Apple (via Firebase)"""
    email = req.email
    existing = await db.users.find_one({"email": email}, {"_id": 0})
    
    if existing:
        token = create_token(existing["id"], existing["email"])
        return {"token": token, "user": {k: v for k, v in existing.items() if k != "password_hash" and k != "_id"}}
    
    user = UserProfile(
        email=email,
        first_name=req.first_name or email.split("@")[0],
        last_name=req.last_name,
        conversation_starter=ConversationStarter(
            question=random.choice(CONVERSATION_STARTERS),
            answer=""
        )
    )
    
    await db.users.insert_one(user.model_dump())
    token = create_token(user.id, user.email)
    
    return {
        "token": token,
        "user": {k: v for k, v in user.model_dump().items() if k != "password_hash" and k != "_id"}
    }

# ==================== USER PROFILE ENDPOINTS ====================
@api_router.get("/users/me")
async def get_current_user_profile(current_user: Dict = Depends(get_current_user)):
    """Get current user's profile"""
    return {k: v for k, v in current_user.items() if k != "password_hash" and k != "_id"}

@api_router.put("/users/me")
async def update_user_profile(
    update_data: UserUpdate,
    current_user: Dict = Depends(get_current_user)
):
    """Update current user's profile"""
    update_dict = {k: v for k, v in update_data.model_dump().items() if v is not None}
    update_dict["updated_at"] = datetime.now(timezone.utc)
    
    if update_dict:
        await db.users.update_one(
            {"id": current_user["id"]},
            {"$set": update_dict}
        )
    
    updated_user = await db.users.find_one({"id": current_user["id"]}, {"_id": 0})
    return {k: v for k, v in updated_user.items() if k != "password_hash" and k != "_id"}

@api_router.get("/users/{user_id}")
async def get_user_profile(
    user_id: str,
    current_user: Dict = Depends(get_current_user)
):
    """Get another user's profile based on match tier"""
    # Check if there's a match between users
    match = await db.matches.find_one({
        "$or": [
            {"user_id": current_user["id"], "target_user_id": user_id},
            {"user_id": user_id, "target_user_id": current_user["id"]}
        ]
    }, {"_id": 0})
    
    user = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Increment profile views
    await db.users.update_one(
        {"id": user_id},
        {"$inc": {"profile_views": 1}}
    )
    
    # Determine what to show based on tier
    tier = match.get("tier", ProfileTier.INITIAL) if match else ProfileTier.INITIAL
    
    # Base fields (Tier 1 - Initial)
    tier1_fields = ["id", "first_name", "primary_photo", "caption_type", 
                    "conversation_starter", "member_types", "verification_status", "age"]
    
    # Tier 2 - Possible
    tier2_fields = tier1_fields + ["last_name", "additional_photos", "gender", "looking_for",
                                    "height", "body_type", "ethnicity", "religion", "education",
                                    "occupation", "company", "location"]
    
    # Tier 3 - Spicy (full profile)
    tier3_fields = list(user.keys())
    
    if tier == ProfileTier.SPICY:
        allowed_fields = tier3_fields
    elif tier == ProfileTier.POSSIBLE:
        allowed_fields = tier2_fields
    else:
        allowed_fields = tier1_fields
    
    filtered_user = {k: v for k, v in user.items() if k in allowed_fields and k != "password_hash" and k != "_id"}
    filtered_user["current_tier"] = tier
    
    return filtered_user

@api_router.get("/users/me/metrics")
async def get_user_metrics(current_user: Dict = Depends(get_current_user)):
    """Get user's metrics dashboard"""
    return {
        "profile_views": current_user.get("profile_views", 0),
        "likes_received": current_user.get("likes_received", 0),
        "likes_given": current_user.get("likes_given", 0),
        "matches_possible": current_user.get("matches_possible", 0),
        "matches_spicy": current_user.get("matches_spicy", 0),
        "views_to_likes_ratio": round(
            current_user.get("likes_received", 0) / max(current_user.get("profile_views", 1), 1) * 100, 1
        ),
        "likes_to_spicy_ratio": round(
            current_user.get("matches_spicy", 0) / max(current_user.get("matches_possible", 1), 1) * 100, 1
        ),
        "swipes_today": current_user.get("swipes_today", 0),
        "swipes_remaining": 10 - current_user.get("swipes_today", 0)
    }

class PushTokenRequest(BaseModel):
    push_token: str

@api_router.post("/users/me/push-token")
async def register_push_token(
    req: PushTokenRequest,
    current_user: Dict = Depends(get_current_user),
):
    """Register or update the user's Expo push notification token."""
    await db.users.update_one(
        {"id": current_user["id"]},
        {"$set": {"push_token": req.push_token, "updated_at": datetime.now(timezone.utc)}}
    )
    return {"status": "registered"}

# ==================== DISCOVERY & SWIPE ENDPOINTS ====================
@api_router.get("/discover")
async def discover_users(
    current_user: Dict = Depends(get_current_user),
    limit: int = Query(default=10, le=50)
):
    """Get users to swipe on based on preferences and location"""
    user_location = current_user.get("location")
    max_distance = current_user.get("max_distance", 50)
    age_min = current_user.get("age_range_min", 18)
    age_max = current_user.get("age_range_max", 99)
    preferred_types = current_user.get("preferred_member_types", [])
    
    # Get users already swiped on
    swiped = await db.swipes.find(
        {"user_id": current_user["id"]},
        {"target_user_id": 1, "_id": 0}
    ).to_list(10000)
    swiped_ids = [s["target_user_id"] for s in swiped]
    swiped_ids.append(current_user["id"])  # Exclude self

    # Exclude users I blocked AND users who blocked me
    blocks_i_made = await db.blocks.find(
        {"blocker_id": current_user["id"]}, {"blocked_id": 1, "_id": 0}
    ).to_list(1000)
    blocks_against_me = await db.blocks.find(
        {"blocked_id": current_user["id"]}, {"blocker_id": 1, "_id": 0}
    ).to_list(1000)
    blocked_ids = [b["blocked_id"] for b in blocks_i_made] + [b["blocker_id"] for b in blocks_against_me]
    swiped_ids = list(set(swiped_ids + blocked_ids))
    
    # Build query - age is optional, so use $or to include users without age
    query = {
        "id": {"$nin": swiped_ids},
        "$or": [
            {"age": {"$gte": age_min, "$lte": age_max}},
            {"age": {"$exists": False}},
            {"age": None}
        ]
    }
    
    if preferred_types:
        query["member_types"] = {"$in": preferred_types}
    
    # Get potential matches
    users = await db.users.find(query, {"_id": 0}).to_list(limit * 3)
    
    # Filter by distance if location available
    if user_location:
        filtered_users = []
        for user in users:
            if user.get("location"):
                distance = calculate_distance(
                    user_location["latitude"], user_location["longitude"],
                    user["location"]["latitude"], user["location"]["longitude"]
                )
                if distance <= max_distance:
                    user["distance"] = round(distance, 1)
                    filtered_users.append(user)
            else:
                filtered_users.append(user)
        users = filtered_users[:limit]
    else:
        users = users[:limit]
    
    # Return only tier 1 fields for swiping
    tier1_fields = ["id", "first_name", "primary_photo", "caption_type",
                    "conversation_starter", "member_types", "verification_status",
                    "age", "gender", "looking_for", "distance"]

    def _tier1(u):
        out = {k: v for k, v in u.items() if k in tier1_fields}
        if u.get("conversation_starters"):
            out["conversation_starters"] = u["conversation_starters"][:1]
        return out

    return [_tier1(u) for u in users]

@api_router.post("/swipe")
async def swipe(
    target_user_id: str,
    direction: str,  # "left" or "right"
    current_user: Dict = Depends(get_current_user)
):
    """Swipe on a user"""
    # Check daily swipe limit
    last_reset = current_user.get("last_swipe_reset")
    if last_reset:
        if isinstance(last_reset, str):
            last_reset = datetime.fromisoformat(last_reset.replace('Z', '+00:00'))
        # Ensure timezone-aware comparison
        if last_reset.tzinfo is None:
            last_reset = last_reset.replace(tzinfo=timezone.utc)
        elif not hasattr(last_reset, 'tzinfo'):
            # Handle datetime objects from MongoDB
            last_reset = last_reset.replace(tzinfo=timezone.utc) if last_reset.tzinfo is None else last_reset
        if (datetime.now(timezone.utc) - last_reset).days >= 1:
            # Reset swipes
            await db.users.update_one(
                {"id": current_user["id"]},
                {"$set": {"swipes_today": 0, "last_swipe_reset": datetime.now(timezone.utc)}}
            )
            current_user["swipes_today"] = 0
    
    if direction == "right" and current_user.get("swipes_today", 0) >= 10:
        raise HTTPException(status_code=429, detail="Daily swipe limit reached (10 right swipes per day)")
    
    # Record swipe
    swipe = Swipe(
        user_id=current_user["id"],
        target_user_id=target_user_id,
        direction=direction
    )
    await db.swipes.insert_one(swipe.model_dump())
    
    # Update swipe count for right swipes
    if direction == "right":
        await db.users.update_one(
            {"id": current_user["id"]},
            {"$inc": {"swipes_today": 1, "likes_given": 1}}
        )
        
        # Update target's likes received
        await db.users.update_one(
            {"id": target_user_id},
            {"$inc": {"likes_received": 1}}
        )
        
        # Check for mutual like (match)
        mutual_swipe = await db.swipes.find_one({
            "user_id": target_user_id,
            "target_user_id": current_user["id"],
            "direction": "right"
        }, {"_id": 0})
        
        if mutual_swipe:
            # Create match at POSSIBLE tier
            match = Match(
                user_id=current_user["id"],
                target_user_id=target_user_id,
                tier=ProfileTier.POSSIBLE,
                user_approved=True,
                target_approved=True
            )
            await db.matches.insert_one(match.model_dump())
            
            # Update metrics
            await db.users.update_one(
                {"id": current_user["id"]},
                {"$inc": {"matches_possible": 1}}
            )
            await db.users.update_one(
                {"id": target_user_id},
                {"$inc": {"matches_possible": 1}}
            )
            
            # Push notifications for BOTH users about the new match
            current_name = current_user.get("first_name", "Someone")
            target = await db.users.find_one({"id": target_user_id}, {"first_name": 1, "_id": 0})
            target_name = target.get("first_name", "Someone") if target else "Someone"
            await notify_user(
                target_user_id,
                title="It's a Match! 🔥",
                body=f"You and {current_name} just matched! Check them out.",
                data={"type": "match", "match_id": match.id, "other_user_id": current_user["id"]},
            )
            await notify_user(
                current_user["id"],
                title="It's a Match! 🔥",
                body=f"You and {target_name} just matched! Check them out.",
                data={"type": "match", "match_id": match.id, "other_user_id": target_user_id},
            )
            
            return {"matched": True, "match_id": match.id, "tier": ProfileTier.POSSIBLE}
    
    return {"matched": False}

# ==================== MATCH ENDPOINTS ====================
@api_router.get("/matches")
async def get_matches(
    tier: Optional[ProfileTier] = None,
    current_user: Dict = Depends(get_current_user)
):
    """Get user's matches"""
    query = {
        "$or": [
            {"user_id": current_user["id"]},
            {"target_user_id": current_user["id"]}
        ]
    }
    
    if tier:
        query["tier"] = tier
    
    matches = await db.matches.find(query, {"_id": 0}).to_list(1000)
    
    # Get user details for each match
    result = []
    for match in matches:
        other_user_id = match["target_user_id"] if match["user_id"] == current_user["id"] else match["user_id"]
        other_user = await db.users.find_one({"id": other_user_id}, {"_id": 0})
        
        if other_user:
            # Filter fields based on tier
            tier_value = match.get("tier", ProfileTier.INITIAL)
            
            if tier_value == ProfileTier.SPICY:
                user_data = {k: v for k, v in other_user.items() if k != "password_hash" and k != "_id"}
                # Tier 3: all 5 prompts + all photos
                if other_user.get("conversation_starters"):
                    user_data["conversation_starters"] = other_user["conversation_starters"][:5]
                if other_user.get("additional_photos"):
                    user_data["additional_photos"] = other_user["additional_photos"][:4]
            elif tier_value == ProfileTier.POSSIBLE:
                tier2_fields = ["id", "first_name", "last_name", "primary_photo",
                               "age", "gender", "caption_type", "conversation_starter", "member_types",
                               "verification_status", "location", "occupation", "bio", "looking_for"]
                user_data = {k: v for k, v in other_user.items() if k in tier2_fields}
                # Tier 2: 3 prompts + 2 extra photos
                if other_user.get("conversation_starters"):
                    user_data["conversation_starters"] = other_user["conversation_starters"][:3]
                if other_user.get("additional_photos"):
                    user_data["additional_photos"] = other_user["additional_photos"][:2]
            else:
                tier1_fields = ["id", "first_name", "primary_photo", "caption_type",
                               "conversation_starter", "member_types", "verification_status",
                               "age", "gender", "looking_for"]
                user_data = {k: v for k, v in other_user.items() if k in tier1_fields}
                # Tier 1: just the first prompt
                if other_user.get("conversation_starters"):
                    user_data["conversation_starters"] = other_user["conversation_starters"][:1]
            
            result.append({
                "match_id": match["id"],
                "user_id": match["user_id"],
                "target_user_id": match["target_user_id"],
                "user_approved": match.get("user_approved", False),
                "target_approved": match.get("target_approved", False),
                "tier": tier_value,
                "user": user_data,
                "created_at": match["created_at"],
                "unread_count": await db.messages.count_documents({
                    "match_id": match["id"],
                    "receiver_id": current_user["id"],
                    "read": False,
                }),
                "last_message": await _get_last_message_preview(match["id"]),
            })
    
    # Sort so matches with unread messages float to the top, then by most recent activity
    def _activity_ts(m):
        lm = m.get("last_message")
        ts = lm["created_at"] if lm and lm.get("created_at") else m.get("created_at")
        try:
            return ts.timestamp() if isinstance(ts, datetime) else 0
        except Exception:
            return 0

    result.sort(key=lambda m: (-(m.get("unread_count") or 0), -_activity_ts(m)))
    return result

async def _get_last_message_preview(match_id: str) -> Optional[Dict]:
    """Return the most recent message in a match (or None) for list previews."""
    msg = await db.messages.find_one(
        {"match_id": match_id},
        {"_id": 0, "id": 1, "sender_id": 1, "content": 1, "content_type": 1, "created_at": 1, "read": 1},
        sort=[("created_at", -1)],
    )
    return msg

@api_router.get("/matches/unread-count")
async def get_total_unread(current_user: Dict = Depends(get_current_user)):
    """Return the total number of unread messages across all matches for the current user."""
    total = await db.messages.count_documents({
        "receiver_id": current_user["id"],
        "read": False,
    })
    return {"unread_count": total}

@api_router.post("/matches/{match_id}/upgrade")
async def upgrade_match(
    match_id: str,
    current_user: Dict = Depends(get_current_user)
):
    """Approve upgrading match to next tier"""
    match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    
    # Verify user is part of match
    if current_user["id"] not in [match["user_id"], match["target_user_id"]]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    current_tier = match.get("tier", ProfileTier.INITIAL)
    
    # Check if already at highest tier
    if current_tier == ProfileTier.SPICY:
        return {"message": "Already at highest tier", "tier": current_tier}
    
    # Determine which user approved
    is_user = match["user_id"] == current_user["id"]
    approval_field = "user_approved" if is_user else "target_approved"
    
    await db.matches.update_one(
        {"id": match_id},
        {"$set": {approval_field: True}}
    )
    
    # Check if both approved
    updated_match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    
    if updated_match["user_approved"] and updated_match["target_approved"]:
        # Upgrade tier
        new_tier = ProfileTier.SPICY if current_tier == ProfileTier.POSSIBLE else ProfileTier.POSSIBLE
        
        await db.matches.update_one(
            {"id": match_id},
            {"$set": {"tier": new_tier, "user_approved": False, "target_approved": False}}
        )
        
        # Update metrics if upgrading to spicy
        if new_tier == ProfileTier.SPICY:
            await db.users.update_one({"id": match["user_id"]}, {"$inc": {"matches_spicy": 1}})
            await db.users.update_one({"id": match["target_user_id"]}, {"$inc": {"matches_spicy": 1}})
        
        return {"message": "Match upgraded", "tier": new_tier, "both_approved": True}
    
    return {"message": "Waiting for other user to approve", "tier": current_tier, "both_approved": False}

# ==================== MESSAGING ENDPOINTS ====================
@api_router.get("/matches/{match_id}/messages")
async def get_messages(
    match_id: str,
    current_user: Dict = Depends(get_current_user)
):
    """Get messages for a match (only for SPICY tier)"""
    match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    
    if current_user["id"] not in [match["user_id"], match["target_user_id"]]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if match.get("tier") != ProfileTier.SPICY:
        raise HTTPException(status_code=403, detail="Messaging requires SPICY tier")
    
    messages = await db.messages.find(
        {"match_id": match_id},
        {"_id": 0}
    ).sort("created_at", 1).to_list(1000)
    
    # Mark messages as read
    await db.messages.update_many(
        {"match_id": match_id, "receiver_id": current_user["id"], "read": False},
        {"$set": {"read": True}}
    )
    
    return messages

@api_router.post("/matches/{match_id}/messages")
async def send_message(
    match_id: str,
    message_data: MessageCreate,
    current_user: Dict = Depends(get_current_user)
):
    """Send a message in a match (only for SPICY tier)"""
    match = await db.matches.find_one({"id": match_id}, {"_id": 0})
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    
    if current_user["id"] not in [match["user_id"], match["target_user_id"]]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if match.get("tier") != ProfileTier.SPICY:
        raise HTTPException(status_code=403, detail="Messaging requires SPICY tier")
    
    message = Message(
        match_id=match_id,
        sender_id=current_user["id"],
        receiver_id=message_data.receiver_id,
        content=message_data.content,
        content_type=message_data.content_type,
        gif_url=message_data.gif_url
    )
    
    await db.messages.insert_one(message.model_dump())
    
    # Broadcast to both participants via WebSocket (serialize datetime)
    payload = {
        "type": "new_message",
        "message": {
            **message.model_dump(),
            "created_at": message.created_at.isoformat(),
        },
    }
    await manager.send_to_user(message_data.receiver_id, payload)
    await manager.send_to_user(current_user["id"], payload)
    
    # Send push notification to receiver if they're not online
    sender_name = current_user.get("first_name", "Someone")
    preview = message_data.content[:80] if message_data.content_type == "text" else "Sent a GIF 🎬"
    await notify_user(
        message_data.receiver_id,
        title=f"{sender_name}",
        body=preview,
        data={"type": "message", "match_id": match_id, "sender_id": current_user["id"]},
    )
    
    return message.model_dump()

# ==================== WEBSOCKET ENDPOINT ====================
@app.websocket("/api/ws/{user_id}")
async def websocket_endpoint(websocket: WebSocket, user_id: str, token: str = Query(...)):
    """WebSocket connection for real-time messaging. Client connects with ?token=JWT"""
    # Verify token
    try:
        payload = decode_token(token)
        if payload.get("sub") != user_id:
            await websocket.close(code=1008, reason="Token user mismatch")
            return
    except HTTPException:
        await websocket.close(code=1008, reason="Invalid token")
        return

    await manager.connect(user_id, websocket)
    try:
        # Send a ready event
        await websocket.send_json({"type": "connected", "user_id": user_id})
        while True:
            # Receive ping/keepalive or typing events from client
            data = await websocket.receive_json()
            if data.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
            elif data.get("type") == "typing":
                # Relay typing indicator to the other user in the match
                other_user_id = data.get("to")
                match_id = data.get("match_id")
                if other_user_id and match_id:
                    await manager.send_to_user(other_user_id, {
                        "type": "typing",
                        "match_id": match_id,
                        "from": user_id,
                        "is_typing": bool(data.get("is_typing", True)),
                    })
    except WebSocketDisconnect:
        manager.disconnect(user_id, websocket)
    except Exception as e:
        logger.error(f"WebSocket error for user {user_id}: {e}")
        manager.disconnect(user_id, websocket)

# ==================== KLIPY GIF ENDPOINTS ====================
@api_router.get("/gifs/search")
async def search_gifs(
    query: str,
    limit: int = Query(default=20, le=50),
    current_user: Dict = Depends(get_current_user)
):
    """Search for GIFs using Klipy API"""
    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(
                "https://api.klipy.co/v1/gifs/search",
                params={"q": query, "limit": limit},
                headers={"Authorization": f"Bearer {KLIPY_API_KEY}"}
            )
            if response.status_code == 200:
                return response.json()
            else:
                logger.error(f"Klipy API error: {response.status_code}")
                return {"gifs": []}
        except Exception as e:
            logger.error(f"Klipy API error: {e}")
            return {"gifs": []}

@api_router.get("/gifs/trending")
async def get_trending_gifs(
    limit: int = Query(default=20, le=50),
    current_user: Dict = Depends(get_current_user)
):
    """Get trending GIFs from Klipy"""
    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(
                "https://api.klipy.co/v1/gifs/trending",
                params={"limit": limit},
                headers={"Authorization": f"Bearer {KLIPY_API_KEY}"}
            )
            if response.status_code == 200:
                return response.json()
            else:
                return {"gifs": []}
        except Exception as e:
            logger.error(f"Klipy API error: {e}")
            return {"gifs": []}

# ==================== VENUES & EVENTS ENDPOINTS ====================
@api_router.get("/venues/nearby")
async def get_nearby_venues(
    latitude: float,
    longitude: float,
    radius: int = Query(default=5000, le=50000),  # meters
    category: Optional[str] = None,
    current_user: Dict = Depends(get_current_user)
):
    """Get nearby venues using Google Places API"""
    # Map categories to Google Places types
    category_map = {
        "bar": "bar",
        "restaurant": "restaurant",
        "coffee_shop": "cafe",
        "park": "park",
        "athletic_field": "stadium",
        "concert_venue": "night_club",
        "amusement_park": "amusement_park",
        "shopping_mall": "shopping_mall"
    }
    
    place_type = category_map.get(category, "establishment")
    
    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(
                "https://maps.googleapis.com/maps/api/place/nearbysearch/json",
                params={
                    "location": f"{latitude},{longitude}",
                    "radius": radius,
                    "type": place_type,
                    "key": GOOGLE_PLACES_API_KEY
                }
            )
            
            if response.status_code == 200:
                data = response.json()
                venues = []
                
                for place in data.get("results", []):
                    venue = {
                        "id": str(uuid.uuid4()),
                        "place_id": place.get("place_id"),
                        "name": place.get("name"),
                        "category": category or "venue",
                        "address": place.get("vicinity", ""),
                        "latitude": place["geometry"]["location"]["lat"],
                        "longitude": place["geometry"]["location"]["lng"],
                        "rating": place.get("rating"),
                        "photo_url": None
                    }
                    
                    # Get photo URL if available
                    if place.get("photos"):
                        photo_ref = place["photos"][0].get("photo_reference")
                        if photo_ref:
                            venue["photo_url"] = f"https://maps.googleapis.com/maps/api/place/photo?maxwidth=400&photoreference={photo_ref}&key={GOOGLE_PLACES_API_KEY}"
                    
                    # Calculate distance
                    venue["distance"] = round(calculate_distance(
                        latitude, longitude,
                        venue["latitude"], venue["longitude"]
                    ), 2)
                    
                    venues.append(venue)
                
                return {"venues": venues}
            else:
                logger.error(f"Google Places API error: {response.status_code}")
                return {"venues": []}
        except Exception as e:
            logger.error(f"Google Places API error: {e}")
            return {"venues": []}

@api_router.get("/events/nearby")
async def get_nearby_events(
    latitude: float,
    longitude: float,
    radius: int = Query(default=25, le=100),  # miles
    current_user: Dict = Depends(get_current_user)
):
    """Get nearby events using Ticketmaster API"""
    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(
                "https://app.ticketmaster.com/discovery/v2/events.json",
                params={
                    "apikey": TICKETMASTER_API_KEY,
                    "latlong": f"{latitude},{longitude}",
                    "radius": radius,
                    "unit": "miles",
                    "size": 50
                }
            )
            
            if response.status_code == 200:
                data = response.json()
                events = []
                
                embedded = data.get("_embedded", {})
                for event in embedded.get("events", []):
                    venue_info = event.get("_embedded", {}).get("venues", [{}])[0]
                    location = venue_info.get("location", {})
                    
                    event_data = {
                        "id": str(uuid.uuid4()),
                        "event_id": event.get("id"),
                        "name": event.get("name"),
                        "venue_name": venue_info.get("name", "Unknown Venue"),
                        "category": event.get("classifications", [{}])[0].get("segment", {}).get("name", "Event"),
                        "start_date": event.get("dates", {}).get("start", {}).get("localDate"),
                        "latitude": float(location.get("latitude", 0)),
                        "longitude": float(location.get("longitude", 0)),
                        "image_url": event.get("images", [{}])[0].get("url") if event.get("images") else None,
                        "ticket_url": event.get("url")
                    }
                    
                    if event_data["latitude"] and event_data["longitude"]:
                        event_data["distance"] = round(calculate_distance(
                            latitude, longitude,
                            event_data["latitude"], event_data["longitude"]
                        ), 2)
                    
                    events.append(event_data)
                
                return {"events": events}
            else:
                logger.error(f"Ticketmaster API error: {response.status_code}")
                return {"events": []}
        except Exception as e:
            logger.error(f"Ticketmaster API error: {e}")
            return {"events": []}

# ==================== CHECK-IN ENDPOINTS ====================
@api_router.post("/checkin")
async def check_in(
    checkin_data: CheckInCreate,
    current_user: Dict = Depends(get_current_user)
):
    """Check in to a venue or event"""
    # Verify user is within 0.1 miles of the location
    user_location = current_user.get("location")
    if not user_location:
        raise HTTPException(status_code=400, detail="User location required")
    
    distance = calculate_distance(
        user_location["latitude"], user_location["longitude"],
        checkin_data.latitude, checkin_data.longitude
    )
    
    if distance > 0.1:
        raise HTTPException(status_code=400, detail=f"You must be within 0.1 miles of the venue (current distance: {round(distance, 2)} miles)")
    
    # Check out of any existing check-in
    await db.checkins.update_many(
        {"user_id": current_user["id"], "checked_out_at": None},
        {"$set": {"checked_out_at": datetime.now(timezone.utc)}}
    )
    
    checkin = CheckIn(
        user_id=current_user["id"],
        venue_id=checkin_data.venue_id,
        event_id=checkin_data.event_id,
        venue_name=checkin_data.venue_name,
        latitude=checkin_data.latitude,
        longitude=checkin_data.longitude
    )
    
    await db.checkins.insert_one(checkin.model_dump())
    
    return checkin.model_dump()

@api_router.post("/checkout")
async def check_out(current_user: Dict = Depends(get_current_user)):
    """Check out of current venue"""
    result = await db.checkins.update_one(
        {"user_id": current_user["id"], "checked_out_at": None},
        {"$set": {"checked_out_at": datetime.now(timezone.utc)}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="No active check-in found")
    
    return {"message": "Checked out successfully"}

@api_router.get("/checkins/active")
async def get_active_checkin(current_user: Dict = Depends(get_current_user)):
    """Get user's active check-in"""
    checkin = await db.checkins.find_one(
        {"user_id": current_user["id"], "checked_out_at": None},
        {"_id": 0}
    )
    return checkin

@api_router.get("/checkins/nearby")
async def get_nearby_checkins(
    latitude: float,
    longitude: float,
    current_user: Dict = Depends(get_current_user)
):
    """Get other users checked in nearby"""
    # Get all active check-ins
    checkins = await db.checkins.find(
        {
            "checked_out_at": None,
            "user_id": {"$ne": current_user["id"]}
        },
        {"_id": 0}
    ).to_list(1000)
    
    nearby = []
    for checkin in checkins:
        distance = calculate_distance(
            latitude, longitude,
            checkin["latitude"], checkin["longitude"]
        )
        
        if distance <= 0.5:  # Within 0.5 miles
            user = await db.users.find_one({"id": checkin["user_id"]}, {"_id": 0})
            if user:
                nearby.append({
                    "user": {
                        "id": user["id"],
                        "first_name": user.get("first_name"),
                        "primary_photo": user.get("primary_photo"),
                        "member_types": user.get("member_types", [])
                    },
                    "venue_name": checkin["venue_name"],
                    "distance": round(distance, 2)
                })
    
    return {"nearby_users": nearby}

# ==================== GAMES ENDPOINTS ====================
@api_router.get("/games/trivia")
async def get_trivia_questions(
    count: int = Query(default=10, le=50),
    current_user: Dict = Depends(get_current_user)
):
    """Get trivia questions from jService API"""
    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(
                f"https://jservice.io/api/random?count={count}"
            )
            
            if response.status_code == 200:
                questions = response.json()
                return {
                    "questions": [
                        {
                            "id": q.get("id"),
                            "question": q.get("question"),
                            "answer": q.get("answer"),
                            "category": q.get("category", {}).get("title"),
                            "value": q.get("value", 100)
                        }
                        for q in questions if q.get("question")
                    ]
                }
            else:
                return {"questions": []}
        except Exception as e:
            logger.error(f"jService API error: {e}")
            return {"questions": []}

@api_router.get("/games/music-trivia")
async def get_music_trivia(
    artist: Optional[str] = None,
    current_user: Dict = Depends(get_current_user)
):
    """Get music trivia from TheAudioDB API"""
    async with httpx.AsyncClient() as client:
        try:
            # Get a random artist if none specified
            if not artist:
                # Get trending artists
                response = await client.get(
                    "https://www.theaudiodb.com/api/v1/json/2/trending.php",
                    params={"country": "us", "type": "itunes", "format": "albums"}
                )
                if response.status_code == 200:
                    data = response.json()
                    trending = data.get("trending", [])
                    if trending:
                        artist = random.choice(trending).get("strArtist", "")
            
            if not artist:
                return {"trivia": []}
            
            # Get artist info
            response = await client.get(
                "https://www.theaudiodb.com/api/v1/json/2/search.php",
                params={"s": artist}
            )
            
            if response.status_code == 200:
                data = response.json()
                artists = data.get("artists", [])
                
                if artists:
                    artist_data = artists[0]
                    
                    # Generate trivia questions
                    trivia = []
                    
                    if artist_data.get("strBiographyEN"):
                        trivia.append({
                            "question": f"What year was {artist_data.get('strArtist')} formed?",
                            "answer": artist_data.get("intFormedYear", "Unknown"),
                            "category": "Music History"
                        })
                    
                    if artist_data.get("strGenre"):
                        trivia.append({
                            "question": f"What genre is {artist_data.get('strArtist')} primarily known for?",
                            "answer": artist_data.get("strGenre"),
                            "category": "Music Genre"
                        })
                    
                    if artist_data.get("strCountry"):
                        trivia.append({
                            "question": f"What country is {artist_data.get('strArtist')} from?",
                            "answer": artist_data.get("strCountry"),
                            "category": "Geography"
                        })
                    
                    return {"trivia": trivia, "artist": artist_data.get("strArtist")}
            
            return {"trivia": []}
        except Exception as e:
            logger.error(f"TheAudioDB API error: {e}")
            return {"trivia": []}

@api_router.post("/games/score")
async def submit_game_score(
    match_id: str,
    game_type: str,
    score: int,
    questions_answered: int,
    current_user: Dict = Depends(get_current_user)
):
    """Submit a game score"""
    game_score = GameScore(
        user_id=current_user["id"],
        match_id=match_id,
        game_type=game_type,
        score=score,
        questions_answered=questions_answered
    )
    
    await db.game_scores.insert_one(game_score.model_dump())
    
    return game_score.model_dump()

# ==================== VERIFICATION ENDPOINTS ====================
class IdVerificationRequest(BaseModel):
    id_photo: str  # base64
    selfie_photo: str  # base64

@api_router.post("/verify/id")
async def submit_id_verification(
    payload: IdVerificationRequest,
    current_user: Dict = Depends(get_current_user)
):
    """Submit ID and selfie for verification. Stays PENDING until an admin reviews."""
    await db.users.update_one(
        {"id": current_user["id"]},
        {
            "$set": {
                "id_photo": payload.id_photo,
                "selfie_photo": payload.selfie_photo,
                "verification_status": VerificationStatus.PENDING,
                "verification_submitted_at": datetime.now(timezone.utc),
                "verification_admin_note": None,
            }
        }
    )
    return {"message": "Verification submitted for review", "status": VerificationStatus.PENDING}

# ---- Admin verification moderation ----
@api_router.get("/admin/verifications")
async def list_pending_verifications(
    status: Optional[str] = "pending",
    admin: Dict = Depends(get_current_admin),
):
    """List ID verification submissions filtered by status."""
    query: Dict = {}
    if status and status != "all":
        query["verification_status"] = status
    else:
        query["verification_status"] = {"$in": ["pending", "verified", "rejected"]}
    # Only users who actually submitted (have selfie + id photo)
    query["selfie_photo"] = {"$ne": None}
    query["id_photo"] = {"$ne": None}

    cursor = db.users.find(query, {
        "_id": 0, "id": 1, "first_name": 1, "last_name": 1, "email": 1,
        "primary_photo": 1, "selfie_photo": 1, "id_photo": 1,
        "verification_status": 1, "verification_submitted_at": 1,
        "verification_admin_note": 1, "age": 1,
    }).sort("verification_submitted_at", -1)
    docs = await cursor.to_list(200)
    return docs

@api_router.get("/admin/verifications/stats")
async def admin_verification_stats(admin: Dict = Depends(get_current_admin)):
    pending = await db.users.count_documents({"verification_status": "pending", "selfie_photo": {"$ne": None}})
    verified = await db.users.count_documents({"verification_status": "verified"})
    rejected = await db.users.count_documents({"verification_status": "rejected"})
    return {"pending": pending, "verified": verified, "rejected": rejected}

class VerificationActionRequest(BaseModel):
    action: str  # "approve" | "reject"
    admin_note: Optional[str] = None

@api_router.post("/admin/verifications/{user_id}/review")
async def review_verification(
    user_id: str,
    payload: VerificationActionRequest,
    admin: Dict = Depends(get_current_admin),
):
    """Admin approves or rejects a pending ID verification."""
    if payload.action not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="action must be 'approve' or 'reject'")
    new_status = VerificationStatus.VERIFIED if payload.action == "approve" else VerificationStatus.REJECTED
    update: Dict = {
        "verification_status": new_status,
        "verification_admin_note": payload.admin_note or "",
        "verification_reviewed_at": datetime.now(timezone.utc),
        "verification_reviewed_by": admin["id"],
    }
    # On rejection clear the submitted photos so they can resubmit
    if payload.action == "reject":
        update["id_photo"] = None
        update["selfie_photo"] = None
    res = await db.users.update_one({"id": user_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    logger.info(f"Admin {admin['id']} {payload.action}ed verification for user {user_id}")
    return {"status": new_status, "message": f"Verification {payload.action}d"}

@api_router.post("/verify/meta")
async def verify_meta_account(
    access_token: str,
    current_user: Dict = Depends(get_current_user)
):
    """Verify Meta account status"""
    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(
                "https://graph.facebook.com/v20.0/me",
                params={
                    "fields": "id,name,verified,is_verified",
                    "access_token": access_token
                }
            )
            
            if response.status_code == 200:
                data = response.json()
                is_verified = data.get("verified", False) or data.get("is_verified", False)
                
                if is_verified:
                    await db.users.update_one(
                        {"id": current_user["id"]},
                        {
                            "$set": {
                                "verification_status": VerificationStatus.META_VERIFIED,
                                "meta_access_token": access_token
                            }
                        }
                    )
                    return {"message": "Meta verification successful", "status": VerificationStatus.META_VERIFIED}
                else:
                    return {"message": "Account not Meta verified", "status": current_user.get("verification_status")}
            else:
                raise HTTPException(status_code=400, detail="Failed to verify Meta account")
        except Exception as e:
            logger.error(f"Meta verification error: {e}")
            raise HTTPException(status_code=500, detail="Verification failed")

# ==================== UTILITY ENDPOINTS ====================
@api_router.get("/conversation-starters")
async def get_conversation_starters():
    """Get list of conversation starter questions"""
    return {"questions": CONVERSATION_STARTERS}

# ==================== BLOCK & REPORT ENDPOINTS ====================
@api_router.post("/block")
async def block_user(req: BlockRequest, current_user: Dict = Depends(get_current_user)):
    """Block a user. Also deletes any existing match and swipes between the two."""
    if req.user_id == current_user["id"]:
        raise HTTPException(status_code=400, detail="Cannot block yourself")
    
    existing = await db.blocks.find_one(
        {"blocker_id": current_user["id"], "blocked_id": req.user_id}, {"_id": 0}
    )
    if existing:
        return {"status": "already_blocked"}
    
    block = Block(blocker_id=current_user["id"], blocked_id=req.user_id)
    await db.blocks.insert_one(block.model_dump())
    
    # Remove any matches between them (both directions)
    await db.matches.delete_many({
        "$or": [
            {"user_id": current_user["id"], "target_user_id": req.user_id},
            {"user_id": req.user_id, "target_user_id": current_user["id"]},
        ]
    })
    
    logger.info(f"User {current_user['id']} blocked {req.user_id}")
    return {"status": "blocked"}

@api_router.post("/unblock")
async def unblock_user(req: BlockRequest, current_user: Dict = Depends(get_current_user)):
    """Unblock a previously blocked user."""
    result = await db.blocks.delete_one(
        {"blocker_id": current_user["id"], "blocked_id": req.user_id}
    )
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Block not found")
    return {"status": "unblocked"}

@api_router.get("/blocked")
async def list_blocked_users(current_user: Dict = Depends(get_current_user)):
    """List all users blocked by current user (for Settings screen)."""
    blocks = await db.blocks.find({"blocker_id": current_user["id"]}, {"_id": 0}).to_list(1000)
    result = []
    for b in blocks:
        user = await db.users.find_one(
            {"id": b["blocked_id"]},
            {"_id": 0, "id": 1, "first_name": 1, "primary_photo": 1}
        )
        if user:
            result.append({
                "block_id": b["id"],
                "user": user,
                "blocked_at": b["created_at"],
            })
    return result

@api_router.post("/report")
async def report_user(req: ReportRequest, current_user: Dict = Depends(get_current_user)):
    """Report a user profile. Does NOT auto-block (user can choose both separately)."""
    if req.user_id == current_user["id"]:
        raise HTTPException(status_code=400, detail="Cannot report yourself")
    
    valid_reasons = ["inappropriate_photos", "harassment", "spam", "fake_profile", "underage", "other"]
    if req.reason not in valid_reasons:
        raise HTTPException(status_code=400, detail=f"Invalid reason. Must be one of: {valid_reasons}")
    
    report = Report(
        reporter_id=current_user["id"],
        reported_id=req.user_id,
        reason=req.reason,
        description=req.description,
    )
    await db.reports.insert_one(report.model_dump())
    logger.info(f"User {current_user['id']} reported {req.user_id} for {req.reason}")
    return {"status": "reported", "report_id": report.id}

# ==================== ADMIN MODERATION ENDPOINTS ====================
class ResolveReportRequest(BaseModel):
    action: str  # "dismiss" | "ban_user"
    admin_note: Optional[str] = None

@api_router.get("/admin/me")
async def admin_check(admin: Dict = Depends(get_current_admin)):
    """Returns admin info (also used by frontend to detect admin status)."""
    return {"is_admin": True, "id": admin["id"], "email": admin["email"]}

@api_router.get("/admin/reports")
async def list_reports(
    status: Optional[str] = Query(default=None, description="pending | reviewed | resolved"),
    admin: Dict = Depends(get_current_admin),
):
    """List reports with optional status filter. Enriches with reporter + reported user info."""
    query = {"status": status} if status else {}
    reports = await db.reports.find(query, {"_id": 0}).sort("created_at", -1).to_list(1000)

    result = []
    for r in reports:
        reporter = await db.users.find_one(
            {"id": r["reporter_id"]},
            {"_id": 0, "id": 1, "first_name": 1, "email": 1, "primary_photo": 1}
        )
        reported = await db.users.find_one(
            {"id": r["reported_id"]},
            {"_id": 0, "id": 1, "first_name": 1, "email": 1, "primary_photo": 1, "is_banned": 1}
        )
        # Count total reports against this user (for context)
        total_reports_against = await db.reports.count_documents({"reported_id": r["reported_id"]})
        result.append({
            **r,
            "reporter": reporter,
            "reported": reported,
            "total_reports_against": total_reports_against,
        })
    return result

@api_router.get("/admin/reports/stats")
async def report_stats(admin: Dict = Depends(get_current_admin)):
    """Summary counts for dashboard header."""
    pending = await db.reports.count_documents({"status": "pending"})
    reviewed = await db.reports.count_documents({"status": "reviewed"})
    resolved = await db.reports.count_documents({"status": "resolved"})
    total_users = await db.users.count_documents({})
    banned_users = await db.users.count_documents({"is_banned": True})
    return {
        "pending": pending,
        "reviewed": reviewed,
        "resolved": resolved,
        "total_users": total_users,
        "banned_users": banned_users,
    }

@api_router.post("/admin/reports/{report_id}/resolve")
async def resolve_report(
    report_id: str,
    req: ResolveReportRequest,
    admin: Dict = Depends(get_current_admin),
):
    """Resolve a report. Action = 'dismiss' (mark as resolved) or 'ban_user' (ban reported user + mark resolved)."""
    report = await db.reports.find_one({"id": report_id}, {"_id": 0})
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    update = {
        "status": "resolved",
        "admin_note": req.admin_note,
        "resolved_by": admin["id"],
        "resolved_at": datetime.now(timezone.utc),
    }
    await db.reports.update_one({"id": report_id}, {"$set": update})

    if req.action == "ban_user":
        await db.users.update_one(
            {"id": report["reported_id"]},
            {"$set": {
                "is_banned": True,
                "banned_reason": req.admin_note or f"Report: {report['reason']}",
                "banned_at": datetime.now(timezone.utc),
            }}
        )
        # Resolve ALL other pending reports against this user too
        await db.reports.update_many(
            {"reported_id": report["reported_id"], "status": "pending"},
            {"$set": {
                "status": "resolved",
                "admin_note": "Auto-resolved: user banned",
                "resolved_by": admin["id"],
                "resolved_at": datetime.now(timezone.utc),
            }}
        )
        logger.info(f"Admin {admin['id']} banned user {report['reported_id']}")

    return {"status": "resolved", "action": req.action}

@api_router.post("/admin/users/{user_id}/unban")
async def unban_user(user_id: str, admin: Dict = Depends(get_current_admin)):
    """Reverse a ban."""
    result = await db.users.update_one(
        {"id": user_id},
        {"$set": {"is_banned": False, "banned_reason": None, "banned_at": None}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    logger.info(f"Admin {admin['id']} unbanned user {user_id}")
    return {"status": "unbanned"}

@api_router.get("/member-types")
async def get_member_types():
    """Get list of member types"""
    return {"types": [t.value for t in MemberType]}

@api_router.get("/")
async def root():
    return {"message": "Here and Now Dating API", "version": "1.0.0"}

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()

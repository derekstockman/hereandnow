import pytest
import requests
import os

@pytest.fixture(scope="session")
def base_url():
    """Get base URL from environment"""
    url = os.environ.get('EXPO_PUBLIC_BACKEND_URL')
    if not url:
        pytest.fail("EXPO_PUBLIC_BACKEND_URL not set in environment")
    return url.rstrip('/')

@pytest.fixture(scope="session")
def api_client():
    """Shared requests session"""
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session

@pytest.fixture(scope="session")
def test_user_token(base_url, api_client):
    """Login as test user and return token"""
    response = api_client.post(
        f"{base_url}/api/auth/login",
        json={"email": "fresh@ember.com", "password": "test123"}
    )
    if response.status_code == 200:
        return response.json()["token"]
    return None

@pytest.fixture
def auth_headers(test_user_token):
    """Headers with authentication"""
    if not test_user_token:
        pytest.skip("Test user authentication failed")
    return {"Authorization": f"Bearer {test_user_token}"}

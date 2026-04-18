"""Tests for authentication and user management endpoints"""
import pytest
import requests
import uuid

class TestAuth:
    """Authentication endpoint tests"""

    def test_login_with_valid_credentials(self, base_url, api_client):
        """Test login with correct credentials"""
        response = api_client.post(
            f"{base_url}/api/auth/login",
            json={"email": "fresh@ember.com", "password": "test123"}
        )
        assert response.status_code == 200, f"Login failed: {response.text}"
        data = response.json()
        assert "token" in data, "Token missing in response"
        assert "user" in data, "User data missing in response"
        assert data["user"]["email"] == "fresh@ember.com"

    def test_login_with_invalid_credentials(self, base_url, api_client):
        """Test login with wrong password"""
        response = api_client.post(
            f"{base_url}/api/auth/login",
            json={"email": "fresh@ember.com", "password": "wrongpassword"}
        )
        assert response.status_code == 401, "Should return 401 for invalid credentials"

    def test_register_new_user(self, base_url, api_client):
        """Test user registration and verify persistence"""
        test_email = f"TEST_user_{uuid.uuid4().hex[:8]}@ember-test.com"
        
        # Register
        response = api_client.post(
            f"{base_url}/api/auth/register",
            json={
                "email": test_email,
                "password": "testpass123",
                "first_name": "TestUser"
            }
        )
        assert response.status_code == 200, f"Registration failed: {response.text}"
        data = response.json()
        assert "token" in data
        assert data["user"]["email"] == test_email
        assert data["user"]["first_name"] == "TestUser"
        
        # Verify by logging in
        login_response = api_client.post(
            f"{base_url}/api/auth/login",
            json={"email": test_email, "password": "testpass123"}
        )
        assert login_response.status_code == 200, "Should be able to login with new account"

    def test_register_duplicate_email(self, base_url, api_client):
        """Test registration with existing email"""
        response = api_client.post(
            f"{base_url}/api/auth/register",
            json={
                "email": "fresh@ember.com",
                "password": "test123",
                "first_name": "Duplicate"
            }
        )
        assert response.status_code == 400, "Should return 400 for duplicate email"

class TestUserProfile:
    """User profile endpoint tests"""

    def test_get_current_user_profile(self, base_url, api_client, auth_headers):
        """Test GET /api/users/me"""
        response = api_client.get(
            f"{base_url}/api/users/me",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Failed to get profile: {response.text}"
        data = response.json()
        assert "id" in data
        assert "email" in data
        assert "first_name" in data
        assert "password_hash" not in data, "Password hash should not be exposed"

    def test_update_user_profile(self, base_url, api_client, auth_headers):
        """Test PUT /api/users/me and verify changes persist"""
        # Update profile
        update_data = {
            "bio": "TEST_Updated bio for testing",
            "age": 28,
            "interests": ["hiking", "coding"]
        }
        response = api_client.put(
            f"{base_url}/api/users/me",
            json=update_data,
            headers=auth_headers
        )
        assert response.status_code == 200, f"Update failed: {response.text}"
        data = response.json()
        assert data["bio"] == update_data["bio"]
        assert data["age"] == update_data["age"]
        assert data["interests"] == update_data["interests"]
        
        # Verify persistence with GET
        get_response = api_client.get(
            f"{base_url}/api/users/me",
            headers=auth_headers
        )
        assert get_response.status_code == 200
        get_data = get_response.json()
        assert get_data["bio"] == update_data["bio"], "Bio not persisted"
        assert get_data["age"] == update_data["age"], "Age not persisted"

    def test_get_user_metrics(self, base_url, api_client, auth_headers):
        """Test GET /api/users/me/metrics"""
        response = api_client.get(
            f"{base_url}/api/users/me/metrics",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Failed to get metrics: {response.text}"
        data = response.json()
        assert "profile_views" in data
        assert "likes_received" in data
        assert "likes_given" in data
        assert "matches_possible" in data
        assert "matches_spicy" in data
        assert "swipes_remaining" in data
        assert isinstance(data["profile_views"], int)
        assert isinstance(data["swipes_remaining"], int)

    def test_unauthorized_access(self, base_url, api_client):
        """Test accessing protected endpoint without token"""
        response = api_client.get(f"{base_url}/api/users/me")
        assert response.status_code == 401, "Should return 401 without authentication"

"""Tests for discovery, swipe, and match endpoints"""
import pytest
import requests

class TestDiscovery:
    """Discovery endpoint tests"""

    def test_discover_users(self, base_url, api_client, auth_headers):
        """Test GET /api/discover returns profiles"""
        response = api_client.get(
            f"{base_url}/api/discover?limit=10",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Discovery failed: {response.text}"
        data = response.json()
        assert isinstance(data, list), "Should return list of profiles"
        
        if len(data) > 0:
            profile = data[0]
            # Verify tier 1 fields are present
            assert "id" in profile
            assert "first_name" in profile
            assert "caption_type" in profile
            # Should not have tier 2/3 fields
            assert "last_name" not in profile or profile["last_name"] is None

    def test_discover_without_auth(self, base_url, api_client):
        """Test discovery requires authentication"""
        response = api_client.get(f"{base_url}/api/discover")
        assert response.status_code == 401, "Should require authentication"

class TestSwipe:
    """Swipe endpoint tests"""

    def test_swipe_right_on_user(self, base_url, api_client, auth_headers):
        """Test POST /api/swipe with right swipe"""
        # First get a user to swipe on
        discover_response = api_client.get(
            f"{base_url}/api/discover?limit=1",
            headers=auth_headers
        )
        
        if discover_response.status_code != 200 or len(discover_response.json()) == 0:
            pytest.skip("No users available to swipe on")
        
        target_user_id = discover_response.json()[0]["id"]
        
        # Swipe right
        response = api_client.post(
            f"{base_url}/api/swipe?target_user_id={target_user_id}&direction=right",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Swipe failed: {response.text}"
        data = response.json()
        assert "matched" in data
        assert isinstance(data["matched"], bool)

    def test_swipe_left_on_user(self, base_url, api_client, auth_headers):
        """Test POST /api/swipe with left swipe"""
        discover_response = api_client.get(
            f"{base_url}/api/discover?limit=1",
            headers=auth_headers
        )
        
        if discover_response.status_code != 200 or len(discover_response.json()) == 0:
            pytest.skip("No users available to swipe on")
        
        target_user_id = discover_response.json()[0]["id"]
        
        # Swipe left
        response = api_client.post(
            f"{base_url}/api/swipe?target_user_id={target_user_id}&direction=left",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Swipe failed: {response.text}"
        data = response.json()
        assert data["matched"] == False, "Left swipe should not create match"

class TestMatches:
    """Match endpoint tests"""

    def test_get_matches(self, base_url, api_client, auth_headers):
        """Test GET /api/matches"""
        response = api_client.get(
            f"{base_url}/api/matches",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Get matches failed: {response.text}"
        data = response.json()
        assert isinstance(data, list), "Should return list of matches"
        
        if len(data) > 0:
            match = data[0]
            assert "match_id" in match
            assert "tier" in match
            assert "user" in match
            assert match["tier"] in ["initial", "possible", "spicy"]

    def test_get_matches_by_tier(self, base_url, api_client, auth_headers):
        """Test GET /api/matches with tier filter"""
        response = api_client.get(
            f"{base_url}/api/matches?tier=possible",
            headers=auth_headers
        )
        assert response.status_code == 200, f"Get matches by tier failed: {response.text}"
        data = response.json()
        assert isinstance(data, list)
        
        # Verify all matches are of requested tier
        for match in data:
            assert match["tier"] == "possible", "Should only return possible tier matches"
